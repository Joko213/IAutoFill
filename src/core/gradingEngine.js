export const STATUS_PRESENT = 'Praktikkan masuk sesuai dengan absensi praktikum';
export const STATUS_ABSENT = 'Praktikkan tidak masuk sesuai dengan absensi praktikum';

const COMPONENTS = ['LP', 'AP', 'LA'];

/**
 * Parse a raw sheet cell string into classification flags.
 *
 * @param {string | null | undefined} raw
 * @returns {{ raw: string, isEmpty: boolean, isNumeric: boolean, numericValue: number, isZero: boolean, isPositive: boolean }}
 */
function inspectRawCell(raw) {
  const str = String(raw ?? '').trim();
  if (str === '') {
    return {
      raw: '',
      isEmpty: true,
      isNumeric: false,
      numericValue: NaN,
      isZero: false,
      isPositive: false,
    };
  }

  const normalized = str.replace(',', '.');
  const num = Number(normalized);
  const isNumeric = Number.isFinite(num);

  return {
    raw: str,
    isEmpty: false,
    isNumeric,
    numericValue: num,
    isZero: isNumeric && num === 0,
    isPositive: isNumeric && num > 0,
  };
}

/**
 * Pure function: evaluate CSV scores against a spreadsheet snapshot according to
 * the PRD Section 4 decision matrix and SDD Section 3.4 algorithm.
 *
 * @param {ReturnType<import('./csvParser.js').parseCsv>} csvData
 * @param {ReturnType<import('./sheetClipboardParser.js').parseSheetMatrix>} sheetSnapshot
 */
