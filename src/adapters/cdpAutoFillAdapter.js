export const CDP_PROTOCOL_VERSION = '1.3';

// Confirmed DOM selectors (Google Sheets .XLSX / native — role-independent)
export const NAME_BOX_SELECTOR = 'input#t-name-box';
export const FORMULA_BAR_SELECTOR = '#t-formula-bar-input .cell-input';

export const DEFAULT_DELAY_MS = 300;
export const MIN_DELAY_MS = 150;
export const MAX_DELAY_MS = 1000;
export const VERIFY_RETRY_MAX = 3;
export const VERIFY_WAIT_MS = 100;
export const FORMULA_CLICK_WAIT_MS = 50;

export const MSG_READ_ACTIVE_CELL = 'IAF_READ_ACTIVE_CELL';
export const MSG_AUTOFILL_START = 'IAF_AUTOFILL_START';
export const MSG_AUTOFILL_PAUSE = 'IAF_AUTOFILL_PAUSE';
export const MSG_AUTOFILL_RESUME = 'IAF_AUTOFILL_RESUME';
export const MSG_AUTOFILL_STOP = 'IAF_AUTOFILL_STOP';
export const MSG_AUTOFILL_PROGRESS = 'IAF_AUTOFILL_PROGRESS';

/**
 * Clamp user delay setting into [150, 1000] ms with default 300 ms.
 *
 * @param {number | string | null | undefined} value
 * @returns {number}
 */
export function clampDelayMs(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_DELAY_MS;
  }
  return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, Math.round(num)));
}

/**
 * Check if a known tab URL string is a non-web restricted browser page.
 * Returns false when `url` is undefined (e.g. without `"tabs"` permission),
 * letting `chrome.debugger.attach` + post-attach `location.href` decide.
 *
 * @param {string | undefined} url
 * @returns {boolean}
 */
export function isRestrictedTabUrl(url) {
  if (typeof url !== 'string') {
    return false;
  }
  const trimmed = url.trim();
  if (trimmed === '') {
    return false;
  }
  return /^(chrome|edge|brave|opera|about|devtools|chrome-extension|view-source):/i.test(
    trimmed
  );
}

/**
 * Check whether a live `location.href` string is a Google Sheets URL.
 *
 * @param {string | null | undefined} href
 * @returns {boolean}
 */
export function isGoogleSheetsUrl(href) {
  if (typeof href !== 'string') {
    return false;
  }
  return /^https:\/\/docs\.google\.com\/spreadsheets(\/|$)/i.test(href.trim());
}

/**
 * Build JS expression to read `location.href` from the attached tab.
 *
 * @returns {string}
 */
export function buildReadLocationHrefExpression() {
  return 'String(window.location && window.location.href ? window.location.href : "")';
}

/**
 * Format a diagnostic message when a required Google Sheets selector or evaluation fails.
 *
 * @param {{ nameBoxFound?: boolean, formulaBarFound?: boolean, exceptionText?: string, context?: string }} info
 * @returns {string}
 */
export function formatSelectorDiagnostic(info = {}) {
  const parts = [];
  if (info.context) {
    parts.push(`tahap=${info.context}`);
  }
  if (typeof info.nameBoxFound === 'boolean') {
    parts.push(`nameBoxFound=${info.nameBoxFound}`);
  }
  if (typeof info.formulaBarFound === 'boolean') {
    parts.push(`formulaBarFound=${info.formulaBarFound}`);
  }
  if (info.exceptionText) {
    parts.push(`detail="${info.exceptionText}"`);
  }
  const diag = parts.length > 0 ? ` [${parts.join(', ')}]` : '';
  return `Elemen Google Sheets tidak siap/tidak ditemukan${diag}. Pastikan tab spreadsheet termuat penuh, atau gunakan Opsi A (Copy TSV).`;
}

/**
 * Translate raw chrome.debugger.attach errors into clear user-facing Indonesian messages.
 *
 * @param {string | Error | null | undefined} err
 * @returns {string}
 */
export function classifyAttachError(err) {
  const msg = String(err && err.message ? err.message : err || '');
  if (/already attached|another debugger/i.test(msg)) {
    return 'Tutup DevTools (F12) pada tab spreadsheet terlebih dahulu sebelum menjalankan Auto-Fill.';
  }
  if (/cannot access|cannot attach|chrome:\/\/|edge:\/\/|extensions gallery|restricted/i.test(msg)) {
    return 'Tab aktif bukan halaman web spreadsheet yang valid. Fokuskan ke tab Google Sheets / .XLSX terlebih dahulu.';
  }
  return `Gagal menghubungkan debugger ke tab aktif (${msg || 'kesalahan tidak diketahui'}). Gunakan Opsi A (Copy TSV) sebagai alternatif.`;
}

/**
 * Build JS expression to inspect page visibility and required Google Sheets selectors.
 * Uses explicit !== null checks (never falsy string checks).
 *
 * @returns {string}
 */
export function buildCheckEnvironmentExpression() {
  return `(() => {
    const nameBox = document.querySelector(${JSON.stringify(NAME_BOX_SELECTOR)});
    const formulaBars = Array.from(document.querySelectorAll(${JSON.stringify(FORMULA_BAR_SELECTOR)}));
    const visibleFormulaBar = formulaBars.find((el) => el !== null && el.offsetParent !== null) || null;
    return {
      visibilityState: document.visibilityState || 'visible',
      nameBoxFound: nameBox !== null,
      formulaBarFound: visibleFormulaBar !== null,
    };
  })()`;
}

/**
 * Build JS expression to read the current cell address from input#t-name-box.
 *
 * @returns {string}
 */
export function buildReadNameBoxExpression() {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(NAME_BOX_SELECTOR)});
    if (el === null) {
      return { ok: false, nameBoxFound: false };
    }
    const val = typeof el.value === 'string' ? el.value.trim() : '';
    return { ok: true, nameBoxFound: true, value: val };
  })()`;
}

/**
 * Build JS expression to focus and clear input#t-name-box before trusted CDP Input.insertText.
 *
 * @returns {string}
 */
export function buildFocusClearNameBoxExpression() {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(NAME_BOX_SELECTOR)});
    if (el === null) {
      return { ok: false, nameBoxFound: false };
    }
    el.focus();
    el.select();
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return { ok: true, nameBoxFound: true };
  })()`;
}

/**
 * Build JS expression to read the visible Formula Bar text content and bounding rect.
 * Uses explicit !== null and typeof checks so "" and "0" are always valid.
 *
 * @returns {string}
 */
export function buildReadFormulaBarExpression() {
  return `(() => {
    const candidates = Array.from(document.querySelectorAll(${JSON.stringify(FORMULA_BAR_SELECTOR)}));
    const visible = candidates.find((el) => el !== null && el.offsetParent !== null) || null;
    if (visible === null) {
      return { ok: false, formulaBarFound: false };
    }
    const text = typeof visible.textContent === 'string' ? visible.textContent : '';
    const r = visible.getBoundingClientRect();
    return {
      ok: true,
      formulaBarFound: true,
      rawText: text,
      rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    };
  })()`;
}
