import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { classifyRowColor, parseCssColor, rgbToHsl } from '../src/core/colorClassifier.js';
import { parseCsv, mapCsvHeader } from '../src/core/csvParser.js';
import { parseSheetMatrix, parseSheetPlainText } from '../src/core/sheetClipboardParser.js';
import {
  evaluateGrades,
  STATUS_PRESENT,
  STATUS_ABSENT,
} from '../src/core/gradingEngine.js';
import { formatAlertReport, formatWarningMessage } from '../src/core/reportFormatter.js';
import {
  colLetterToIndex,
  colIndexToLetter,
  parseA1,
  normalizeFormulaBarText,
  buildAutoFillQueue,
} from '../src/core/cellCoords.js';
import { formatWeekToTsv } from '../src/adapters/tsvClipboardAdapter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const csvFixturePath = path.join(__dirname, 'fixtures', 'dummy_ilab.csv');
const sheetFixturePath = path.join(__dirname, 'fixtures', 'dummy_sheet_matrix.json');

const dummyCsvText = fs.readFileSync(csvFixturePath, 'utf8');
const dummySheetJson = JSON.parse(fs.readFileSync(sheetFixturePath, 'utf8'));

test('colorClassifier: classifies red, pink, and neutral colors accurately', () => {
  assert.equal(classifyRowColor('#ff0000'), 'red');
  assert.equal(classifyRowColor('#f00'), 'red');
  assert.equal(classifyRowColor('rgb(255, 0, 0)'), 'red');
  assert.equal(classifyRowColor('rgba(220, 20, 20, 1)'), 'red');

  assert.equal(classifyRowColor('#f4cccc'), 'pink');
  assert.equal(classifyRowColor('rgb(244, 204, 204)'), 'pink');
  assert.equal(classifyRowColor('rgba(248, 210, 210, 1)'), 'pink');

  assert.equal(classifyRowColor('#ffffff'), 'none');
  assert.equal(classifyRowColor('transparent'), 'none');
  assert.equal(classifyRowColor('rgba(255, 0, 0, 0)'), 'none');
  assert.equal(classifyRowColor('#00ff00'), 'none');
  assert.equal(classifyRowColor(null), 'none');

  assert.deepEqual(parseCssColor('#f4cccc'), { r: 244, g: 204, b: 204, a: 1 });
  const hsl = rgbToHsl(255, 0, 0);
  assert.equal(hsl.h, 0);
  assert.equal(hsl.s, 1);
  assert.equal(hsl.l, 0.5);
});

test('csvParser: parses BOM, RFC 4180 quotes, normalizes decimals, ignores UJIAN', () => {
  const parsed = parseCsv('\uFEFF' + dummyCsvText);
  assert.deepEqual(parsed.weeks, [3]);
  assert.equal(parsed.columns.length, 3);
  assert.deepEqual(
    parsed.columns.map((c) => c.key),
    ['LP3', 'AP3', 'LA3']
  );
  assert.equal(parsed.duplicateHeaders.length, 0);
  assert.equal(parsed.duplicateNpms.length, 0);

  const mhsA = parsed.recordsByNpm['10000001'];
  assert.equal(mhsA.npm, '10000001');
  assert.equal(mhsA.scores.LP3, 90);
  assert.equal(mhsA.scores.AP3, 75.5);
  assert.equal(mhsA.scores.LA3, 80);

  const mhsB = parsed.recordsByNpm['10000002'];
  assert.equal(mhsB.scores.LP3, null);
  assert.equal(mhsB.scores.AP3, null);
  assert.equal(mhsB.scores.LA3, null);
});

