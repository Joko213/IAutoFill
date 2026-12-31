import { normalizeFormulaBarText, parseA1 } from './core/cellCoords.js';
import {
  CDP_PROTOCOL_VERSION,
  VERIFY_RETRY_MAX,
  VERIFY_WAIT_MS,
  FORMULA_CLICK_WAIT_MS,
  MSG_READ_ACTIVE_CELL,
  MSG_AUTOFILL_START,
  MSG_AUTOFILL_PAUSE,
  MSG_AUTOFILL_RESUME,
  MSG_AUTOFILL_STOP,
  MSG_AUTOFILL_PROGRESS,
  clampDelayMs,
  isRestrictedTabUrl,
  isGoogleSheetsUrl,
  formatSelectorDiagnostic,
  classifyAttachError,
  buildReadLocationHrefExpression,
  buildCheckEnvironmentExpression,
  buildReadNameBoxExpression,
  buildFocusClearNameBoxExpression,
  buildReadFormulaBarExpression,
} from './adapters/cdpAutoFillAdapter.js';

function enableOpenPanelOnActionClick() {
  if (
    typeof chrome !== 'undefined' &&
    chrome.sidePanel &&
    typeof chrome.sidePanel.setPanelBehavior === 'function'
  ) {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch((error) => {
        console.warn('[IAutoFill] Gagal mengatur sidePanel behavior:', error);
      });
  }
}

enableOpenPanelOnActionClick();

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    enableOpenPanelOnActionClick();
  });
}

// ============================================================================
// CDP Auto-Fill Session State (Service Worker)
// ============================================================================

const session = {
  state: 'idle', // 'idle' | 'running' | 'paused' | 'done' | 'aborted'
  tabId: null,
  attached: false,
  queue: [],
  delayMs: 300,
  lastCompletedIndex: -1,
  pauseRequested: false,
  stopRequested: false,
  detachingInternally: false,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function broadcastProgress(payload) {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
    return;
  }
  chrome.runtime
    .sendMessage({
      type: MSG_AUTOFILL_PROGRESS,
      ...payload,
    })
    .catch(() => {
      // Side panel may be closed; ignore receiver error
    });
}

async function resolveTargetTab(explicitTabId) {
  if (typeof explicitTabId === 'number' && Number.isInteger(explicitTabId)) {
    try {
      const tab = await chrome.tabs.get(explicitTabId);
      if (tab && typeof tab.id === 'number') {
        return tab;
      }
    } catch {
      // Fall through to lastFocusedWindow query
    }
  }
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs && tabs.length > 0 ? tabs[0] : null;
}

async function detachDebuggerSafe(tabId) {
  const targetTabId = tabId ?? session.tabId;
  if (targetTabId == null) {
    session.attached = false;
    return false;
  }
  session.detachingInternally = true;
  try {
    await chrome.debugger.detach({ tabId: targetTabId });
    return true;
  } catch {
    // Ignore if already detached or not attached by this extension
    return false;
  } finally {
    session.attached = false;
    session.detachingInternally = false;
  }
}

async function attachDebugger(tabId) {
  try {
    await chrome.debugger.attach({ tabId }, CDP_PROTOCOL_VERSION);
  } catch (err) {
    const msg = String(err?.message || err || '');
    // If still attached by our own extension (not DevTools F12), detach and retry once
    if (/already attached/i.test(msg)) {
      const detachedOwn = await detachDebuggerSafe(tabId);
      if (detachedOwn) {
        await chrome.debugger.attach({ tabId }, CDP_PROTOCOL_VERSION);
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  session.attached = true;
  session.tabId = tabId;

  // Bring spreadsheet tab to front so keyboard/mouse input lands cleanly
  try {
    await chrome.debugger.sendCommand({ tabId }, 'Page.bringToFront');
  } catch {
    // Non-fatal if Page.bringToFront is unavailable
  }
}

async function evalInTab(tabId, expression) {
  const res = await chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: false,
  });
  if (res && res.exceptionDetails) {
    const detail =
      res.exceptionDetails.exception?.description ||
      res.exceptionDetails.text ||
      'Runtime.evaluate exception';
    throw new Error(detail);
  }
  return res?.result?.value;
}

async function sendEnterKey(tabId) {
  const keyParams = {
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
    text: '\r',
    unmodifiedText: '\r',
  };
  await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchKeyEvent', {
    type: 'keyDown',
    ...keyParams,
  });
  await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchKeyEvent', {
    type: 'keyUp',
    ...keyParams,
  });
}

