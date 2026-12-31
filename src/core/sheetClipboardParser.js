import { classifyRowColor } from './colorClassifier.js';

const NPM_REGEX = /^\d{5,15}$/;
const GRADE_HEADER_REGEX = /^(LP|AP|LA)\s*(\d+)$/i;
const INVALID_SNAPSHOT_MSG =
  'Data yang ditempel belum berupa blok sel tabel. Blok area baris mahasiswa di spreadsheet lalu tekan Ctrl+C.';

/**
 * Normalize a cell representation into { text, bgColor }.
 *
 * @param {string | { text?: string, bgColor?: string | null } | null | undefined} cell
 * @returns {{ text: string, bgColor: string | null }}
 */
function normalizeCell(cell) {
  if (cell == null) {
    return { text: '', bgColor: null };
  }
  if (typeof cell === 'string' || typeof cell === 'number') {
    return { text: String(cell).trim(), bgColor: null };
  }
  return {
    text: String(cell.text ?? '').trim(),
    bgColor: cell.bgColor ?? null,
  };
}

/**
 * Check if a column is a narrow empty divider (e.g. ~2px column Z between UJIAN and keterangan).
 *
 * @param {number} colIndex
 * @param {string} headerText
 * @param {number[]} colWidths
 * @returns {boolean}
 */
function isNarrowDividerColumn(colIndex, headerText, colWidths) {
  const width = colWidths[colIndex];
  if (typeof width === 'number' && width > 0 && width <= 10 && headerText === '') {
    return true;
  }
  return false;
}

/**
 * Build default fallback column mapping (0=NPM, 1=KELAS, 2=NAMA, 3..23=LP1..LA7,
 * 24=UJIAN [ignored], 25=divider [ignored], 26=keterangan).
 *
 * @param {number} maxCols
 * @returns {{ npm: number, kelas: number | null, nama: number | null, grades: Record<string, number>, keterangan: number | null }}
 */
function buildFallbackColumnMap(maxCols) {
  const grades = {};
  const components = ['LP', 'AP', 'LA'];

  for (let week = 1; week <= 7; week++) {
    for (let offset = 0; offset < 3; offset++) {
      const colIdx = 3 + (week - 1) * 3 + offset;
      if (colIdx < maxCols) {
        grades[`${components[offset]}${week}`] = colIdx;
      }
    }
  }

  return {
    npm: 0,
    kelas: maxCols > 1 ? 1 : null,
    nama: maxCols > 2 ? 2 : null,
    grades,
    keterangan: maxCols > 26 ? 26 : null,
  };
}

/**
 * Try to locate the header row and dynamically map columns.
 *
 * @param {Array<Array<{ text: string, bgColor: string | null }>>} matrix
 * @param {number[]} colWidths
 * @returns {{ headerRowIndex: number, columnMap: { npm: number, kelas: number | null, nama: number | null, grades: Record<string, number>, keterangan: number | null } } | null}
 */
function detectHeaderAndMap(matrix, colWidths) {
  for (let r = 0; r < matrix.length; r++) {
    const row = matrix[r];
    let npmCol = -1;
    let kelasCol = null;
    let namaCol = null;
    let keteranganCol = null;
    const grades = {};

    for (let c = 0; c < row.length; c++) {
      const text = row[c].text.trim();
      if (isNarrowDividerColumn(c, text, colWidths)) {
        continue;
      }
      if (!text) {
        continue;
      }
      if (/^ujian$/i.test(text)) {
        continue;
      }

      if (/^npm$/i.test(text)) {
        npmCol = c;
      } else if (/^(kelas|class)$/i.test(text)) {
        kelasCol = c;
      } else if (/^(nama|name)$/i.test(text)) {
        namaCol = c;
      } else if (/^(keterangan|ket\.?|catatan|status)$/i.test(text)) {
        keteranganCol = c;
      } else {
        const gradeMatch = text.match(GRADE_HEADER_REGEX);
        if (gradeMatch) {
          const comp = gradeMatch[1].toUpperCase();
          const week = Number(gradeMatch[2]);
          if (Number.isInteger(week) && week > 0) {
            grades[`${comp}${week}`] = c;
          }
        }
      }
    }

    if (npmCol !== -1 && Object.keys(grades).length > 0) {
      return {
        headerRowIndex: r,
        columnMap: {
          npm: npmCol,
          kelas: kelasCol,
          nama: namaCol,
          grades,
          keterangan: keteranganCol,
        },
      };
    }
  }

  return null;
}