test('csvParser: rejects non-comma delimiter and detects duplicate headers & NPMs', () => {
  assert.throws(
    () => parseCsv('Username;Quiz: Pre-test M3 (Real)\n10000001;90\n'),
    /delimiter koma/i
  );

  const dupCsv = [
    'Username,"Quiz: Pre-test M4 (Real)","Quiz: Pre-test M4 Copy (Real)","Quiz: Activity M4 (Real)","Quiz: Post-test M4 (Real)"',
    '10000001,80,85,90,95',
    '10000001,70,75,60,65',
  ].join('\n');

  const parsed = parseCsv(dupCsv);
  assert.equal(parsed.duplicateHeaders.length, 1);
  assert.equal(parsed.duplicateHeaders[0].key, 'LP4');
  assert.deepEqual(parsed.duplicateNpms, ['10000001']);
  assert.deepEqual(
    parsed.columns.map((c) => c.key),
    ['AP4', 'LA4']
  );
});

test('sheetClipboardParser: dynamic header with 2px divider, UJIAN ignored, title/footer filtered', () => {
  const snapshot = parseSheetMatrix(dummySheetJson.rows2d, dummySheetJson.colWidths, true);
  assert.equal(snapshot.usedFallbackMapping, false);
  assert.equal(snapshot.hasHtmlColors, true);
  assert.equal(snapshot.columnMap.npm, 0);
  assert.equal(snapshot.columnMap.keterangan, 8);
  assert.equal(snapshot.columnMap.grades.LP3, 3);
  assert.equal(snapshot.columnMap.grades.AP3, 4);
  assert.equal(snapshot.columnMap.grades.LA3, 5);
  assert.equal(Object.prototype.hasOwnProperty.call(snapshot.columnMap.grades, 'UJIAN'), false);

  // 12 valid NPM rows (10000001..10000011 + 10000013); title, header, and footer skipped
  assert.equal(snapshot.rows.length, 12);
  assert.equal(snapshot.rows[0].npm, '10000001');
  assert.equal(snapshot.rows[11].npm, '10000013');

  const rowG = snapshot.rows.find((r) => r.npm === '10000007');
  assert.equal(rowG.isRedBg, true);
  assert.equal(rowG.hasTidakAktifText, true);

  const rowK = snapshot.rows.find((r) => r.npm === '10000011');
  assert.equal(rowK.isPinkBg, true);
  assert.equal(rowK.hasPindahJadwalText, true);
});

test('sheetClipboardParser: fallback mapping without header and plain-text / invalid input handling', () => {
  // Build a 27-column row without any header row (0=NPM, 1=KELAS, 2=NAMA, 3..23=LP1..LA7, 24=UJIAN, 25=divider, 26=keterangan)
  const dataRow = Array.from({ length: 27 }, () => ({ text: '', bgColor: null }));
  dataRow[0].text = '10000001';
  dataRow[1].text = '2XX01';
  dataRow[2].text = 'Mahasiswa A';
  dataRow[9].text = '85'; // LP3
  dataRow[10].text = '';  // AP3
  dataRow[11].text = '0'; // LA3
  dataRow[24].text = '99'; // UJIAN (ignored)
  dataRow[26].text = 'Pindah jadwal';

  const snapshot = parseSheetMatrix([dataRow], [], true);
  assert.equal(snapshot.usedFallbackMapping, true);
  assert.equal(snapshot.columnMap.grades.LP3, 9);
  assert.equal(snapshot.columnMap.grades.AP3, 10);
  assert.equal(snapshot.columnMap.grades.LA3, 11);
  assert.equal(snapshot.columnMap.keterangan, 26);
  assert.equal(snapshot.rows[0].rawCells.LP3, '85');
  assert.equal(snapshot.rows[0].hasPindahJadwalText, true);

  // Plain text fallback (hasHtmlColors: false)
  const tsvText = [
    'NPM\tKELAS\tNAMA\tLP3\tAP3\tLA3\tketerangan',
    '10000001\t2XX01\tMahasiswa A\t\t\t\t',
  ].join('\n');
  const plainSnap = parseSheetPlainText(tsvText);
  assert.equal(plainSnap.hasHtmlColors, false);
  assert.equal(plainSnap.rows.length, 1);

  // Rejects cell address only like "A10:AA13"
  assert.throws(() => parseSheetPlainText('A10:AA13'), /blok sel tabel/i);
  assert.throws(() => parseSheetMatrix([[{ text: 'A10:AA13' }]]), /blok sel tabel/i);
});