async function clickFormulaBar(tabId, rect) {
  const x = Math.round(rect.left + Math.min(40, rect.width / 2));
  const y = Math.round(rect.top + rect.height / 2);

  await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y,
    button: 'none',
  });
  await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount: 1,
  });
  await sleep(FORMULA_CLICK_WAIT_MS);
}

async function typeValueKeyEvents(tabId, valueStr) {
  const str = String(valueStr);
  for (let idx = 0; idx < str.length; idx++) {
    const ch = str[idx];
    let code = '';
    let vk = ch.charCodeAt(0);
    if (ch >= '0' && ch <= '9') {
      code = `Digit${ch}`;
      vk = ch.charCodeAt(0); // 48..57
    } else if (ch === '.') {
      code = 'Period';
      vk = 190;
    } else if (ch === ',') {
      code = 'Comma';
      vk = 188;
    } else if (ch === '-') {
      code = 'Minus';
      vk = 189;
    }

    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: ch,
      code,
      text: ch,
      unmodifiedText: ch,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
    await chrome.debugger.sendCommand({ tabId }, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: ch,
      code,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
    });
  }
}

/**
 * Navigate to targetCell via input#t-name-box using trusted CDP Input.insertText + Enter,
 * then verify read-back with up to VERIFY_RETRY_MAX attempts.
 */
async function navigateAndVerifyCell(tabId, targetCell) {
  let lastReadValue = '';
  for (let attempt = 1; attempt <= VERIFY_RETRY_MAX; attempt++) {
    if (session.stopRequested || session.pauseRequested || !session.attached) {
      return { ok: false, abortedOrPaused: true };
    }

    const focusRes = await evalInTab(tabId, buildFocusClearNameBoxExpression());
    if (!focusRes || focusRes.ok !== true) {
      return {
        ok: false,
        selectorMissing: true,
        error: formatSelectorDiagnostic({
          context: 'focusNameBox',
          nameBoxFound: Boolean(focusRes?.nameBoxFound),
        }),
      };
    }

    await chrome.debugger.sendCommand({ tabId }, 'Input.insertText', {
      text: String(targetCell),
    });
    await sendEnterKey(tabId);
    await sleep(VERIFY_WAIT_MS);

    const readBack = await evalInTab(tabId, buildReadNameBoxExpression());
    if (readBack && readBack.ok === true && typeof readBack.value === 'string') {
      lastReadValue = readBack.value;
      if (readBack.value.trim().toUpperCase() === targetCell.toUpperCase()) {
        return { ok: true };
      }
    }
  }
  return { ok: false, lastReadValue };
}