export function evaluateGrades(csvData, sheetSnapshot) {
  const duplicateHeaders = Array.isArray(csvData.duplicateHeaders)
    ? csvData.duplicateHeaders.map((d) => ({ ...d }))
    : [];
  const duplicateKeySet = new Set(duplicateHeaders.map((d) => d.key));

  // Detect missing components (LP/AP/LA) for each week present in CSV
  const presentCsvKeys = new Set([
    ...(csvData.columns || []).map((c) => c.key),
    ...duplicateHeaders.map((d) => d.key),
  ]);
  const missingHeaders = Array.isArray(csvData.missingHeaders)
    ? csvData.missingHeaders.map((m) => ({ ...m }))
    : [];
  if (missingHeaders.length === 0) {
    for (const week of csvData.weeks || []) {
      for (const comp of COMPONENTS) {
        const key = `${comp}${week}`;
        if (!presentCsvKeys.has(key)) {
          missingHeaders.push({
            key,
            week,
            component: comp,
            message: `Kolom ${key} tidak ditemukan di file CSV — cek nama header atau centang export iLab`,
          });
        }
      }
    }
  }
  const missingHeaderKeySet = new Set(missingHeaders.map((m) => m.key));

  const sheetGradeKeys = new Set(Object.keys(sheetSnapshot.columnMap?.grades || {}));

  // Only evaluate weeks present in BOTH CSV and Sheet snapshot
  const activeWeeks = [];
  const unmatchedCsvWeeks = [];

  for (const week of csvData.weeks || []) {
    const weekKeys = COMPONENTS.map((comp) => `${comp}${week}`);
    const hasInSheet = weekKeys.some((key) => sheetGradeKeys.has(key));
    if (hasInSheet) {
      activeWeeks.push(week);
    } else {
      unmatchedCsvWeeks.push(week);
    }
  }

  const summary = {
    filledValid: 0,
    filledZeroAllThree: 0,
    filledZeroPartial: 0,
    keptZeroConsistent: 0,
    keptExistingPositive: 0,
    skippedInactive: 0,
    heldRows: 0,
  };

  const alerts = {
    headerDuplicates: [
      ...duplicateHeaders.map((d) => ({
        type: 'DUPLICATE_HEADER',
        key: d.key,
        week: d.week,
        component: d.component,
        headers: d.headers,
        message: `Kolom ganda di CSV untuk ${d.key}: ${d.headers.join(' & ')} (kolom ditahan).`,
      })),
      ...missingHeaders.map((m) => ({
        type: 'MISSING_HEADER',
        key: m.key,
        week: m.week,
        component: m.component,
        headers: [],
        message:
          m.message ||
          `Kolom ${m.key} tidak ditemukan di file CSV — cek nama header atau centang export iLab`,
      })),
    ],
    npmMismatch: [],
    statusMismatch: [],
    inactiveHasGrade: [],
    absentHasGrade: [],
    missingAllThree: [],
    missingPartial: [],
    conflictExisting: [],
    duplicateExisting: [],
    infoNotes: [],
  };

  if (Array.isArray(csvData.duplicateNpms) && csvData.duplicateNpms.length > 0) {
    for (const dupNpm of csvData.duplicateNpms) {
      alerts.infoNotes.push({
        type: 'CSV_DUPLICATE_NPM',
        npm: dupNpm,
        message: `NPM ${dupNpm} muncul lebih dari satu kali di CSV; sistem menggunakan baris pertama.`,
      });
    }
  }

  for (const week of unmatchedCsvWeeks) {
    alerts.infoNotes.push({
      type: 'WEEK_NOT_IN_SNAPSHOT',
      week,
      message: `Kolom LP${week}–LA${week} tidak ditemukan pada snapshot.`,
    });
  }

  const rowsByWeek = {};
  for (const week of activeWeeks) {
    rowsByWeek[String(week)] = [];
  }

  const recordsByNpm = csvData.recordsByNpm || {};
  const sheetRows = sheetSnapshot.rows || [];
  const sheetNpmSet = new Set(sheetRows.map((r) => r.npm));

  // Two-way NPM check: CSV NPMs missing from Sheet
  for (const [npm, rec] of Object.entries(recordsByNpm)) {
    if (!sheetNpmSet.has(npm)) {
      alerts.npmMismatch.push({
        direction: 'only_in_csv',
        npm,
        nama: rec.rawName || '-',
        isPindahJadwal: false,
        message: `NPM ${npm} (${rec.rawName || '-'}) ada di CSV, tetapi tidak ditemukan di snapshot spreadsheet.`,
      });
    }
  }

  // Evaluate each spreadsheet row in original snapshot order
  for (const row of sheetRows) {
    const isPindahJadwal = Boolean(row.isPinkBg || row.hasPindahJadwalText);
    const isInactiveConfirmed = Boolean(row.isRedBg && row.hasTidakAktifText);
    const isInactiveMismatch = Boolean(row.isRedBg) !== Boolean(row.hasTidakAktifText);
    const csvRecord = recordsByNpm[row.npm];

    // Lightweight info note for Pindah jadwal color/text mismatch (non-blocking)
    if (
      isPindahJadwal &&
      sheetSnapshot.hasHtmlColors &&
      Boolean(row.isPinkBg) !== Boolean(row.hasPindahJadwalText)
    ) {
      alerts.infoNotes.push({
        type: 'PINDAH_JADWAL_PARTIAL_MARKER',
        npm: row.npm,
        nama: row.nama,
        isPindahJadwal: true,
        message: `Info [Pindah jadwal]: ${row.npm} (${row.nama}) hanya memiliki ${
          row.isPinkBg ? 'warna merah muda tanpa teks keterangan' : 'teks keterangan tanpa warna merah muda'
        }. Nilai tetap diproses normal.`,
      });
    }

    // 1. NPM missing in CSV -> hold entire row
    if (!csvRecord) {
      summary.heldRows++;
      alerts.npmMismatch.push({
        direction: 'only_in_sheet',
        npm: row.npm,
        nama: row.nama || '-',
        isPindahJadwal,
        message: `NPM ${row.npm} (${row.nama || '-'}) ada di spreadsheet, tetapi tidak ditemukan di CSV.`,
      });

      for (const week of activeWeeks) {
        const cells = {};
        for (const comp of COMPONENTS) {
          const key = `${comp}${week}`;
          const raw = row.rawCells?.[key] ?? '';
          cells[key] = {
            raw,
            output: raw,
            status: 'ALERT NPM: NPM tidak ditemukan di CSV (ditahan)',
            code: 'HELD_NPM_MISMATCH',
          };
        }
        rowsByWeek[String(week)].push({
          npm: row.npm,
          nama: row.nama,
          isPindahJadwal,
          cells,
        });
      }
      continue;
    }

    // 2. Tidak Aktif status mismatch -> hold entire row
    if (isInactiveMismatch) {
      summary.heldRows++;
      const reason = row.isRedBg
        ? 'baris berwarna merah tanpa teks "Tidak Aktif" di keterangan'
        : 'teks "Tidak Aktif" di keterangan tanpa warna latar merah';
      alerts.statusMismatch.push({
        npm: row.npm,
        nama: row.nama || '-',
        isRedBg: Boolean(row.isRedBg),
        hasTidakAktifText: Boolean(row.hasTidakAktifText),
        keterangan: row.keterangan || '',
        isPindahJadwal,
        message: `Status tidak sinkron untuk ${row.npm} (${row.nama || '-'}): ${reason}. Baris ditahan.`,
      });

      for (const week of activeWeeks) {
        const cells = {};
        for (const comp of COMPONENTS) {
          const key = `${comp}${week}`;
          const raw = row.rawCells?.[key] ?? '';
          cells[key] = {
            raw,
            output: raw,
            status: 'ALERT STATUS: Warna merah dan keterangan Tidak Aktif tidak sinkron (ditahan)',
            code: 'HELD_STATUS_MISMATCH',
          };
        }
        rowsByWeek[String(week)].push({
          npm: row.npm,
          nama: row.nama,
          isPindahJadwal,
          cells,
        });
      }
      continue;
    }

    // 3. Evaluate week by week
    for (const week of activeWeeks) {
      const weekKeys = COMPONENTS.map((comp) => `${comp}${week}`);
      const cells = {};

      // Pre-count empty sheet cells whose CSV value is null (for non-inactive rows)
      const missingKeys = [];
      if (!isInactiveConfirmed) {
        for (const key of weekKeys) {
          if (duplicateKeySet.has(key) || missingHeaderKeySet.has(key)) {
            continue;
          }
          const cellInfo = inspectRawCell(row.rawCells?.[key]);
          const csvVal = Object.prototype.hasOwnProperty.call(csvRecord.scores, key)
            ? csvRecord.scores[key]
            : null;
          if (cellInfo.isEmpty && csvVal === null) {
            missingKeys.push(key);
          }
        }
      }
      const missingCount = missingKeys.length;

      for (let i = 0; i < COMPONENTS.length; i++) {
        const comp = COMPONENTS[i];
        const key = `${comp}${week}`;
        const cellInfo = inspectRawCell(row.rawCells?.[key]);
        const csvVal = Object.prototype.hasOwnProperty.call(csvRecord.scores, key)
          ? csvRecord.scores[key]
          : null;

        // Held due to duplicate CSV header
        if (duplicateKeySet.has(key)) {
          cells[key] = {
            raw: cellInfo.raw,
            output: cellInfo.raw,
            status: 'ALERT HEADER: Kolom CSV duplikat (ditahan)',
            code: 'HELD_DUPLICATE_HEADER',
          };
          continue;
        }

        // Held due to missing component header in CSV
        if (missingHeaderKeySet.has(key)) {
          cells[key] = {
            raw: cellInfo.raw,
            output: cellInfo.raw,
            status: `ALERT HEADER: Kolom ${key} tidak ditemukan di file CSV (ditahan)`,
            code: 'HELD_MISSING_HEADER',
          };
          continue;
        }

        // Confirmed Tidak Aktif (Red + "Tidak Aktif")
        if (isInactiveConfirmed) {
          if (csvVal !== null) {
            cells[key] = {
              raw: cellInfo.raw,
              output: cellInfo.raw,
              status: 'ALERT KRITIS: Mahasiswa tidak aktif memiliki nilai di iLab',
              code: 'INACTIVE_HAS_GRADE',
            };
            alerts.inactiveHasGrade.push({
              npm: row.npm,
              nama: row.nama || '-',
              week,
              component: comp,
              key,
              csvValue: csvVal,
              rawValue: cellInfo.raw,
              isPindahJadwal,
            });
          } else {
            summary.skippedInactive++;
            cells[key] = {
              raw: cellInfo.raw,
              output: cellInfo.raw,
              status: 'Dilewati (konsisten tidak aktif)',
              code: 'SKIPPED_INACTIVE',
            };
          }
          continue;
        }

        // Sheet cell is 0 (absent)
        if (cellInfo.isZero) {
          const keptZero = cellInfo.raw || '0';
          if (csvVal === null) {
            summary.keptZeroConsistent++;
            cells[key] = {
              raw: cellInfo.raw,
              output: keptZero,
              status: STATUS_ABSENT,
              code: 'KEPT_ZERO_CONSISTENT',
            };
          } else {
            cells[key] = {
              raw: cellInfo.raw,
              output: keptZero,
              status: 'ALERT ABSEN: Tidak masuk (0), tetapi mengerjakan di iLab',
              code: 'ABSENT_HAS_GRADE',
            };
            alerts.absentHasGrade.push({
              npm: row.npm,
              nama: row.nama || '-',
              week,
              component: comp,
              key,
              csvValue: csvVal,
              rawValue: cellInfo.raw,
              isPindahJadwal,
            });
          }
          continue;
        }

        // Sheet cell is > 0 (existing positive grade)
        if (cellInfo.isPositive) {
          summary.keptExistingPositive++;
          if (csvVal !== null && Math.abs(csvVal - cellInfo.numericValue) < 1e-9) {
            cells[key] = {
              raw: cellInfo.raw,
              output: cellInfo.raw,
              status: 'ALERT DUPLIKAT: Nilai sudah terisi identik',
              code: 'DUPLICATE_EXISTING',
            };
            alerts.duplicateExisting.push({
              npm: row.npm,
              nama: row.nama || '-',
              week,
              component: comp,
              key,
              existingValue: cellInfo.numericValue,
              rawValue: cellInfo.raw,
              csvValue: csvVal,
              isPindahJadwal,
            });
          } else {
            cells[key] = {
              raw: cellInfo.raw,
              output: cellInfo.raw,
              status: 'ALERT KONFLIK: Nilai sudah terisi dan berbeda dari CSV',
              code: 'CONFLICT_EXISTING',
            };
            alerts.conflictExisting.push({
              npm: row.npm,
              nama: row.nama || '-',
              week,
              component: comp,
              key,
              existingValue: cellInfo.numericValue,
              rawValue: cellInfo.raw,
              csvValue: csvVal,
              isPindahJadwal,
            });
          }
          continue;
        }

        // Sheet cell is empty
        if (cellInfo.isEmpty) {
          if (csvVal !== null) {
            summary.filledValid++;
            cells[key] = {
              raw: '',
              output: csvVal,
              status: STATUS_PRESENT,
              code: 'FILLED_VALID',
            };
          } else if (missingCount === 3) {
            summary.filledZeroAllThree++;
            cells[key] = {
              raw: '',
              output: 0,
              status: 'ALERT KHUSUS: 3/3 komponen kosong',
              code: 'FILLED_ZERO_ALL_THREE',
            };
          } else {
            summary.filledZeroPartial++;
            cells[key] = {
              raw: '',
              output: 0,
              status: 'PERINGATAN: 1–2 komponen kosong',
              code: 'FILLED_ZERO_PARTIAL',
            };
          }
          continue;
        }

        // Non-empty non-numeric cell in sheet -> protect as conflict
        cells[key] = {
          raw: cellInfo.raw,
          output: cellInfo.raw,
          status: 'ALERT KONFLIK: Sel berisi nilai non-numerik (dipertahankan)',
          code: 'CONFLICT_EXISTING',
        };
        alerts.conflictExisting.push({
          npm: row.npm,
          nama: row.nama || '-',
          week,
          component: comp,
          key,
          existingValue: cellInfo.raw,
          rawValue: cellInfo.raw,
          csvValue: csvVal,
          isPindahJadwal,
        });
      }

      // Emit grouped missing alerts (1 entry per student/week)
      if (!isInactiveConfirmed) {
        if (missingCount === 3) {
          alerts.missingAllThree.push({
            npm: row.npm,
            nama: row.nama || '-',
            week,
            missingKeys,
            missingCount: 3,
            isPindahJadwal,
          });
        } else if (missingCount === 1 || missingCount === 2) {
          alerts.missingPartial.push({
            npm: row.npm,
            nama: row.nama || '-',
            week,
            missingKeys,
            missingCount,
            isPindahJadwal,
          });
        }
      }

      rowsByWeek[String(week)].push({
        npm: row.npm,
        nama: row.nama,
        isPindahJadwal,
        cells,
      });
    }
  }

  return {
    weeks: activeWeeks,
    unmatchedCsvWeeks,
    duplicateHeaders,
    summary,
    rowsByWeek,
    alerts,
  };
}