test('gradingEngine: full PRD Section 4 decision matrix + exact status texts + TSV integrity', () => {
  const csvData = parseCsv(dummyCsvText);
  const sheetSnapshot = parseSheetMatrix(dummySheetJson.rows2d, dummySheetJson.colWidths, true);
  const plan = evaluateGrades(csvData, sheetSnapshot);

  assert.deepEqual(plan.weeks, [3]);
  const rowsM3 = plan.rowsByWeek['3'];
  assert.equal(rowsM3.length, sheetSnapshot.rows.length);

  const byNpm = Object.fromEntries(rowsM3.map((r) => [r.npm, r]));

  // 1. Normal empty + valid CSV -> filled valid + exact status text
  assert.equal(byNpm['10000001'].cells.LP3.output, 90);
  assert.equal(byNpm['10000001'].cells.AP3.output, 75.5);
  assert.equal(byNpm['10000001'].cells.LA3.output, 80);
  assert.equal(byNpm['10000001'].cells.LP3.status, STATUS_PRESENT);
  assert.equal(STATUS_PRESENT, 'Praktikkan masuk sesuai dengan absensi praktikum');

  // 2. Normal empty + 3/3 missing -> filled 0, 1 grouped entry in missingAllThree
  assert.equal(byNpm['10000002'].cells.LP3.output, 0);
  assert.equal(byNpm['10000002'].cells.AP3.output, 0);
  assert.equal(byNpm['10000002'].cells.LA3.output, 0);
  assert.equal(plan.alerts.missingAllThree.length, 1);
  assert.equal(plan.alerts.missingAllThree[0].npm, '10000002');

  // 3. Normal empty + 1-2 missing -> filled 0 for missing, valid for present, 1 grouped entry in missingPartial
  assert.equal(byNpm['10000003'].cells.LP3.output, 85);
  assert.equal(byNpm['10000003'].cells.AP3.output, 0);
  assert.equal(byNpm['10000003'].cells.LA3.output, 0);
  const partialC = plan.alerts.missingPartial.find((x) => x.npm === '10000003');
  assert.ok(partialC);
  assert.deepEqual(partialC.missingKeys, ['AP3', 'LA3']);

  // 4. Absent (0) + CSV null -> kept '0' + exact status text
  assert.equal(byNpm['10000004'].cells.LP3.output, '0');
  assert.equal(byNpm['10000004'].cells.LP3.status, STATUS_ABSENT);
  assert.equal(STATUS_ABSENT, 'Praktikkan tidak masuk sesuai dengan absensi praktikum');

  // 5. Absent (0) + CSV valid -> kept '0' + absentHasGrade alert
  assert.equal(byNpm['10000005'].cells.LP3.output, '0');
  assert.equal(plan.alerts.absentHasGrade.length, 1);
  assert.equal(plan.alerts.absentHasGrade[0].npm, '10000005');
  assert.equal(plan.alerts.absentHasGrade[0].csvValue, 88);

  // 6. Existing > 0 -> kept old value, separated into conflictExisting vs duplicateExisting
  assert.equal(byNpm['10000006'].cells.LP3.output, '80');
  assert.equal(byNpm['10000006'].cells.AP3.output, '70');
  assert.equal(byNpm['10000006'].cells.LA3.output, '60');
  assert.equal(plan.alerts.conflictExisting.length, 2); // LP3 (95!=80) and LA3 (null vs 60)
  assert.equal(plan.alerts.duplicateExisting.length, 1); // AP3 (70==70)

  // 7 & 8. Red + Tidak Aktif -> inactiveHasGrade for 10000007, skippedInactive for 10000008
  assert.equal(byNpm['10000007'].cells.LP3.output, '');
  assert.equal(plan.alerts.inactiveHasGrade.length, 1);
  assert.equal(plan.alerts.inactiveHasGrade[0].npm, '10000007');
  assert.equal(byNpm['10000008'].cells.LP3.output, '');
  assert.equal(plan.summary.skippedInactive, 5); // 2 from 10000007 + 3 from 10000008

  // 9 & 10. Status mismatch (Red only OR Tidak Aktif only) -> held entire row, raw preserved
  assert.equal(plan.alerts.statusMismatch.length, 2);
  assert.equal(byNpm['10000009'].cells.LP3.output, '45');
  assert.equal(byNpm['10000010'].cells.AP3.output, '50');

  // 11. Pindah jadwal -> normal grading + isPindahJadwal metadata
  assert.equal(byNpm['10000011'].isPindahJadwal, true);
  assert.equal(byNpm['10000011'].cells.LP3.output, 100);
  assert.equal(byNpm['10000011'].cells.AP3.output, 0);
  assert.equal(byNpm['10000011'].cells.LA3.output, 90);
  const partialK = plan.alerts.missingPartial.find((x) => x.npm === '10000011');
  assert.ok(partialK);
  assert.equal(partialK.isPindahJadwal, true);

  // 12. Two-way NPM mismatch (10000012 only in CSV, 10000013 only in Sheet)
  assert.equal(plan.alerts.npmMismatch.length, 2);
  assert.ok(plan.alerts.npmMismatch.some((x) => x.direction === 'only_in_csv' && x.npm === '10000012'));
  assert.ok(plan.alerts.npmMismatch.some((x) => x.direction === 'only_in_sheet' && x.npm === '10000013'));
  assert.equal(byNpm['10000013'].cells.LP3.output, '55'); // raw preserved

  // TSV output integrity check
  const { tsv, rowCount, headerLabel } = formatWeekToTsv(plan, 3);
  assert.equal(rowCount, 12);
  assert.equal(headerLabel, 'M3 (LP3–LA3)');
  assert.equal(tsv.endsWith('\n'), false);

  const tsvLines = tsv.split('\n');
  assert.equal(tsvLines.length, 12);
  assert.equal(tsvLines[0], '90\t75.5\t80');  // 10000001
  assert.equal(tsvLines[1], '0\t0\t0');       // 10000002
  assert.equal(tsvLines[2], '85\t0\t0');      // 10000003
  assert.equal(tsvLines[3], '0\t0\t0');       // 10000004
  assert.equal(tsvLines[4], '0\t0\t0');       // 10000005
  assert.equal(tsvLines[5], '80\t70\t60');    // 10000006 (>0 preserved)
  assert.equal(tsvLines[6], '\t\t');          // 10000007 (inactive preserved)
  assert.equal(tsvLines[7], '\t\t');          // 10000008 (inactive preserved)
  assert.equal(tsvLines[8], '45\t\t');        // 10000009 (statusMismatch held)
  assert.equal(tsvLines[9], '\t50\t');        // 10000010 (statusMismatch held)
  assert.equal(tsvLines[10], '100\t0\t90');   // 10000011 (Pindah jadwal)
  assert.equal(tsvLines[11], '55\t\t');       // 10000013 (only_in_sheet held)

  // Report formatter check
  const report = formatAlertReport(plan);
  assert.match(report, /LAPORAN VALIDASI IAutoFill/);
  assert.match(report, /\[Pindah jadwal\]/);
  assert.match(report, /ALERT KRITIS/);
  assert.match(report, /ALERT ABSEN/);
});

