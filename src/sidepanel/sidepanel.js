import { parseCsv } from '../core/csvParser.js';
import { parseSheetHtml, parseSheetPlainText } from '../core/sheetClipboardParser.js';
import { evaluateGrades } from '../core/gradingEngine.js';
import { formatAlertReport, formatWarningMessage } from '../core/reportFormatter.js';
import { parseA1, buildAutoFillQueue } from '../core/cellCoords.js';
import { formatWeekToTsv } from '../adapters/tsvClipboardAdapter.js';
import {
  DEFAULT_DELAY_MS,
  MSG_READ_ACTIVE_CELL,
  MSG_AUTOFILL_START,
  MSG_AUTOFILL_PAUSE,
  MSG_AUTOFILL_RESUME,
  MSG_AUTOFILL_STOP,
  MSG_AUTOFILL_PROGRESS,
  clampDelayMs,
} from '../adapters/cdpAutoFillAdapter.js';

const STORAGE_KEY = 'iaf_session_v1';

const state = {
  csvFileName: '',
  csvRawText: '',
  csvData: null,
  sheetHtml: '',
  sheetPlain: '',
  sheetSnapshot: null,
  writePlan: null,
  activeAlertTab: 'all',
  activePreviewWeek: null,
  // Opsi B (CDP) state
  selectedWeeks: [],
  anchorCell: '',
  anchorKey: '',
  delayMs: DEFAULT_DELAY_MS,
  cdpState: 'idle', // 'idle' | 'running' | 'paused' | 'done' | 'aborted'
  cdpQueue: [],
  cdpLastCompletedIndex: -1,
  cdpTotal: 0,
  cdpCurrentCell: null,
  cdpError: '',
  cdpLogs: [],
};

const els = {
  appVersion: document.getElementById('app-version'),
  btnResetAll: document.getElementById('btn-reset-all'),
  csvDropzone: document.getElementById('csv-dropzone'),
  csvFileInput: document.getElementById('csv-file-input'),
  btnClearCsv: document.getElementById('btn-clear-csv'),
  csvStatus: document.getElementById('csv-status'),
  csvError: document.getElementById('csv-error'),
  csvDupWarning: document.getElementById('csv-dup-warning'),
  sheetPasteBox: document.getElementById('sheet-paste-box'),
  btnClearSheet: document.getElementById('btn-clear-sheet'),
  sheetBadges: document.getElementById('sheet-badges'),
  sheetFallbackBanner: document.getElementById('sheet-fallback-banner'),
  sheetError: document.getElementById('sheet-error'),
  sectionSummary: document.getElementById('section-summary'),
  statFilledValid: document.getElementById('stat-filled-valid'),
  statFilledZero: document.getElementById('stat-filled-zero'),
  statAbsentOk: document.getElementById('stat-absent-ok'),
  statAlertTotal: document.getElementById('stat-alert-total'),
  unmatchedWeeksBanner: document.getElementById('unmatched-weeks-banner'),
  copyWeekButtons: document.getElementById('copy-week-buttons'),
  pasteInstruction: document.getElementById('paste-instruction'),
  // Opsi B (CDP)
  sectionCdp: document.getElementById('section-cdp'),
  cdpStateBadge: document.getElementById('cdp-state-badge'),
  cdpWeekChecklist: document.getElementById('cdp-week-checklist'),
  cdpQueueSummary: document.getElementById('cdp-queue-summary'),
  cdpAnchorCell: document.getElementById('cdp-anchor-cell'),
  btnReadActiveCell: document.getElementById('btn-read-active-cell'),
  cdpAnchorKey: document.getElementById('cdp-anchor-key'),
  cdpDelayMs: document.getElementById('cdp-delay-ms'),
  cdpError: document.getElementById('cdp-error'),
  btnCdpStart: document.getElementById('btn-cdp-start'),
  btnCdpPause: document.getElementById('btn-cdp-pause'),
  btnCdpResume: document.getElementById('btn-cdp-resume'),
  btnCdpStop: document.getElementById('btn-cdp-stop'),
  cdpProgressWrap: document.getElementById('cdp-progress-wrap'),
  cdpProgressLabel: document.getElementById('cdp-progress-label'),
  cdpCurrentCell: document.getElementById('cdp-current-cell'),
  cdpProgressBar: document.getElementById('cdp-progress-bar'),
  cdpLogList: document.getElementById('cdp-log-list'),
  // Alerts & Preview
  sectionAlerts: document.getElementById('section-alerts'),
  btnCopyWarning: document.getElementById('btn-copy-warning'),
  btnCopyReport: document.getElementById('btn-copy-report'),
  alertTabs: document.getElementById('alert-tabs'),
  alertList: document.getElementById('alert-list'),
  sectionPreview: document.getElementById('section-preview'),
  previewWeekTabs: document.getElementById('preview-week-tabs'),
  thLp: document.getElementById('th-lp'),
  thAp: document.getElementById('th-ap'),
  thLa: document.getElementById('th-la'),
  previewTbody: document.getElementById('preview-tbody'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
let saveTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2600);
}

async function copyTextSafe(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

function initVersion() {
  let version = '1.1.0';
  if (
    typeof chrome !== 'undefined' &&
    chrome.runtime &&
    typeof chrome.runtime.getManifest === 'function'
  ) {
    const manifest = chrome.runtime.getManifest();
    if (manifest && manifest.version) {
      version = manifest.version;
    }
  }
  els.appVersion.textContent = `v${version}`;
}

function clearElement(el) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
}

function createBadge(text, variant) {
  const span = document.createElement('span');
  span.className = `badge ${variant}`;
  span.textContent = text;
  return span;
}

// ============================================================================
// Local Session Persistence (chrome.storage.local)
// ============================================================================