async function handleReadActiveCell(explicitTabId) {
  if (session.state === 'running') {
    return {
      ok: false,
      error: 'Auto-Fill sedang berjalan. Jeda atau hentikan proses terlebih dahulu.',
    };
  }

  const tab = await resolveTargetTab(explicitTabId);
  if (!tab || typeof tab.id !== 'number') {
    return {
      ok: false,
      error: 'Tidak ada tab aktif ditemukan. Fokuskan ke tab web spreadsheet terlebih dahulu.',
    };
  }
  if (typeof tab.url === 'string' && isRestrictedTabUrl(tab.url)) {
    return {
      ok: false,
      error:
        'Tab aktif bukan halaman web spreadsheet yang valid. Fokuskan ke tab Google Sheets / .XLSX terlebih dahulu.',
    };
  }

  try {
    await attachDebugger(tab.id);
    const href = await evalInTab(tab.id, buildReadLocationHrefExpression());
    if (!isGoogleSheetsUrl(href)) {
      return {
        ok: false,
        error:
          'Tab aktif bukan halaman Google Sheets (docs.google.com/spreadsheets). Fokuskan ke tab spreadsheet terlebih dahulu.',
      };
    }
    const result = await evalInTab(tab.id, buildReadNameBoxExpression());
    if (!result || result.ok !== true) {
      return {
        ok: false,
        error: formatSelectorDiagnostic({
          context: 'readActiveCell',
          nameBoxFound: Boolean(result?.nameBoxFound),
        }),
      };
    }
    const parsed = parseA1(result.value);
    if (!parsed) {
      return {
        ok: false,
        error: `Nilai Name Box ("${result.value}") bukan alamat sel tunggal. Klik satu sel (mis. J10) lalu coba lagi.`,
      };
    }
    return { ok: true, cell: parsed.a1 };
  } catch (err) {
    return {
      ok: false,
      error: session.attached
        ? formatSelectorDiagnostic({
            context: 'readActiveCell',
            exceptionText: err?.message || String(err),
          })
        : classifyAttachError(err),
    };
  } finally {
    await detachDebuggerSafe(tab.id);
  }
}