test('gradingEngine: duplicate CSV header holds only the duplicated column and emits headerDuplicates', () => {
  const dupCsv = [
    'Username,"Quiz: Pre-test M3 (Real)","Quiz: Pre-test M3 Alt (Real)","Quiz: Activity M3 (Real)","Quiz: Post-test M3 (Real)"',
    '10000001,90,95,80,85',
  ].join('\n');

  const csvData = parseCsv(dupCsv);
  const sheetSnapshot = parseSheetMatrix(
    [
      [{ text: 'NPM' }, { text: 'NAMA' }, { text: 'LP3' }, { text: 'AP3' }, { text: 'LA3' }],
      [{ text: '10000001' }, { text: 'Mahasiswa A' }, { text: '12' }, { text: '' }, { text: '' }],
    ],
    [],
    false
  );

  const plan = evaluateGrades(csvData, sheetSnapshot);
  assert.equal(plan.alerts.headerDuplicates.length, 1);
  assert.equal(plan.alerts.headerDuplicates[0].key, 'LP3');

  const row = plan.rowsByWeek['3'][0];
  assert.equal(row.cells.LP3.code, 'HELD_DUPLICATE_HEADER');
  assert.equal(row.cells.LP3.output, '12'); // preserved
  assert.equal(row.cells.AP3.output, 80);   // normal column still filled
  assert.equal(row.cells.LA3.output, 85);
});