function scheduleSaveSession() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const payload = {
      csvFileName: state.csvFileName,
      csvRawText: state.csvRawText,
      sheetHtml: state.sheetHtml,
      sheetPlain: state.sheetPlain,
      anchorCell: state.anchorCell,
      anchorKey: state.anchorKey,
      selectedWeeks: state.selectedWeeks,
      delayMs: state.delayMs,
      autoFillCheckpoint: {
        state: state.cdpState === 'running' ? 'paused' : state.cdpState,
        lastCompletedIndex: state.cdpLastCompletedIndex,
        total: state.cdpTotal,
        queue: state.cdpQueue,
        logs: state.cdpLogs.slice(-100),
      },
    };
    chrome.storage.local.set({ [STORAGE_KEY]: payload }).catch((err) => {
      console.warn('[IAutoFill] Gagal menyimpan sesi lokal (kemungkinan kuota):', err);
    });
  }, 300);
}

function clearSavedSession() {
  clearTimeout(saveTimer);
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.remove(STORAGE_KEY).catch(() => {});
  }
}

async function restoreSession() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
    return;
  }
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const saved = result?.[STORAGE_KEY];
    if (!saved || typeof saved !== 'object') {
      return;
    }

    if (typeof saved.anchorCell === 'string') {
      state.anchorCell = saved.anchorCell;
      els.cdpAnchorCell.value = saved.anchorCell;
    }
    if (typeof saved.anchorKey === 'string') {
      state.anchorKey = saved.anchorKey;
    }
    if (Array.isArray(saved.selectedWeeks)) {
      state.selectedWeeks = saved.selectedWeeks.map(Number).filter(Number.isInteger);
    }
    if (saved.delayMs !== undefined) {
      state.delayMs = clampDelayMs(saved.delayMs);
      els.cdpDelayMs.value = String(state.delayMs);
    }

    if (typeof saved.csvRawText === 'string' && saved.csvRawText.trim() !== '') {
      try {
        state.csvData = parseCsv(saved.csvRawText);
        state.csvRawText = saved.csvRawText;
        state.csvFileName = saved.csvFileName || 'sesi-tersimpan.csv';
        renderCsvStatus();
      } catch {
        // Ignore corrupted saved CSV
      }
    }

    if (
      (typeof saved.sheetHtml === 'string' && saved.sheetHtml.trim() !== '') ||
      (typeof saved.sheetPlain === 'string' && saved.sheetPlain.trim() !== '')
    ) {
      try {
        let snapshot = null;
        if (saved.sheetHtml && saved.sheetHtml.trim() !== '') {
          try {
            snapshot = parseSheetHtml(saved.sheetHtml);
          } catch {
            snapshot = parseSheetPlainText(saved.sheetPlain || '');
          }
        } else {
          snapshot = parseSheetPlainText(saved.sheetPlain || '');
        }
        state.sheetHtml = saved.sheetHtml || '';
        state.sheetPlain = saved.sheetPlain || '';
        state.sheetSnapshot = snapshot;
        els.sheetPasteBox.textContent = `Snapshot dipulihkan: ${snapshot.rows.length} baris mahasiswa.`;
        renderSheetStatus();
      } catch {
        // Ignore corrupted saved snapshot
      }
    }

    if (saved.autoFillCheckpoint && typeof saved.autoFillCheckpoint === 'object') {
      const cp = saved.autoFillCheckpoint;
      if (cp.state === 'paused' && Array.isArray(cp.queue) && cp.queue.length > 0) {
        state.cdpState = 'paused';
        state.cdpQueue = cp.queue;
        state.cdpLastCompletedIndex = Number.isInteger(cp.lastCompletedIndex)
          ? cp.lastCompletedIndex
          : -1;
        state.cdpTotal = cp.queue.length;
        state.cdpLogs = Array.isArray(cp.logs) ? cp.logs : [];
      }
    }

    recompute(false);
  } catch (err) {
    console.warn('[IAutoFill] Gagal memulihkan sesi lokal:', err);
  }
}

// ============================================================================
// CSV & Sheet Handlers
// ============================================================================

function handleCsvFile(file) {
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const rawText = typeof reader.result === 'string' ? reader.result : '';
    try {
      const parsed = parseCsv(rawText);
      state.csvFileName = file.name;
      state.csvRawText = rawText;
      state.csvData = parsed;
      els.csvError.classList.add('hidden');
      renderCsvStatus();
      recompute(true);
    } catch (err) {
      state.csvData = null;
      state.csvFileName = '';
      state.csvRawText = '';
      els.csvStatus.classList.add('hidden');
      els.csvDupWarning.classList.add('hidden');
      els.btnClearCsv.classList.add('hidden');
      els.csvError.textContent = err.message || 'Gagal membaca file CSV.';
      els.csvError.classList.remove('hidden');
      recompute(true);
    }
  };
  reader.onerror = () => {
    els.csvError.textContent = 'Gagal membaca file dari disk.';
    els.csvError.classList.remove('hidden');
  };
  reader.readAsText(file, 'UTF-8');
}

function renderCsvStatus() {
  clearElement(els.csvStatus);
  if (!state.csvData) {
    els.csvStatus.classList.add('hidden');
    els.csvDupWarning.classList.add('hidden');
    els.btnClearCsv.classList.add('hidden');
    return;
  }

  els.btnClearCsv.classList.remove('hidden');
  els.csvStatus.classList.remove('hidden');

  const fileLine = document.createElement('div');
  const strongName = document.createElement('strong');
  strongName.textContent = state.csvFileName || 'CSV dimuat';
  fileLine.appendChild(strongName);
  fileLine.appendChild(
    document.createTextNode(` · ${Object.keys(state.csvData.recordsByNpm).length} NPM unik`)
  );
  els.csvStatus.appendChild(fileLine);

  const badgeRow = document.createElement('div');
  badgeRow.className = 'badge-row';
  if (state.csvData.weeks.length > 0) {
    for (const w of state.csvData.weeks) {
      badgeRow.appendChild(createBadge(`M${w}`, 'badge-accent'));
    }
  } else {
    badgeRow.appendChild(createBadge('Tidak ada kolom M{n} terdeteksi', 'badge-warn'));
  }
  els.csvStatus.appendChild(badgeRow);

  const warnings = [];
  if (state.csvData.duplicateHeaders.length > 0) {
    const keys = state.csvData.duplicateHeaders.map((d) => d.key).join(', ');
    warnings.push(
      `ALERT HEADER: Terdeteksi kolom ganda di CSV (${keys}). Kolom terkait akan ditahan otomatis.`
    );
  }
  if (state.csvData.missingHeaders && state.csvData.missingHeaders.length > 0) {
    const keys = state.csvData.missingHeaders.map((m) => m.key).join(', ');
    warnings.push(
      `ALERT HEADER: Kolom ${keys} tidak ditemukan di file CSV — cek nama header atau centang export iLab.`
    );
  }

  if (warnings.length > 0) {
    els.csvDupWarning.textContent = warnings.join(' ');
    els.csvDupWarning.classList.remove('hidden');
  } else {
    els.csvDupWarning.classList.add('hidden');
  }
}