async function runAutoFillLoop(startIndex, explicitTabId) {
  const tab = await resolveTargetTab(explicitTabId);
  if (!tab || typeof tab.id !== 'number') {
    session.state = 'aborted';
    broadcastProgress({
      state: 'aborted',
      index: session.lastCompletedIndex,
      lastCompletedIndex: session.lastCompletedIndex,
      total: session.queue.length,
      error: 'Tidak ada tab aktif ditemukan. Fokuskan ke tab web spreadsheet terlebih dahulu.',
    });
    return;
  }

  if (typeof tab.url === 'string' && isRestrictedTabUrl(tab.url)) {
    session.state = 'aborted';
    broadcastProgress({
      state: 'aborted',
      index: session.lastCompletedIndex,
      lastCompletedIndex: session.lastCompletedIndex,
      total: session.queue.length,
      error:
        'Tab aktif bukan halaman web spreadsheet yang valid. Fokuskan ke tab Google Sheets / .XLSX terlebih dahulu.',
    });
    return;
  }

  session.state = 'running';
  session.pauseRequested = false;
  session.stopRequested = false;

  try {
    await attachDebugger(tab.id);

    // Verify actual URL via Runtime.evaluate after attach
    const href = await evalInTab(tab.id, buildReadLocationHrefExpression());
    if (!isGoogleSheetsUrl(href)) {
      session.state = 'aborted';
      broadcastProgress({
        state: 'aborted',
        index: session.lastCompletedIndex,
        lastCompletedIndex: session.lastCompletedIndex,
        total: session.queue.length,
        error:
          'Tab aktif bukan halaman Google Sheets (docs.google.com/spreadsheets). Fokuskan ke tab spreadsheet terlebih dahulu.',
        reason: 'NOT_GOOGLE_SHEETS',
      });
      return;
    }

    // Initial environment check
    const env = await evalInTab(tab.id, buildCheckEnvironmentExpression());
    if (!env || env.nameBoxFound !== true || env.formulaBarFound !== true) {
      session.state = 'aborted';
      await detachDebuggerSafe(tab.id);
      broadcastProgress({
        state: 'aborted',
        index: session.lastCompletedIndex,
        lastCompletedIndex: session.lastCompletedIndex,
        total: session.queue.length,
        error: formatSelectorDiagnostic({
          context: 'initCheck',
          nameBoxFound: Boolean(env?.nameBoxFound),
          formulaBarFound: Boolean(env?.formulaBarFound),
        }),
        reason: 'SELECTOR_MISSING',
      });
      return;
    }

    broadcastProgress({
      state: 'running',
      index: startIndex,
      lastCompletedIndex: session.lastCompletedIndex,
      total: session.queue.length,
      currentCell: session.queue[startIndex]?.targetCell || null,
    });

    for (let i = startIndex; i < session.queue.length; i++) {
      if (session.stopRequested || !session.attached) {
        break;
      }
      if (session.pauseRequested) {
        session.state = 'paused';
        broadcastProgress({
          state: 'paused',
          index: i,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: session.queue[i]?.targetCell || null,
          reason: 'USER_PAUSED',
        });
        return;
      }

      const item = session.queue[i];

      // Safeguard #4: Check tab visibility & selectors before touching the sheet
      const stepEnv = await evalInTab(tab.id, buildCheckEnvironmentExpression());
      if (!stepEnv || stepEnv.nameBoxFound !== true || stepEnv.formulaBarFound !== true) {
        session.state = 'aborted';
        broadcastProgress({
          state: 'aborted',
          index: i,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: item.targetCell,
          error: formatSelectorDiagnostic({
            context: `step(${item.targetCell})`,
            nameBoxFound: Boolean(stepEnv?.nameBoxFound),
            formulaBarFound: Boolean(stepEnv?.formulaBarFound),
          }),
          reason: 'SELECTOR_MISSING',
        });
        return;
      }

      if (stepEnv.visibilityState === 'hidden') {
        session.state = 'paused';
        broadcastProgress({
          state: 'paused',
          index: i,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: item.targetCell,
          reason: 'TAB_HIDDEN',
          error:
            'Tab spreadsheet tidak aktif / tersembunyi. Fokuskan kembali ke tab spreadsheet lalu klik Lanjutkan.',
        });
        return;
      }

      // Safeguard #1: Navigate via Name Box + read-back verification (retry up to 3x)
      const navRes = await navigateAndVerifyCell(tab.id, item.targetCell);
      if (navRes.abortedOrPaused) {
        if (session.pauseRequested && !session.stopRequested) {
          session.state = 'paused';
          broadcastProgress({
            state: 'paused',
            index: i,
            lastCompletedIndex: session.lastCompletedIndex,
            total: session.queue.length,
            currentCell: item.targetCell,
            reason: 'USER_PAUSED',
          });
          return;
        }
        break;
      }

      if (!navRes.ok) {
        session.state = 'aborted';
        const errMsg = navRes.selectorMissing
          ? navRes.error
          : `Gagal memverifikasi perpindahan ke sel ${item.targetCell} setelah ${VERIFY_RETRY_MAX}x percobaan (terbaca: "${navRes.lastReadValue || ''}"). Gunakan Opsi A (Copy TSV) jika perlu.`;
        broadcastProgress({
          state: 'aborted',
          index: i,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: item.targetCell,
          logEntry: {
            status: 'ERROR',
            targetCell: item.targetCell,
            value: item.value,
            text: `${item.targetCell} gagal diverifikasi di Name Box`,
          },
          error: errMsg,
          reason: navRes.selectorMissing ? 'SELECTOR_MISSING' : 'VERIFY_FAILED',
        });
        return;
      }

      // Safeguard #2: Strict Formula Bar emptiness check before typing
      const formulaRes = await evalInTab(tab.id, buildReadFormulaBarExpression());
      if (
        !formulaRes ||
        formulaRes.ok !== true ||
        typeof formulaRes.rawText !== 'string' ||
        !formulaRes.rect
      ) {
        session.state = 'aborted';
        broadcastProgress({
          state: 'aborted',
          index: i,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: item.targetCell,
          error: formatSelectorDiagnostic({
            context: `readFormulaBar(${item.targetCell})`,
            formulaBarFound: Boolean(formulaRes?.formulaBarFound),
          }),
          reason: 'SELECTOR_MISSING',
        });
        return;
      }

      const normalizedLive = normalizeFormulaBarText(formulaRes.rawText);
      if (normalizedLive !== '') {
        // Live cell is non-empty (including "0") -> skip safely
        session.lastCompletedIndex = i;
        broadcastProgress({
          state: 'running',
          index: i + 1,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: item.targetCell,
          logEntry: {
            status: 'SKIPPED_NON_EMPTY_LIVE',
            targetCell: item.targetCell,
            value: item.value,
            liveValue: normalizedLive,
            text: `${item.targetCell} dilewati (live non-empty: "${normalizedLive}")`,
          },
        });
        await sleep(Math.min(120, session.delayMs));
        continue;
      }

      // Safeguard #3: Click Formula Bar dynamically -> type digits via keyDown/keyUp -> Enter commit
      await clickFormulaBar(tab.id, formulaRes.rect);
      await typeValueKeyEvents(tab.id, item.value);
      await sendEnterKey(tab.id);
      await sleep(VERIFY_WAIT_MS);

      // Post-Write Read-Back (Anti Fake Log): navigate back to targetCell and verify Formula Bar
      const postNav = await navigateAndVerifyCell(tab.id, item.targetCell);
      if (!postNav.ok) {
        session.state = 'aborted';
        broadcastProgress({
          state: 'aborted',
          index: i,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: item.targetCell,
          logEntry: {
            status: 'ERROR',
            targetCell: item.targetCell,
            value: item.value,
            text: `${item.targetCell} gagal verifikasi pasca-tulis`,
          },
          error: `WRITE_VERIFY_FAILED (target: ${item.targetCell}, ditulis: ${item.value}, terbaca: <gagal navigasi balik>)`,
          reason: 'WRITE_VERIFY_FAILED',
        });
        return;
      }

      const afterRes = await evalInTab(tab.id, buildReadFormulaBarExpression());
      const actualVal =
        afterRes && afterRes.ok === true && typeof afterRes.rawText === 'string'
          ? normalizeFormulaBarText(afterRes.rawText)
          : '<tidak terbaca>';
      const expectedVal = normalizeFormulaBarText(String(item.value));

      if (actualVal !== expectedVal) {
        session.state = 'aborted';
        const displayActual = actualVal === '' ? '<kosong>' : actualVal;
        broadcastProgress({
          state: 'aborted',
          index: i,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          currentCell: item.targetCell,
          logEntry: {
            status: 'ERROR',
            targetCell: item.targetCell,
            value: item.value,
            text: `${item.targetCell} WRITE_VERIFY_FAILED (ditulis: ${expectedVal}, terbaca: ${displayActual})`,
          },
          error: `WRITE_VERIFY_FAILED (target: ${item.targetCell}, ditulis: ${expectedVal}, terbaca: ${displayActual})`,
          reason: 'WRITE_VERIFY_FAILED',
        });
        return;
      }

      session.lastCompletedIndex = i;
      broadcastProgress({
        state: 'running',
        index: i + 1,
        lastCompletedIndex: session.lastCompletedIndex,
        total: session.queue.length,
        currentCell: item.targetCell,
        logEntry: {
          status: 'WRITTEN',
          targetCell: item.targetCell,
          value: item.value,
          text: `${item.targetCell} <- ${item.value}`,
        },
      });

      // Interruptible delay
      const stepWait = 50;
      let waited = 0;
      while (waited < session.delayMs) {
        if (session.stopRequested || session.pauseRequested || !session.attached) {
          break;
        }
        const chunk = Math.min(stepWait, session.delayMs - waited);
        await sleep(chunk);
        waited += chunk;
      }
    }

    if (session.stopRequested) {
      session.state = 'aborted';
      broadcastProgress({
        state: 'aborted',
        index: session.lastCompletedIndex + 1,
        lastCompletedIndex: session.lastCompletedIndex,
        total: session.queue.length,
        reason: 'USER_STOPPED',
      });
    } else if (session.state === 'running' && session.lastCompletedIndex >= session.queue.length - 1) {
      session.state = 'done';
      broadcastProgress({
        state: 'done',
        index: session.queue.length,
        lastCompletedIndex: session.lastCompletedIndex,
        total: session.queue.length,
      });
    }
  } catch (err) {
    if (session.state !== 'paused' && session.state !== 'aborted') {
      const errorMsg = session.attached
        ? `Terjadi kesalahan saat Auto-Fill (${err?.message || err})`
        : classifyAttachError(err);
      session.state = 'aborted';
      broadcastProgress({
        state: 'aborted',
        index: session.lastCompletedIndex + 1,
        lastCompletedIndex: session.lastCompletedIndex,
        total: session.queue.length,
        error: errorMsg,
      });
    }
  } finally {
    await detachDebuggerSafe(tab.id);
  }
}