test('csvParser: maps Postest (1 t), PostTest, Post-Test, Pos Test and ignores unrelated headers', () => {
  assert.deepEqual(mapCsvHeader('Quiz: Postest M3 (Real)'), { week: 3, component: 'LA', key: 'LA3' });
  assert.deepEqual(mapCsvHeader('Quiz: PostTest M4 (Real)'), { week: 4, component: 'LA', key: 'LA4' });
  assert.deepEqual(mapCsvHeader('Quiz: Post-Test M5 (Real)'), { week: 5, component: 'LA', key: 'LA5' });
  assert.deepEqual(mapCsvHeader('Quiz: Post Test M6 (Real)'), { week: 6, component: 'LA', key: 'LA6' });
  assert.deepEqual(mapCsvHeader('Quiz: Pos Test M7 (Real)'), { week: 7, component: 'LA', key: 'LA7' });

  // Must not falsely match Pretest, Ujian, or unrelated words like Deposit Test
  assert.deepEqual(mapCsvHeader('Quiz: Pretest M3 (Real)'), { week: 3, component: 'LP', key: 'LP3' });
  assert.equal(mapCsvHeader('Quiz: Ujian Akhir M3 (Real)'), null);
  assert.equal(mapCsvHeader('Quiz: Deposit Test M3 (Real)'), null);
});

test('gradingEngine: missing component header in CSV triggers Header alert and preserves raw values instead of mass 0', () => {
  const missingLaCsv = [
    'Username,"Quiz: Pre-test M3 (Real)","Quiz: Activity M3 (Real)"',
    '10000001,90,85',
    '10000002,70,75',
  ].join('\n');

  const csvData = parseCsv(missingLaCsv);
  assert.equal(csvData.missingHeaders.length, 1);
  assert.equal(csvData.missingHeaders[0].key, 'LA3');

  const sheetSnapshot = parseSheetMatrix(
    [
      [{ text: 'NPM' }, { text: 'NAMA' }, { text: 'LP3' }, { text: 'AP3' }, { text: 'LA3' }],
      [{ text: '10000001' }, { text: 'Mahasiswa A' }, { text: '' }, { text: '' }, { text: '' }],
      [{ text: '10000002' }, { text: 'Mahasiswa B' }, { text: '' }, { text: '' }, { text: '88' }],
    ],
    [],
    false
  );

  const plan = evaluateGrades(csvData, sheetSnapshot);
  assert.equal(plan.alerts.headerDuplicates.length, 1);
  assert.equal(plan.alerts.headerDuplicates[0].type, 'MISSING_HEADER');
  assert.equal(plan.alerts.headerDuplicates[0].key, 'LA3');
  assert.equal(
    plan.alerts.headerDuplicates[0].message,
    'Kolom LA3 tidak ditemukan di file CSV — cek nama header atau centang export iLab'
  );
  assert.equal(plan.alerts.missingPartial.length, 0);
  assert.equal(plan.alerts.missingAllThree.length, 0);

  const rows = plan.rowsByWeek['3'];
  assert.equal(rows[0].cells.LA3.code, 'HELD_MISSING_HEADER');
  assert.equal(rows[0].cells.LA3.output, '');   // raw empty preserved (NOT 0)
  assert.equal(rows[1].cells.LA3.output, '88'); // raw existing preserved

  const { tsv } = formatWeekToTsv(plan, 3);
  assert.equal(tsv, '90\t85\t\n70\t75\t88');
});