function handleSheetPaste(event) {
  event.preventDefault();
  const clipboard = event.clipboardData;
  if (!clipboard) {
    return;
  }

  const html = clipboard.getData('text/html') || '';
  const plain = clipboard.getData('text/plain') || '';

  try {
    let snapshot = null;
    if (html.trim() !== '') {
      try {
        snapshot = parseSheetHtml(html);
      } catch {
        snapshot = parseSheetPlainText(plain);
      }
    } else {
      snapshot = parseSheetPlainText(plain);
    }

    state.sheetHtml = html;
    state.sheetPlain = plain;
    state.sheetSnapshot = snapshot;
    els.sheetError.classList.add('hidden');
    els.sheetPasteBox.textContent = `Snapshot dimuat: ${snapshot.rows.length} baris mahasiswa.`;
    renderSheetStatus();
    recompute(true);
  } catch (err) {
    state.sheetHtml = '';
    state.sheetPlain = '';
    state.sheetSnapshot = null;
    els.sheetPasteBox.textContent = '';
    renderSheetStatus();
    els.sheetError.textContent =
      err.message ||
      'Data yang ditempel belum berupa blok sel tabel. Blok area baris mahasiswa di spreadsheet lalu tekan Ctrl+C.';
    els.sheetError.classList.remove('hidden');
    recompute(true);
  }
}

function renderSheetStatus() {
  clearElement(els.sheetBadges);
  if (!state.sheetSnapshot) {
    els.sheetBadges.classList.add('hidden');
    els.sheetFallbackBanner.classList.add('hidden');
    els.btnClearSheet.classList.add('hidden');
    return;
  }

  els.btnClearSheet.classList.remove('hidden');
  els.sheetBadges.classList.remove('hidden');

  if (state.sheetSnapshot.hasHtmlColors) {
    els.sheetBadges.appendChild(createBadge('✓ HTML Warna Terdeteksi', 'badge-ok'));
  } else {
    els.sheetBadges.appendChild(createBadge('⚠ Fallback Teks Saja', 'badge-warn'));
  }

  els.sheetBadges.appendChild(
    createBadge(`${state.sheetSnapshot.rows.length} NPM terbaca`, 'badge-accent')
  );

  if (state.sheetSnapshot.usedFallbackMapping) {
    els.sheetBadges.appendChild(createBadge('Default Mapping', 'badge-warn'));
    if ((state.sheetSnapshot.columnCount ?? 0) < 27) {
      els.sheetFallbackBanner.textContent =
        'Kolom AA (keterangan) tidak ikut terblok — blok dari kolom A sampai AA (disarankan mulai baris header A9:AA...) agar status Tidak Aktif & Pindah jadwal terbaca.';
    } else {
      els.sheetFallbackBanner.textContent =
        'Baris header tidak ikut terblok. Sistem memakai pemetaan kolom default (A=NPM, B=KELAS, C=NAMA, D–X=LP1–LA7, AA=keterangan). Pastikan urutan kolom spreadsheet sesuai.';
    }
    els.sheetFallbackBanner.classList.remove('hidden');
  } else {
    els.sheetBadges.appendChild(createBadge('Header Otomatis', 'badge-ok'));
    els.sheetFallbackBanner.classList.add('hidden');
  }
}

function recompute(shouldSave = true) {
  if (!state.csvData || !state.sheetSnapshot) {
    state.writePlan = null;
    state.activePreviewWeek = null;
    els.sectionSummary.classList.add('hidden');
    els.sectionCdp.classList.add('hidden');
    els.sectionAlerts.classList.add('hidden');
    els.sectionPreview.classList.add('hidden');
    if (shouldSave) {
      scheduleSaveSession();
    }
    return;
  }

  state.writePlan = evaluateGrades(state.csvData, state.sheetSnapshot);
  if (
    state.writePlan.weeks.length > 0 &&
    !state.writePlan.weeks.includes(state.activePreviewWeek)
  ) {
    state.activePreviewWeek = state.writePlan.weeks[0];
  } else if (state.writePlan.weeks.length === 0) {
    state.activePreviewWeek = null;
  }

  // Sync selectedWeeks for Opsi B
  const validSelected = state.selectedWeeks.filter((w) => state.writePlan.weeks.includes(w));
  state.selectedWeeks =
    validSelected.length > 0 ? validSelected : [...state.writePlan.weeks];

  renderSummaryAndActions();
  renderCdpSection();
  renderAlerts();
  renderPreview();

  if (shouldSave) {
    scheduleSaveSession();
  }
}

// ============================================================================
// Summary & Opsi A (Copy TSV)
// ============================================================================

function getAllAlertBuckets(alerts) {
  return {
    missingAllThree: alerts.missingAllThree || [],
    missingPartial: alerts.missingPartial || [],
    absentHasGrade: alerts.absentHasGrade || [],
    conflictDup: [...(alerts.conflictExisting || []), ...(alerts.duplicateExisting || [])],
    inactiveHasGrade: alerts.inactiveHasGrade || [],
    statusNpm: [...(alerts.statusMismatch || []), ...(alerts.npmMismatch || [])],
    headerDuplicates: alerts.headerDuplicates || [],
  };
}

