const A1_REGEX = /^([A-Z]+)([1-9]\d*)$/i;
const COMPONENTS = ['LP', 'AP', 'LA'];

export const WRITABLE_CELL_CODES = new Set([
  'FILLED_VALID',
  'FILLED_ZERO_ALL_THREE',
  'FILLED_ZERO_PARTIAL',
]);

/**
 * Convert an Excel/Sheets column letter (e.g. "A" -> 0, "Z" -> 25, "AA" -> 26)
 * into a 0-based column index.
 *
 * @param {string} colStr
 * @returns {number}
 */
export function colLetterToIndex(colStr) {
  if (typeof colStr !== 'string' || !/^[A-Z]+$/i.test(colStr.trim())) {
    throw new Error(`Huruf kolom tidak valid: "${colStr}"`);
  }
  const upper = colStr.trim().toUpperCase();
  let result = 0;
  for (let i = 0; i < upper.length; i++) {
    result = result * 26 + (upper.charCodeAt(i) - 64);
  }
  return result - 1;
}

/**
 * Convert a 0-based column index (e.g. 0 -> "A", 25 -> "Z", 26 -> "AA")
 * into an Excel/Sheets column letter.
 *
 * @param {number} index
 * @returns {string}
 */
export function colIndexToLetter(index) {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error(`Indeks kolom tidak valid: ${index}`);
  }
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Parse an A1-notation cell address (e.g. "J10", "aa12") into structured coordinates.
 * Returns null if invalid.
 *
 * @param {string | null | undefined} a1
 * @returns {{ col: string, colIndex: number, row: number, a1: string } | null}
 */
export function parseA1(a1) {
  if (typeof a1 !== 'string') {
    return null;
  }
  const trimmed = a1.trim();
  const match = trimmed.match(A1_REGEX);
  if (!match) {
    return null;
  }
  const col = match[1].toUpperCase();
  const row = Number(match[2]);
  if (!Number.isInteger(row) || row < 1) {
    return null;
  }
  return {
    col,
    colIndex: colLetterToIndex(col),
    row,
    a1: `${col}${row}`,
  };
}

/**
 * Normalize Formula Bar text by removing zero-width characters and trimming whitespace.
 * Strict emptiness check should be `normalizeFormulaBarText(val) === ''` so `"0"` is treated as non-empty.
 *
 * @param {string | null | undefined} rawText
 * @returns {string}
 */
export function normalizeFormulaBarText(rawText) {
  if (rawText === null || rawText === undefined) {
    return '';
  }
  return String(rawText)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

/**
 * Build a Smart-Skip Auto-Fill queue from a WritePlan and SheetSnapshot.
 * Only includes cells with code FILLED_VALID, FILLED_ZERO_ALL_THREE, or FILLED_ZERO_PARTIAL.
 *
 * @param {ReturnType<import('./gradingEngine.js').evaluateGrades>} writePlan
 * @param {ReturnType<import('./sheetClipboardParser.js').parseSheetMatrix>} sheetSnapshot
 * @param {number[]} selectedWeeks
 * @param {string} anchorCell
 * @param {string} anchorKey
 * @returns {Array<{
 *   targetCell: string,
 *   value: string,
 *   week: number,
 *   component: string,
 *   key: string,
 *   rowIndex: number,
 *   npm: string,
 *   nama: string,
 *   code: string
 * }>}
 */
export function buildAutoFillQueue(writePlan, sheetSnapshot, selectedWeeks, anchorCell, anchorKey) {
  const anchor = parseA1(anchorCell);
  if (!anchor) {
    throw new Error(`Format sel jangkar tidak valid: "${anchorCell}". Gunakan format A1 seperti J10.`);
  }

  const gradesMap = sheetSnapshot?.columnMap?.grades;
  if (!gradesMap || typeof gradesMap[anchorKey] !== 'number') {
    throw new Error(`Komponen jangkar "${anchorKey}" tidak ditemukan pada pemetaan kolom snapshot.`);
  }

  const anchorSheetCol = gradesMap[anchorKey];
  const weeks = Array.from(new Set((selectedWeeks || []).map(Number)))
    .filter((w) => Number.isInteger(w) && Array.isArray(writePlan?.rowsByWeek?.[String(w)]))
    .sort((a, b) => a - b);

  const queue = [];

  for (const week of weeks) {
    const rows = writePlan.rowsByWeek[String(week)] || [];
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const row = rows[rowIndex];
      for (const comp of COMPONENTS) {
        const key = `${comp}${week}`;
        const cell = row.cells?.[key];

        // Smart Skip: only write newly filled cells (valid or 0-filled)
        if (!cell || !WRITABLE_CELL_CODES.has(cell.code)) {
          continue;
        }

        const sheetCol = gradesMap[key];
        if (typeof sheetCol !== 'number') {
          continue;
        }

        const colOffset = sheetCol - anchorSheetCol;
        const targetColIdx = anchor.colIndex + colOffset;
        if (targetColIdx < 0) {
          throw new Error(
            `Kolom target untuk ${key} berada sebelum kolom A (offset ${colOffset} dari ${anchor.col}). Periksa kembali Anchor Cell dan Anchor Key.`
          );
        }

        const targetCell = `${colIndexToLetter(targetColIdx)}${anchor.row + rowIndex}`;
        queue.push({
          targetCell,
          value: String(cell.output),
          week,
          component: comp,
          key,
          rowIndex,
          npm: row.npm,
          nama: row.nama,
          code: cell.code,
        });
      }
    }
  }

  return queue;
}