test('sheetClipboardParser: fallback mapping with < 27 columns exposes columnCount < 27', () => {
  // Only 15 columns copied (A..O), missing column AA (keterangan)
  const shortRow = Array.from({ length: 15 }, () => ({ text: '', bgColor: null }));
  shortRow[0].text = '10000001';
  shortRow[1].text = '2XX01';
  shortRow[2].text = 'Mahasiswa A';

  const snapshot = parseSheetMatrix([shortRow], [], true);
  assert.equal(snapshot.usedFallbackMapping, true);
  assert.equal(snapshot.columnCount, 15);
  assert.ok(snapshot.columnCount < 27);
  assert.equal(snapshot.columnMap.keterangan, null);
});

test('cellCoords: colLetterToIndex, colIndexToLetter, and parseA1 including multi-letter columns', () => {
  assert.equal(colLetterToIndex('A'), 0);
  assert.equal(colLetterToIndex('J'), 9);
  assert.equal(colLetterToIndex('Z'), 25);
  assert.equal(colLetterToIndex('AA'), 26);
  assert.equal(colLetterToIndex('AB'), 27);
  assert.equal(colLetterToIndex('az'), 51);
  assert.equal(colLetterToIndex('BA'), 52);

  assert.equal(colIndexToLetter(0), 'A');
  assert.equal(colIndexToLetter(9), 'J');
  assert.equal(colIndexToLetter(25), 'Z');
  assert.equal(colIndexToLetter(26), 'AA');
  assert.equal(colIndexToLetter(27), 'AB');
  assert.equal(colIndexToLetter(51), 'AZ');
  assert.equal(colIndexToLetter(52), 'BA');

  assert.deepEqual(parseA1('J10'), { col: 'J', colIndex: 9, row: 10, a1: 'J10' });
  assert.deepEqual(parseA1(' aa12 '), { col: 'AA', colIndex: 26, row: 12, a1: 'AA12' });
  assert.equal(parseA1('J0'), null);
  assert.equal(parseA1('J10:L20'), null);
  assert.equal(parseA1('123'), null);
  assert.equal(parseA1(''), null);
});

test('cellCoords: normalizeFormulaBarText handles zero-width chars and keeps "0" non-empty', () => {
  assert.equal(normalizeFormulaBarText(''), '');
  assert.equal(normalizeFormulaBarText('   '), '');
  assert.equal(normalizeFormulaBarText('\u200B '), '');
  assert.equal(normalizeFormulaBarText('\uFEFF\u200C\u200D'), '');
  assert.equal(normalizeFormulaBarText('0'), '0');
  assert.notEqual(normalizeFormulaBarText('0'), '');
  assert.equal(normalizeFormulaBarText(' \u200B100 '), '100');
});