function countTotalAlerts(alerts) {
  const b = getAllAlertBuckets(alerts);
  return (
    b.missingAllThree.length +
    b.missingPartial.length +
    b.absentHasGrade.length +
    b.conflictDup.length +
    b.inactiveHasGrade.length +
    b.statusNpm.length +
    b.headerDuplicates.length
  );
}

function updatePasteInstruction(weeksOrWeek) {
  clearElement(els.pasteInstruction);
  let targetCell = 'LP{w}';
  if (Array.isArray(weeksOrWeek) && weeksOrWeek.length > 0) {
    targetCell = weeksOrWeek.map((w) => `LP${w}`).join(' / ');
  } else if (typeof weeksOrWeek === 'number' && Number.isFinite(weeksOrWeek)) {
    targetCell = `LP${weeksOrWeek}`;
  }
  els.pasteInstruction.appendChild(document.createTextNode('Klik sel '));
  const strongCell = document.createElement('strong');
  strongCell.textContent = targetCell;
  els.pasteInstruction.appendChild(strongCell);
  els.pasteInstruction.appendChild(
    document.createTextNode(' baris mahasiswa pertama (bukan header), lalu tekan ')
  );
  const strongKey = document.createElement('strong');
  strongKey.textContent = 'Ctrl+Shift+V';
  els.pasteInstruction.appendChild(strongKey);
  els.pasteInstruction.appendChild(document.createTextNode('.'));
}

function renderSummaryAndActions() {
  const wp = state.writePlan;
  els.sectionSummary.classList.remove('hidden');

  els.statFilledValid.textContent = String(wp.summary.filledValid);
  els.statFilledZero.textContent = String(
    wp.summary.filledZeroAllThree + wp.summary.filledZeroPartial
  );
  els.statAbsentOk.textContent = String(wp.summary.keptZeroConsistent);
  els.statAlertTotal.textContent = String(countTotalAlerts(wp.alerts));

  if (wp.unmatchedCsvWeeks && wp.unmatchedCsvWeeks.length > 0) {
    const labels = wp.unmatchedCsvWeeks.map((w) => `LP${w}–LA${w}`).join(', ');
    els.unmatchedWeeksBanner.textContent = `Kolom ${labels} tidak ditemukan pada snapshot.`;
    els.unmatchedWeeksBanner.classList.remove('hidden');
  } else {
    els.unmatchedWeeksBanner.classList.add('hidden');
  }

  clearElement(els.copyWeekButtons);
  if (wp.weeks.length === 0) {
    const msg = document.createElement('div');
    msg.className = 'empty-state';
    msg.textContent = 'Tidak ada minggu yang cocok antara CSV dan snapshot.';
    els.copyWeekButtons.appendChild(msg);
    updatePasteInstruction(null);
    return;
  }

  updatePasteInstruction(wp.weeks);

  for (const week of wp.weeks) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-copy-week';
    btn.textContent = `Salin M${week} (LP${week}–LA${week})`;
    btn.addEventListener('click', async () => {
      try {
        const { tsv, rowCount, headerLabel } = formatWeekToTsv(wp, week);
        const copied = await copyTextSafe(tsv);
        state.activePreviewWeek = week;
        updatePasteInstruction(week);
        renderPreview();
        if (copied) {
          showToast(`Tersalin ${headerLabel} (${rowCount} baris). Tekan Ctrl+Shift+V di LP${week}.`);
        } else {
          showToast('Gagal menyalin ke clipboard.');
        }
      } catch (err) {
        showToast(err.message || 'Gagal menyiapkan TSV.');
      }
    });
    els.copyWeekButtons.appendChild(btn);
  }
}

// ============================================================================
// Opsi B — CDP Auto-Fill UI & Controls
// ============================================================================

function getAvailableAnchorKeys() {
  if (!state.writePlan || !state.sheetSnapshot) {
    return [];
  }
  const gradesMap = state.sheetSnapshot.columnMap?.grades || {};
  const keys = [];
  for (const w of state.writePlan.weeks) {
    for (const comp of ['LP', 'AP', 'LA']) {
      const k = `${comp}${w}`;
      if (typeof gradesMap[k] === 'number') {
        keys.push(k);
      }
    }
  }
  return keys;
}

function previewCdpQueue() {
  if (!state.writePlan || !state.sheetSnapshot || state.selectedWeeks.length === 0) {
    return { queue: [], error: '' };
  }
  const anchorKey = state.anchorKey;
  const gradesMap = state.sheetSnapshot.columnMap?.grades || {};
  if (!anchorKey || typeof gradesMap[anchorKey] !== 'number') {
    return { queue: [], error: '' };
  }

  // Use dummy A1 if anchorCell is empty just to count writable cells accurately
  const effectiveAnchor = parseA1(state.anchorCell) ? state.anchorCell : 'AA1';
  try {
    const queue = buildAutoFillQueue(
      state.writePlan,
      state.sheetSnapshot,
      state.selectedWeeks,
      effectiveAnchor,
      anchorKey
    );
    return { queue, error: '' };
  } catch (err) {
    return { queue: [], error: err.message || 'Gagal menghitung antrean.' };
  }
}