// Listen for external debugger detach (e.g. user clicked Cancel on yellow banner)
if (typeof chrome !== 'undefined' && chrome.debugger && chrome.debugger.onDetach) {
  chrome.debugger.onDetach.addListener((source, reason) => {
    if (session.detachingInternally) {
      return;
    }
    if (session.tabId !== null && source.tabId === session.tabId) {
      session.attached = false;
      if (session.state === 'running') {
        session.state = 'paused';
        session.pauseRequested = true;
        broadcastProgress({
          state: 'paused',
          index: session.lastCompletedIndex + 1,
          lastCompletedIndex: session.lastCompletedIndex,
          total: session.queue.length,
          reason: 'DEBUGGER_DETACHED',
          error: `Sesi debugger ditutup (${reason}). Klik Lanjutkan untuk meneruskan dari checkpoint atau gunakan Opsi A (Copy TSV).`,
        });
      }
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) {
      return false;
    }

    if (message.type === MSG_READ_ACTIVE_CELL) {
      handleReadActiveCell(message.tabId).then(sendResponse);
      return true;
    }

    if (message.type === MSG_AUTOFILL_START) {
      if (session.state === 'running') {
        sendResponse({ ok: false, error: 'Auto-Fill sedang berjalan.' });
        return false;
      }
      const queue = Array.isArray(message.queue) ? message.queue : [];
      if (queue.length === 0) {
        sendResponse({ ok: false, error: 'Tidak ada sel yang perlu ditulis dalam antrean.' });
        return false;
      }
      const startIndex =
        Number.isInteger(message.startIndex) && message.startIndex >= 0
          ? message.startIndex
          : 0;

      session.queue = queue;
      session.delayMs = clampDelayMs(message.delayMs);
      session.lastCompletedIndex = startIndex - 1;
      sendResponse({ ok: true });
      runAutoFillLoop(startIndex, message.tabId);
      return false;
    }

    if (message.type === MSG_AUTOFILL_PAUSE) {
      if (session.state === 'running') {
        session.pauseRequested = true;
      }
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === MSG_AUTOFILL_RESUME) {
      if (session.state === 'running') {
        sendResponse({ ok: false, error: 'Auto-Fill sudah berjalan.' });
        return false;
      }
      const queue =
        Array.isArray(message.queue) && message.queue.length > 0 ? message.queue : session.queue;
      const resumeIndex =
        Number.isInteger(message.startIndex) && message.startIndex >= 0
          ? message.startIndex
          : session.lastCompletedIndex + 1;

      if (!queue || resumeIndex >= queue.length) {
        sendResponse({ ok: false, error: 'Tidak ada sel tersisa untuk dilanjutkan.' });
        return false;
      }

      session.queue = queue;
      if (message.delayMs !== undefined) {
        session.delayMs = clampDelayMs(message.delayMs);
      }
      session.lastCompletedIndex = resumeIndex - 1;
      sendResponse({ ok: true });
      runAutoFillLoop(resumeIndex, message.tabId);
      return false;
    }

    if (message.type === MSG_AUTOFILL_STOP) {
      session.stopRequested = true;
      session.pauseRequested = false;
      const targetTabId =
        typeof message.tabId === 'number' ? message.tabId : session.tabId;
      if (session.state !== 'running') {
        session.state = 'idle';
        session.lastCompletedIndex = -1;
        session.queue = [];
        detachDebuggerSafe(targetTabId).then(() => {
          broadcastProgress({
            state: 'aborted',
            index: 0,
            lastCompletedIndex: -1,
            total: 0,
            reason: 'USER_STOPPED',
          });
          sendResponse({ ok: true });
        });
        return true;
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
}