test('cellCoords: buildAutoFillQueue applies Smart Skip and computes accurate A1 offsets', () => {
  const csvData = parseCsv(dummyCsvText);
  const sheetSnapshot = parseSheetMatrix(dummySheetJson.rows2d, dummySheetJson.colWidths, true);
  const plan = evaluateGrades(csvData, sheetSnapshot);

  // Anchor LP3 at J10 (rowIndex 0 = row 10, LP3=J, AP3=K, LA3=L)
  const queue = buildAutoFillQueue(plan, sheetSnapshot, [3], 'J10', 'LP3');

  // Only rows 0 (10000001), 1 (10000002), 2 (10000003), and 10 (10000011 Pindah jadwal) have writable cells!
  // Rows 3..9 and 11 (absent 0, existing >0, Tidak Aktif, statusMismatch, npmMismatch) MUST be skipped.
  assert.equal(queue.length, 12); // 4 rows * 3 cells

  assert.deepEqual(
    queue.slice(0, 3).map((q) => [q.targetCell, q.value]),
    [
      ['J10', '90'],
      ['K10', '75.5'],
      ['L10', '80'],
    ]
  );

  // Row index 1 (10000002) -> row 11, all 0
  assert.deepEqual(
    queue.slice(3, 6).map((q) => [q.targetCell, q.value]),
    [
      ['J11', '0'],
      ['K11', '0'],
      ['L11', '0'],
    ]
  );

  // Row index 2 (10000003) -> row 12
  assert.deepEqual(
    queue.slice(6, 9).map((q) => [q.targetCell, q.value]),
    [
      ['J12', '85'],
      ['K12', '0'],
      ['L12', '0'],
    ]
  );

  // Row index 10 (10000011 Pindah jadwal) -> row 20
  assert.deepEqual(
    queue.slice(9, 12).map((q) => [q.targetCell, q.value]),
    [
      ['J20', '100'],
      ['K20', '0'],
      ['L20', '90'],
    ]
  );
});

test('csvParser: broadened v1.1.0 regex accepts underscore/dash/space variants and rejects false positives', () => {
  assert.deepEqual(mapCsvHeader('Quiz: Post_Test M3 (Real)'), { week: 3, component: 'LA', key: 'LA3' });
  assert.deepEqual(mapCsvHeader('Quiz: Postest - M3 (Real)'), { week: 3, component: 'LA', key: 'LA3' });
  assert.deepEqual(mapCsvHeader('Quiz: PosTest_M3 (Real)'), { week: 3, component: 'LA', key: 'LA3' });
  assert.deepEqual(mapCsvHeader('Quiz: Pre_Test - M3 (Real)'), { week: 3, component: 'LP', key: 'LP3' });
  assert.deepEqual(mapCsvHeader('Quiz: Activity_M4 (Real)'), { week: 4, component: 'AP', key: 'AP4' });

  // False positives MUST be rejected
  assert.equal(mapCsvHeader('Quiz: Ujian M3 (Real)'), null);
  assert.equal(mapCsvHeader('Quiz: Deposit Test M3 (Real)'), null);
  assert.equal(mapCsvHeader('Quiz: Composite Test M3 (Real)'), null);
  assert.equal(mapCsvHeader('Quiz: Poster M3 (Real)'), null);
  assert.equal(mapCsvHeader('Quiz: Post Testimoni M3 (Real)'), null);
  assert.equal(mapCsvHeader('Quiz: Pretesting M3 (Real)'), null);
});

test('reportFormatter: formatWarningMessage outputs polite WA message without internal technical alerts', () => {
  const csvData = parseCsv(dummyCsvText);
  const sheetSnapshot = parseSheetMatrix(dummySheetJson.rows2d, dummySheetJson.colWidths, true);
  const plan = evaluateGrades(csvData, sheetSnapshot);

  const msg = formatWarningMessage(plan);
  // Includes absent-has-grade (10000005), 3/3 missing (10000002), 1-2 missing (10000003 & 10000011 [Pindah jadwal])
  assert.match(msg, /10000005/);
  assert.match(msg, /10000002/);
  assert.match(msg, /10000003/);
  assert.match(msg, /10000011/);
  assert.match(msg, /\[Pindah jadwal\]/);

  // Must NOT include internal technical alerts (statusMismatch 10000009/10000010, inactive 10000007, conflict 10000006)
  assert.doesNotMatch(msg, /10000009/);
  assert.doesNotMatch(msg, /10000010/);
  assert.doesNotMatch(msg, /10000007/);
  assert.doesNotMatch(msg, /10000006/);
  assert.doesNotMatch(msg, /ALERT STATUS/i);
  assert.doesNotMatch(msg, /ALERT HEADER/i);
});