function renderCdpSection() {
  const wp = state.writePlan;
  if (!wp || wp.weeks.length === 0) {
    els.sectionCdp.classList.add('hidden');
    return;
  }

  els.sectionCdp.classList.remove('hidden');

  // 1. Anchor key dropdown
  const availableKeys = getAvailableAnchorKeys();
  const defaultAnchorKey =
    state.selectedWeeks.length > 0 && availableKeys.includes(`LP${state.selectedWeeks[0]}`)
      ? `LP${state.selectedWeeks[0]}`
      : availableKeys[0] || '';
  if (!availableKeys.includes(state.anchorKey)) {
    state.anchorKey = defaultAnchorKey;
  }

  clearElement(els.cdpAnchorKey);
  for (const key of availableKeys) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = key;
    if (key === state.anchorKey) {
      opt.selected = true;
    }
    els.cdpAnchorKey.appendChild(opt);
  }

  // 2. Week checklist
  clearElement(els.cdpWeekChecklist);
  const isLocked = state.cdpState === 'running';
  for (const w of wp.weeks) {
    const label = document.createElement('label');
    label.className = 'week-check-pill';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.selectedWeeks.includes(w);
    checkbox.disabled = isLocked;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        if (!state.selectedWeeks.includes(w)) {
          state.selectedWeeks.push(w);
          state.selectedWeeks.sort((a, b) => a - b);
        }
      } else {
        state.selectedWeeks = state.selectedWeeks.filter((item) => item !== w);
      }
      if (state.selectedWeeks.length > 0 && availableKeys.includes(`LP${state.selectedWeeks[0]}`)) {
        state.anchorKey = `LP${state.selectedWeeks[0]}`;
      }
      renderCdpSection();
      scheduleSaveSession();
    });

    // Count writable cells for this single week
    let weekCount = 0;
    try {
      const k = availableKeys.find((ak) => ak.endsWith(String(w))) || availableKeys[0];
      if (k) {
        weekCount = buildAutoFillQueue(wp, state.sheetSnapshot, [w], 'AA1', k).length;
      }
    } catch {
      weekCount = 0;
    }

    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(`M${w} (${weekCount} sel)`));
    els.cdpWeekChecklist.appendChild(label);
  }

  // 3. Queue summary & button states
  const { queue, error: queueErr } = previewCdpQueue();
  const estSeconds = Math.ceil((queue.length * (state.delayMs + 120)) / 1000);
  els.cdpQueueSummary.textContent = `${queue.length} sel akan ditulis (~${estSeconds} detik)`;

  const isAnchorValid = Boolean(parseA1(state.anchorCell));
  const gradesMap = state.sheetSnapshot.columnMap?.grades || {};
  const isAnchorKeyValid =
    Boolean(state.anchorKey) && typeof gradesMap[state.anchorKey] === 'number';

  const canStart =
    state.cdpState !== 'running' &&
    state.selectedWeeks.length > 0 &&
    isAnchorValid &&
    isAnchorKeyValid &&
    queue.length > 0 &&
    !queueErr;

  els.btnCdpStart.disabled = !canStart;
  els.cdpAnchorCell.disabled = isLocked;
  els.cdpAnchorKey.disabled = isLocked;
  els.cdpDelayMs.disabled = isLocked;
  els.btnReadActiveCell.disabled = isLocked;

  const hasResumeCheckpoint =
    state.cdpState === 'paused' &&
    state.cdpQueue.length > 0 &&
    state.cdpLastCompletedIndex + 1 < state.cdpQueue.length;

  els.btnCdpStart.classList.toggle('hidden', state.cdpState === 'running' || hasResumeCheckpoint);
  els.btnCdpPause.classList.toggle('hidden', state.cdpState !== 'running');
  els.btnCdpResume.classList.toggle('hidden', !hasResumeCheckpoint);
  els.btnCdpStop.classList.toggle(
    'hidden',
    state.cdpState !== 'running' && !hasResumeCheckpoint
  );

  // State badge
  const badgeMap = {
    idle: ['Siap', 'badge-accent'],
    running: ['Berjalan…', 'badge-ok'],
    paused: ['Dijeda', 'badge-warn'],
    done: ['Selesai', 'badge-ok'],
    aborted: ['Dihentikan', 'badge-danger'],
  };
  const [badgeText, badgeCls] = badgeMap[state.cdpState] || badgeMap.idle;
  els.cdpStateBadge.textContent = badgeText;
  els.cdpStateBadge.className = `badge ${badgeCls}`;

  // Error display
  const activeErr = state.cdpError || (isAnchorValid ? queueErr : '');
  if (activeErr) {
    els.cdpError.textContent = activeErr;
    els.cdpError.classList.remove('hidden');
  } else {
    els.cdpError.classList.add('hidden');
  }

  // Progress bar
  const showProgress =
    state.cdpTotal > 0 &&
    (state.cdpState === 'running' ||
      state.cdpState === 'paused' ||
      state.cdpState === 'done' ||
      state.cdpState === 'aborted');
  els.cdpProgressWrap.classList.toggle('hidden', !showProgress);
  if (showProgress) {
    const completed = Math.max(0, Math.min(state.cdpTotal, state.cdpLastCompletedIndex + 1));
    const pct = state.cdpTotal > 0 ? Math.round((completed / state.cdpTotal) * 100) : 0;
    els.cdpProgressLabel.textContent = `${completed} / ${state.cdpTotal} sel (${pct}%)`;
    els.cdpCurrentCell.textContent = state.cdpCurrentCell ? `Sel: ${state.cdpCurrentCell}` : '';
    els.cdpProgressBar.style.width = `${pct}%`;
  }

  // Logs (strictly textContent, anti-XSS)
  els.cdpLogList.classList.toggle('hidden', state.cdpLogs.length === 0);
  if (state.cdpLogs.length > 0) {
    clearElement(els.cdpLogList);
    for (const entry of state.cdpLogs) {
      const line = document.createElement('div');
      const cls =
        entry.status === 'WRITTEN'
          ? 'log-written'
          : entry.status === 'SKIPPED_NON_EMPTY_LIVE'
            ? 'log-skipped'
            : 'log-error';
      line.className = `cdp-log-item ${cls}`;
      line.textContent = entry.text;
      els.cdpLogList.appendChild(line);
    }
    els.cdpLogList.scrollTop = els.cdpLogList.scrollHeight;
  }
}

async function getCurrentWindowActiveTabId() {
  if (typeof chrome === 'undefined' || !chrome.tabs || typeof chrome.tabs.query !== 'function') {
    return undefined;
  }
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs.length > 0 && typeof tabs[0].id === 'number' ? tabs[0].id : undefined;
  } catch {
    return undefined;
  }
}