/**
 * Detect row background color classification ('red' / 'pink') from key columns and row majority.
 *
 * @param {Array<{ text: string, bgColor: string | null }>} row
 * @param {{ npm: number, kelas: number | null, nama: number | null, keterangan: number | null }} columnMap
 * @returns {{ isRedBg: boolean, isPinkBg: boolean }}
 */
function detectRowColors(row, columnMap) {
  let isRedBg = false;
  let isPinkBg = false;

  const keyIndices = [columnMap.npm, columnMap.nama, columnMap.keterangan].filter(
    (idx) => typeof idx === 'number' && idx >= 0 && idx < row.length
  );

  for (const idx of keyIndices) {
    const cls = classifyRowColor(row[idx].bgColor);
    if (cls === 'red') {
      isRedBg = true;
    } else if (cls === 'pink') {
      isPinkBg = true;
    }
  }

  if (!isRedBg && !isPinkBg && row.length > 0) {
    let redCount = 0;
    let pinkCount = 0;
    for (const cell of row) {
      const cls = classifyRowColor(cell.bgColor);
      if (cls === 'red') {
        redCount++;
      } else if (cls === 'pink') {
        pinkCount++;
      }
    }
    const threshold = Math.ceil(row.length / 2);
    if (redCount >= threshold) {
      isRedBg = true;
    } else if (pinkCount >= threshold) {
      isPinkBg = true;
    }
  }

  return { isRedBg, isPinkBg };
}

/**
 * Pure function: parse a 2D matrix of spreadsheet cells into a SheetSnapshot.
 * Can be unit-tested in Node.js without DOMParser.
 *
 * @param {Array<Array<string | { text?: string, bgColor?: string | null }>>} rows2d
 * @param {number[]} [colWidths=[]]
 * @param {boolean} [hasHtmlColors=false]
 * @param {object} [options={}]
 * @returns {{
 *   usedFallbackMapping: boolean,
 *   hasHtmlColors: boolean,
 *   columnMap: { npm: number, kelas: number | null, nama: number | null, grades: Record<string, number>, keterangan: number | null },
 *   rows: Array<{
 *     rowIndex: number,
 *     npm: string,
 *     kelas: string,
 *     nama: string,
 *     rawCells: Record<string, string>,
 *     keterangan: string,
 *     isRedBg: boolean,
 *     isPinkBg: boolean,
 *     hasTidakAktifText: boolean,
 *     hasPindahJadwalText: boolean
 *   }>
 * }}
 */
