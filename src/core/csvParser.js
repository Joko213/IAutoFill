const HEADER_PATTERNS = [
  { regex: /\bpre[\s_-]*test[\s_-]*m(\d+)/i, component: 'LP' },
  { regex: /\bactivity[\s_-]*m(\d+)/i, component: 'AP' },
  { regex: /\bpos\s*t?[\s_-]*t?est[\s_-]*m(\d+)/i, component: 'LA' },
];

/**
 * Parse RFC 4180 CSV text into a 2D array of string cells.
 * Strips UTF-8 BOM, supports \r\n and \n, handles quoted commas & escaped "".
 *
 * @param {string} rawText
 * @returns {string[][]}
 */
export function parseCsvRows(rawText) {
  if (typeof rawText !== 'string') {
    return [];
  }

  const text = rawText.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Remove completely blank rows
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/**
 * Map an iLab CSV header name to { week, component, key } or null if ignored.
 *
 * @param {string} header
 * @returns {{ week: number, component: 'LP' | 'AP' | 'LA', key: string } | null}
 */
export function mapCsvHeader(header) {
  const clean = String(header ?? '').trim();
  if (!clean) {
    return null;
  }

  // Explicitly ignore UJIAN columns
  if (/\bujian\b/i.test(clean)) {
    return null;
  }

  for (const { regex, component } of HEADER_PATTERNS) {
    const match = clean.match(regex);
    if (match) {
      const week = Number(match[1]);
      if (Number.isInteger(week) && week > 0) {
        return {
          week,
          component,
          key: `${component}${week}`,
        };
      }
    }
  }

  return null;
}

/**
 * Normalize a raw CSV score string into a number or null.
 * "" or "-" => null
 * "75.00" => 75 (integer if whole, otherwise rounded to 2 decimal places)
 *
 * @param {string | number | null | undefined} rawVal
 * @returns {number | null}
 */
export function normalizeCsvScore(rawVal) {
  const trimmed = String(rawVal ?? '').trim();
  if (!trimmed || trimmed === '-') {
    return null;
  }

  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return null;
  }

  if (Number.isInteger(num)) {
    return num;
  }

  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? rounded : rounded;
}

/**
 * Parse iLab CSV export text into structured ParsedCsvData.
 *
 * @param {string} rawText
 * @returns {{
 *   weeks: number[],
 *   columns: Array<{ index: number, header: string, week: number, component: 'LP' | 'AP' | 'LA', key: string }>,
 *   duplicateHeaders: Array<{ key: string, week: number, component: string, headers: string[], indices: number[] }>,
 *   recordsByNpm: Record<string, { npm: string, rawName: string, scores: Record<string, number | null> }>,
 *   duplicateNpms: string[],
 *   totalRows: number
 * }}
 */
export function parseCsv(rawText) {
  if (typeof rawText !== 'string' || rawText.replace(/^\uFEFF/, '').trim() === '') {
    throw new Error('File CSV kosong. Silakan pilih file ekspor nilai (.csv) dari iLab.');
  }

  const rows = parseCsvRows(rawText);
  if (rows.length === 0) {
    throw new Error('File CSV kosong. Silakan pilih file ekspor nilai (.csv) dari iLab.');
  }

  const headerRow = rows[0];
  if (headerRow.length < 2) {
    throw new Error(
      "Format CSV tidak menggunakan delimiter koma (,). Pastikan mengunduh opsi 'Plain text file' (comma-separated) dari iLab."
    );
  }

  // Locate Username / NPM column
  let usernameIndex = headerRow.findIndex((h) => /^username$/i.test(h.trim()));
  if (usernameIndex === -1) {
    usernameIndex = headerRow.findIndex((h) => /^npm$/i.test(h.trim()));
  }
  if (usernameIndex === -1) {
    throw new Error(
      "Kolom 'Username' (NPM) tidak ditemukan pada baris header CSV. Pastikan file berasal dari ekspor nilai iLab."
    );
  }

  // Optional name columns for display context
  const firstNameIndex = headerRow.findIndex((h) => /^first\s*name$/i.test(h.trim()));
  const surnameIndex = headerRow.findIndex((h) => /^(surname|last\s*name)$/i.test(h.trim()));
  const fullNameIndex = headerRow.findIndex((h) => /^(full\s*name|nama)$/i.test(h.trim()));

  // Map grade columns and detect duplicates
  const mappedByKey = new Map();
  const allMapped = [];

  headerRow.forEach((header, index) => {
    const mapped = mapCsvHeader(header);
    if (!mapped) {
      return;
    }
    const entry = {
      index,
      header: header.trim(),
      week: mapped.week,
      component: mapped.component,
      key: mapped.key,
    };
    allMapped.push(entry);

    if (!mappedByKey.has(mapped.key)) {
      mappedByKey.set(mapped.key, []);
    }
    mappedByKey.get(mapped.key).push(entry);
  });

  const duplicateHeaders = [];
  const duplicateKeySet = new Set();

  for (const [key, entries] of mappedByKey.entries()) {
    if (entries.length > 1) {
      duplicateKeySet.add(key);
      duplicateHeaders.push({
        key,
        week: entries[0].week,
        component: entries[0].component,
        headers: entries.map((e) => e.header),
        indices: entries.map((e) => e.index),
      });
    }
  }

  // Keep only non-duplicate columns for active scoring
  const columns = allMapped.filter((col) => !duplicateKeySet.has(col.key));

  // Weeks detected across all mapped columns (sorted ascending)
  const weeks = Array.from(new Set(allMapped.map((col) => col.week))).sort((a, b) => a - b);

  // Detect missing components (LP/AP/LA) per detected week
  const missingHeaders = [];
  for (const week of weeks) {
    for (const component of ['LP', 'AP', 'LA']) {
      const key = `${component}${week}`;
      if (!mappedByKey.has(key)) {
        missingHeaders.push({
          key,
          week,
          component,
          message: `Kolom ${key} tidak ditemukan di file CSV — cek nama header atau centang export iLab`,
        });
      }
    }
  }

  const recordsByNpm = {};
  const duplicateNpmsSet = new Set();
  let totalRows = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const npm = String(row[usernameIndex] ?? '').trim();
    if (!npm) {
      continue;
    }

    totalRows++;

    if (Object.prototype.hasOwnProperty.call(recordsByNpm, npm)) {
      duplicateNpmsSet.add(npm);
      continue;
    }

    let rawName = '';
    if (firstNameIndex !== -1 || surnameIndex !== -1) {
      const first = firstNameIndex !== -1 ? String(row[firstNameIndex] ?? '').trim() : '';
      const last = surnameIndex !== -1 ? String(row[surnameIndex] ?? '').trim() : '';
      rawName = [first, last].filter(Boolean).join(' ');
    } else if (fullNameIndex !== -1) {
      rawName = String(row[fullNameIndex] ?? '').trim();
    }

    const scores = {};
    for (const col of columns) {
      scores[col.key] = normalizeCsvScore(row[col.index]);
    }

    recordsByNpm[npm] = {
      npm,
      rawName,
      scores,
    };
  }

  return {
    weeks,
    columns,
    duplicateHeaders,
    missingHeaders,
    recordsByNpm,
    duplicateNpms: Array.from(duplicateNpmsSet),
    totalRows,
  };
}