async function handleReadActiveCell() {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
    state.cdpError = 'API ekstensi Chrome tidak tersedia.';
    renderCdpSection();
    return;
  }

  state.cdpError = '';
  els.btnReadActiveCell.disabled = true;
  els.btnReadActiveCell.textContent = 'Membaca…';

  try {
    const tabId = await getCurrentWindowActiveTabId();
    const resp = await chrome.runtime.sendMessage({ type: MSG_READ_ACTIVE_CELL, tabId });
    if (resp && resp.ok && resp.cell) {
      state.anchorCell = resp.cell;
      els.cdpAnchorCell.value = resp.cell;
      showToast(`Sel aktif terbaca: ${resp.cell}`);
      scheduleSaveSession();
    } else {
      state.cdpError = resp?.error || 'Gagal membaca sel aktif dari Name Box.';
    }
  } catch (err) {
    state.cdpError = err?.message || 'Gagal berkomunikasi dengan service worker.';
  } finally {
    els.btnReadActiveCell.textContent = 'Ambil dari Sel Aktif';
    renderCdpSection();
  }
}

async function handleCdpStart() {
  if (!state.writePlan || !state.sheetSnapshot) {
    return;
  }
  state.cdpError = '';
  try {
    const queue = buildAutoFillQueue(
      state.writePlan,
      state.sheetSnapshot,
      state.selectedWeeks,
      state.anchorCell,
      state.anchorKey
    );
    if (queue.length === 0) {
      state.cdpError = 'Tidak ada sel baru yang perlu ditulis untuk minggu terpilih.';
      renderCdpSection();
      return;
    }

    state.cdpQueue = queue;
    state.cdpTotal = queue.length;
    state.cdpLastCompletedIndex = -1;
    state.cdpCurrentCell = queue[0].targetCell;
    state.cdpLogs = [];
    state.cdpState = 'running';
    renderCdpSection();

    const tabId = await getCurrentWindowActiveTabId();
    const resp = await chrome.runtime.sendMessage({
      type: MSG_AUTOFILL_START,
      tabId,
      queue,
      delayMs: state.delayMs,
      startIndex: 0,
    });
    if (!resp || !resp.ok) {
      state.cdpState = 'aborted';
      state.cdpError = resp?.error || 'Gagal memulai sesi Auto-Fill.';
      renderCdpSection();
    }
  } catch (err) {
    state.cdpState = 'aborted';
    state.cdpError = err?.message || 'Gagal membangun antrean Auto-Fill.';
    renderCdpSection();
  }
}

async function handleCdpPause() {
  await chrome.runtime.sendMessage({ type: MSG_AUTOFILL_PAUSE }).catch(() => {});
}

async function handleCdpResume() {
  if (state.cdpQueue.length === 0) {
    return;
  }
  state.cdpError = '';
  state.cdpState = 'running';
  renderCdpSection();

  const tabId = await getCurrentWindowActiveTabId();
  const resp = await chrome.runtime
    .sendMessage({
      type: MSG_AUTOFILL_RESUME,
      tabId,
      queue: state.cdpQueue,
      delayMs: state.delayMs,
      startIndex: state.cdpLastCompletedIndex + 1,
    })
    .catch((err) => ({ ok: false, error: err?.message }));

  if (!resp || !resp.ok) {
    state.cdpState = 'paused';
    state.cdpError = resp?.error || 'Gagal melanjutkan Auto-Fill.';
    renderCdpSection();
  }
}

async function handleCdpStop() {
  const tabId = await getCurrentWindowActiveTabId();
  await chrome.runtime.sendMessage({ type: MSG_AUTOFILL_STOP, tabId }).catch(() => {});
  state.cdpState = 'aborted';
  state.cdpQueue = [];
  state.cdpLastCompletedIndex = -1;
  state.cdpCurrentCell = null;
  renderCdpSection();
  scheduleSaveSession();
}

function handleCdpProgressMessage(msg) {
  if (!msg || msg.type !== MSG_AUTOFILL_PROGRESS) {
    return;
  }

  if (msg.state) {
    state.cdpState = msg.state;
  }
  if (Number.isInteger(msg.lastCompletedIndex)) {
    state.cdpLastCompletedIndex = msg.lastCompletedIndex;
  }
  if (Number.isInteger(msg.total) && msg.total > 0) {
    state.cdpTotal = msg.total;
  }
  if (msg.currentCell !== undefined) {
    state.cdpCurrentCell = msg.currentCell;
  }
  if (msg.logEntry) {
    state.cdpLogs.push(msg.logEntry);
  }
  if (msg.error) {
    state.cdpError = msg.error;
  } else if (msg.state === 'running' || msg.state === 'done') {
    state.cdpError = '';
  }

  if (msg.state === 'done') {
    showToast(`Auto-Fill selesai (${state.cdpTotal} sel diproses).`);
  }

  renderCdpSection();
  if (msg.state === 'paused' || msg.state === 'done' || msg.state === 'aborted') {
    scheduleSaveSession();
  }
}

// ============================================================================
// Alerts & Preview
// ============================================================================