export function parseSheetMatrix(rows2d, colWidths = [], hasHtmlColors = false, options = {}) {
  if (!Array.isArray(rows2d) || rows2d.length === 0) {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  const matrix = rows2d
    .filter((r) => Array.isArray(r) && r.length > 0)
    .map((r) => r.map(normalizeCell));

  if (matrix.length === 0) {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  const maxCols = matrix.reduce((max, r) => Math.max(max, r.length), 0);
  if (maxCols < 2) {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  const detected = detectHeaderAndMap(matrix, Array.isArray(colWidths) ? colWidths : []);
  const usedFallbackMapping = !detected;
  const headerRowIndex = detected ? detected.headerRowIndex : -1;
  const columnMap = detected ? detected.columnMap : buildFallbackColumnMap(maxCols);

  const rows = [];
  const startRow = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;

  for (let r = startRow; r < matrix.length; r++) {
    const row = matrix[r];
    const npmCell = row[columnMap.npm];
    const npm = npmCell ? npmCell.text.trim() : '';

    if (!NPM_REGEX.test(npm)) {
      continue;
    }

    const kelas =
      columnMap.kelas !== null && row[columnMap.kelas] ? row[columnMap.kelas].text.trim() : '';
    const nama =
      columnMap.nama !== null && row[columnMap.nama] ? row[columnMap.nama].text.trim() : '';
    const keterangan =
      columnMap.keterangan !== null && row[columnMap.keterangan]
        ? row[columnMap.keterangan].text.trim()
        : '';

    const rawCells = {};
    for (const [key, colIdx] of Object.entries(columnMap.grades)) {
      rawCells[key] = row[colIdx] ? row[colIdx].text.trim() : '';
    }

    const { isRedBg, isPinkBg } = hasHtmlColors
      ? detectRowColors(row, columnMap)
      : { isRedBg: false, isPinkBg: false };

    const hasTidakAktifText = /tidak\s*aktif/i.test(keterangan);
    const hasPindahJadwalText = /pindah\s*jadwal/i.test(keterangan);

    rows.push({
      rowIndex: rows.length,
      npm,
      kelas,
      nama,
      rawCells,
      keterangan,
      isRedBg,
      isPinkBg,
      hasTidakAktifText,
      hasPindahJadwalText,
    });
  }

  if (rows.length === 0) {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  return {
    usedFallbackMapping,
    hasHtmlColors: Boolean(hasHtmlColors),
    columnCount: maxCols,
    columnMap,
    rows,
  };
}

/**
 * Extract background color string from a DOM table cell element.
 *
 * @param {Element} cellEl
 * @returns {string | null}
 */
function extractCellBgColor(cellEl) {
  if (cellEl.style && cellEl.style.backgroundColor) {
    return cellEl.style.backgroundColor;
  }

  const inlineStyle = cellEl.getAttribute('style') || '';
  const bgMatch = inlineStyle.match(/background-color\s*:\s*([^;]+)/i);
  if (bgMatch) {
    return bgMatch[1].trim();
  }

  const bgcolorAttr = cellEl.getAttribute('bgcolor');
  if (bgcolorAttr) {
    return bgcolorAttr.trim();
  }

  return null;
}

/**
 * Parse clipboard text/html from Google Sheets (.XLSX or native) using DOMParser.
 * Expands colspan and reads <colgroup><col width="..."> for divider detection.
 *
 * @param {string} htmlString
 * @param {{ DOMParser?: typeof DOMParser }} [options={}]
 */
export function parseSheetHtml(htmlString, options = {}) {
  if (typeof htmlString !== 'string' || htmlString.trim() === '') {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  const ParserCtor = options.DOMParser || globalThis.DOMParser;
  if (typeof ParserCtor !== 'function') {
    throw new Error('DOMParser tidak tersedia di lingkungan ini.');
  }

  const parser = new ParserCtor();
  const doc = parser.parseFromString(htmlString, 'text/html');
  const table = doc.querySelector('table');

  if (!table) {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  // Extract column widths from <colgroup><col>
  const colWidths = [];
  const colElements = table.querySelectorAll('colgroup col');
  colElements.forEach((colEl) => {
    const span = Math.max(1, parseInt(colEl.getAttribute('span') || '1', 10) || 1);
    let width = 0;
    const widthAttr = colEl.getAttribute('width');
    if (widthAttr) {
      width = parseFloat(widthAttr) || 0;
    } else if (colEl.style && colEl.style.width) {
      width = parseFloat(colEl.style.width) || 0;
    }
    for (let s = 0; s < span; s++) {
      colWidths.push(width);
    }
  });

  // Expand table rows with colspan handling
  const rows2d = [];
  const trElements = table.querySelectorAll('tr');
  trElements.forEach((tr) => {
    const rowCells = [];
    const cellElements = tr.querySelectorAll('td, th');
    cellElements.forEach((cellEl) => {
      const text = (cellEl.textContent || '').replace(/\u00a0/g, ' ').trim();
      const bgColor = extractCellBgColor(cellEl);
      const colspan = Math.max(1, parseInt(cellEl.getAttribute('colspan') || '1', 10) || 1);
      for (let i = 0; i < colspan; i++) {
        rowCells.push({
          text: i === 0 ? text : '',
          bgColor,
        });
      }
    });
    if (rowCells.length > 0) {
      rows2d.push(rowCells);
    }
  });

  return parseSheetMatrix(rows2d, colWidths, true, options);
}

/**
 * Fallback parser for tab-separated plain text when text/html is unavailable.
 *
 * @param {string} plainText
 * @param {object} [options={}]
 */
export function parseSheetPlainText(plainText, options = {}) {
  if (typeof plainText !== 'string' || plainText.trim() === '') {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  // Reject single-cell / address-only strings like "A10:AA13"
  if (!plainText.includes('\t')) {
    throw new Error(INVALID_SNAPSHOT_MSG);
  }

  const lines = plainText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');

  const rows2d = lines.map((line) =>
    line.split('\t').map((cell) => ({
      text: cell.trim(),
      bgColor: null,
    }))
  );

  return parseSheetMatrix(rows2d, [], false, options);
}