function buildAlertItems(alerts) {
  const items = [];

  for (const d of alerts.headerDuplicates || []) {
    items.push({
      category: 'header',
      severity: 'sev-danger',
      tag: 'HEADER',
      title:
        d.type === 'MISSING_HEADER'
          ? `${d.key} (M${d.week}) tidak ditemukan`
          : `${d.key} (M${d.week}) duplikat`,
      detail: d.message,
      isPindahJadwal: false,
    });
  }

  for (const x of alerts.inactiveHasGrade || []) {
    items.push({
      category: 'inactive',
      severity: 'sev-danger',
      tag: 'TIDAK AKTIF',
      title: `${x.npm} · ${x.nama}`,
      detail: `M${x.week} ${x.key} ada nilai ${x.csvValue} di CSV (dipertahankan "${x.rawValue}").`,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  for (const x of alerts.statusMismatch || []) {
    items.push({
      category: 'statusNpm',
      severity: 'sev-danger',
      tag: 'STATUS',
      title: `${x.npm} · ${x.nama}`,
      detail: x.message,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  for (const x of alerts.npmMismatch || []) {
    items.push({
      category: 'statusNpm',
      severity: 'sev-danger',
      tag: x.direction === 'only_in_csv' ? 'NPM (CSV)' : 'NPM (SHEET)',
      title: `${x.npm} · ${x.nama}`,
      detail: x.message,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  for (const x of alerts.absentHasGrade || []) {
    items.push({
      category: 'absent',
      severity: 'sev-danger',
      tag: 'ABSEN (0)',
      title: `${x.npm} · ${x.nama}`,
      detail: `M${x.week} ${x.key}: Sheet 0, CSV ${x.csvValue} (tetap 0).`,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  for (const x of alerts.missingAllThree || []) {
    items.push({
      category: 'missingAll',
      severity: 'sev-danger',
      tag: '3/3 KOSONG',
      title: `${x.npm} · ${x.nama}`,
      detail: `M${x.week} (${x.missingKeys.join(', ')}) kosong semua -> diisi 0. Cek ulang kehadiran.`,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  for (const x of alerts.missingPartial || []) {
    items.push({
      category: 'missingPartial',
      severity: 'sev-warn',
      tag: '1–2 KOSONG',
      title: `${x.npm} · ${x.nama}`,
      detail: `M${x.week} (${x.missingKeys.join(', ')}) kosong -> diisi 0.`,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  for (const x of alerts.conflictExisting || []) {
    items.push({
      category: 'conflictDup',
      severity: 'sev-warn',
      tag: 'KONFLIK >0',
      title: `${x.npm} · ${x.nama}`,
      detail: `M${x.week} ${x.key}: Sheet ${x.rawValue}, CSV ${
        x.csvValue === null ? '-' : x.csvValue
      } (dipertahankan).`,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  for (const x of alerts.duplicateExisting || []) {
    items.push({
      category: 'conflictDup',
      severity: 'sev-info',
      tag: 'DUPLIKAT >0',
      title: `${x.npm} · ${x.nama}`,
      detail: `M${x.week} ${x.key}: Sheet ${x.rawValue} identik dengan CSV ${x.csvValue} (dipertahankan).`,
      isPindahJadwal: x.isPindahJadwal,
    });
  }

  return items;
}

function renderAlerts() {
  const wp = state.writePlan;
  els.sectionAlerts.classList.remove('hidden');

  const allItems = buildAlertItems(wp.alerts);
  const tabDefs = [
    { id: 'all', label: 'Semua' },
    { id: 'missingAll', label: '3/3 Kosong' },
    { id: 'missingPartial', label: '1–2 Kosong' },
    { id: 'absent', label: 'Absen (0)' },
    { id: 'conflictDup', label: '>0 Konflik/Dup' },
    { id: 'inactive', label: 'Tidak Aktif' },
    { id: 'statusNpm', label: 'Status/NPM' },
    { id: 'header', label: 'Header' },
  ];

  clearElement(els.alertTabs);
  for (const tab of tabDefs) {
    const count =
      tab.id === 'all'
        ? allItems.length
        : allItems.filter((item) => item.category === tab.id).length;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    btn.className = `tab-btn${state.activeAlertTab === tab.id ? ' active' : ''}`;
    btn.setAttribute('aria-selected', String(state.activeAlertTab === tab.id));
    btn.appendChild(document.createTextNode(tab.label));

    const countSpan = document.createElement('span');
    countSpan.className = 'tab-count';
    countSpan.textContent = String(count);
    btn.appendChild(countSpan);

    btn.addEventListener('click', () => {
      state.activeAlertTab = tab.id;
      renderAlerts();
    });
    els.alertTabs.appendChild(btn);
  }

  const filtered =
    state.activeAlertTab === 'all'
      ? allItems
      : allItems.filter((item) => item.category === state.activeAlertTab);

  clearElement(els.alertList);
  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent =
      allItems.length === 0
        ? 'Tidak ada alert. Seluruh data konsisten.'
        : 'Tidak ada item pada kategori ini.';
    els.alertList.appendChild(empty);
    return;
  }

  for (const item of filtered) {
    const card = document.createElement('div');
    card.className = `alert-item ${item.severity}`;

    const titleRow = document.createElement('div');
    titleRow.className = 'alert-title-row';

    const tagEl = document.createElement('span');
    tagEl.className = 'alert-tag';
    tagEl.textContent = item.tag;
    titleRow.appendChild(tagEl);

    const titleText = document.createElement('span');
    titleText.textContent = item.title;
    titleRow.appendChild(titleText);

    if (item.isPindahJadwal) {
      titleRow.appendChild(createBadge('[Pindah jadwal]', 'badge-pink'));
    }

    const detailEl = document.createElement('div');
    detailEl.className = 'alert-detail';
    detailEl.textContent = item.detail;

    card.appendChild(titleRow);
    card.appendChild(detailEl);
    els.alertList.appendChild(card);
  }
}

function getCellClass(code) {
  switch (code) {
    case 'FILLED_VALID':
      return 'cell-ok';
    case 'FILLED_ZERO_ALL_THREE':
    case 'FILLED_ZERO_PARTIAL':
      return 'cell-zero';
    case 'ABSENT_HAS_GRADE':
    case 'INACTIVE_HAS_GRADE':
    case 'CONFLICT_EXISTING':
    case 'HELD_STATUS_MISMATCH':
    case 'HELD_NPM_MISMATCH':
    case 'HELD_DUPLICATE_HEADER':
    case 'HELD_MISSING_HEADER':
      return 'cell-alert';
    default:
      return 'cell-skip';
  }
}

function formatCellDisplay(cell) {
  if (!cell) {
    return '-';
  }
  const raw = cell.raw === '' ? '∅' : String(cell.raw);
  const out = cell.output === '' || cell.output === null ? '∅' : String(cell.output);
  if (raw === out) {
    return out;
  }
  return `${raw}→${out}`;
}

function renderPreview() {
  const wp = state.writePlan;
  if (!wp || wp.weeks.length === 0 || state.activePreviewWeek === null) {
    els.sectionPreview.classList.add('hidden');
    return;
  }

  els.sectionPreview.classList.remove('hidden');
  clearElement(els.previewWeekTabs);

  for (const w of wp.weeks) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mini-tab${state.activePreviewWeek === w ? ' active' : ''}`;
    btn.textContent = `M${w}`;
    btn.addEventListener('click', () => {
      state.activePreviewWeek = w;
      updatePasteInstruction(w);
      renderPreview();
    });
    els.previewWeekTabs.appendChild(btn);
  }

  const w = state.activePreviewWeek;
  els.thLp.textContent = `LP${w}`;
  els.thAp.textContent = `AP${w}`;
  els.thLa.textContent = `LA${w}`;

  const rows = wp.rowsByWeek[String(w)] || [];
  clearElement(els.previewTbody);

  for (const row of rows) {
    const tr = document.createElement('tr');

    const tdStudent = document.createElement('td');
    const studentWrap = document.createElement('div');
    studentWrap.className = 'student-cell';

    const nameEl = document.createElement('span');
    nameEl.className = 'student-name';
    nameEl.textContent = row.nama || '-';
    nameEl.title = row.nama || '';

    const npmEl = document.createElement('span');
    npmEl.className = 'student-npm';
    npmEl.appendChild(document.createTextNode(row.npm));
    if (row.isPindahJadwal) {
      npmEl.appendChild(createBadge('Pindah', 'badge-pink'));
    }

    studentWrap.appendChild(nameEl);
    studentWrap.appendChild(npmEl);
    tdStudent.appendChild(studentWrap);
    tr.appendChild(tdStudent);

    for (const comp of ['LP', 'AP', 'LA']) {
      const key = `${comp}${w}`;
      const cell = row.cells[key];
      const td = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = `cell-pill ${getCellClass(cell?.code)}`;
      pill.textContent = formatCellDisplay(cell);
      pill.title = cell?.status || '';
      td.appendChild(pill);
      tr.appendChild(td);
    }

    els.previewTbody.appendChild(tr);
  }
}

function resetCsv(shouldSave = true) {
  state.csvData = null;
  state.csvFileName = '';
  state.csvRawText = '';
  els.csvFileInput.value = '';
  els.csvError.classList.add('hidden');
  renderCsvStatus();
  recompute(shouldSave);
}

function resetSheet(shouldSave = true) {
  state.sheetSnapshot = null;
  state.sheetHtml = '';
  state.sheetPlain = '';
  els.sheetPasteBox.textContent = '';
  els.sheetError.classList.add('hidden');
  renderSheetStatus();
  recompute(shouldSave);
}

async function resetAll() {
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
    const tabId = await getCurrentWindowActiveTabId();
    chrome.runtime.sendMessage({ type: MSG_AUTOFILL_STOP, tabId }).catch(() => {});
  }
  state.selectedWeeks = [];
  state.anchorCell = '';
  state.anchorKey = '';
  state.delayMs = DEFAULT_DELAY_MS;
  state.cdpState = 'idle';
  state.cdpQueue = [];
  state.cdpLastCompletedIndex = -1;
  state.cdpTotal = 0;
  state.cdpCurrentCell = null;
  state.cdpError = '';
  state.cdpLogs = [];
  els.cdpAnchorCell.value = '';
  els.cdpDelayMs.value = String(DEFAULT_DELAY_MS);

  resetCsv(false);
  resetSheet(false);
  clearSavedSession();
  showToast('Semua input dan sesi lokal telah dihapus.');
}

function bindEvents() {
  els.csvFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    handleCsvFile(file);
  });

  els.csvDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.csvDropzone.classList.add('dragover');
  });

  els.csvDropzone.addEventListener('dragleave', () => {
    els.csvDropzone.classList.remove('dragover');
  });

  els.csvDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.csvDropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    handleCsvFile(file);
  });

  els.sheetPasteBox.addEventListener('paste', handleSheetPaste);

  els.btnClearCsv.addEventListener('click', () => resetCsv(true));
  els.btnClearSheet.addEventListener('click', () => resetSheet(true));
  els.btnResetAll.addEventListener('click', resetAll);

  // Opsi B (CDP) events
  els.cdpAnchorCell.addEventListener('input', () => {
    state.anchorCell = els.cdpAnchorCell.value.trim().toUpperCase();
    state.cdpError = '';
    renderCdpSection();
    scheduleSaveSession();
  });

  els.cdpAnchorKey.addEventListener('change', () => {
    state.anchorKey = els.cdpAnchorKey.value;
    state.cdpError = '';
    renderCdpSection();
    scheduleSaveSession();
  });

  els.cdpDelayMs.addEventListener('change', () => {
    state.delayMs = clampDelayMs(els.cdpDelayMs.value);
    els.cdpDelayMs.value = String(state.delayMs);
    renderCdpSection();
    scheduleSaveSession();
  });

  els.btnReadActiveCell.addEventListener('click', handleReadActiveCell);
  els.btnCdpStart.addEventListener('click', handleCdpStart);
  els.btnCdpPause.addEventListener('click', handleCdpPause);
  els.btnCdpResume.addEventListener('click', handleCdpResume);
  els.btnCdpStop.addEventListener('click', handleCdpStop);

  // Report & Warning copy buttons
  els.btnCopyReport.addEventListener('click', async () => {
    if (!state.writePlan) {
      return;
    }
    const text = formatAlertReport(state.writePlan);
    const copied = await copyTextSafe(text);
    showToast(copied ? 'Laporan alert disalin ke clipboard.' : 'Gagal menyalin laporan.');
  });

  els.btnCopyWarning.addEventListener('click', async () => {
    if (!state.writePlan) {
      return;
    }
    const text = formatWarningMessage(state.writePlan);
    const copied = await copyTextSafe(text);
    showToast(copied ? 'Pesan peringatan disalin ke clipboard.' : 'Gagal menyalin pesan.');
  });

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(handleCdpProgressMessage);
  }
}

initVersion();
bindEvents();
restoreSession();
