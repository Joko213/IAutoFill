import { parseCsv } from '../core/csvParser.js';
import { parseSheetHtml, parseSheetPlainText } from '../core/sheetClipboardParser.js';
import { evaluateGrades } from '../core/gradingEngine.js';
import { formatAlertReport } from '../core/reportFormatter.js';
import { formatWeekToTsv } from '../adapters/tsvClipboardAdapter.js';

const state = {
  csvFileName: '',
  csvData: null,
  sheetSnapshot: null,
  writePlan: null,
  activeAlertTab: 'all',
  activePreviewWeek: null,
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
  sectionAlerts: document.getElementById('section-alerts'),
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
  let version = '1.0.0';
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
      state.csvData = parsed;
      els.csvError.classList.add('hidden');
      renderCsvStatus();
      recompute();
    } catch (err) {
      state.csvData = null;
      state.csvFileName = '';
      els.csvStatus.classList.add('hidden');
      els.csvDupWarning.classList.add('hidden');
      els.btnClearCsv.classList.add('hidden');
      els.csvError.textContent = err.message || 'Gagal membaca file CSV.';
      els.csvError.classList.remove('hidden');
      recompute();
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
        // Fallback to plain text if HTML didn't contain a valid table
        snapshot = parseSheetPlainText(plain);
      }
    } else {
      snapshot = parseSheetPlainText(plain);
    }

    state.sheetSnapshot = snapshot;
    els.sheetError.classList.add('hidden');
    els.sheetPasteBox.textContent = `Snapshot dimuat: ${snapshot.rows.length} baris mahasiswa.`;
    renderSheetStatus();
    recompute();
  } catch (err) {
    state.sheetSnapshot = null;
    els.sheetPasteBox.textContent = '';
    renderSheetStatus();
    els.sheetError.textContent =
      err.message ||
      'Data yang ditempel belum berupa blok sel tabel. Blok area baris mahasiswa di spreadsheet lalu tekan Ctrl+C.';
    els.sheetError.classList.remove('hidden');
    recompute();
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

function recompute() {
  if (!state.csvData || !state.sheetSnapshot) {
    state.writePlan = null;
    state.activePreviewWeek = null;
    els.sectionSummary.classList.add('hidden');
    els.sectionAlerts.classList.add('hidden');
    els.sectionPreview.classList.add('hidden');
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

  renderSummaryAndActions();
  renderAlerts();
  renderPreview();
}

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

function resetCsv() {
  state.csvData = null;
  state.csvFileName = '';
  els.csvFileInput.value = '';
  els.csvError.classList.add('hidden');
  renderCsvStatus();
  recompute();
}

function resetSheet() {
  state.sheetSnapshot = null;
  els.sheetPasteBox.textContent = '';
  els.sheetError.classList.add('hidden');
  renderSheetStatus();
  recompute();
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

  els.btnClearCsv.addEventListener('click', resetCsv);
  els.btnClearSheet.addEventListener('click', resetSheet);
  els.btnResetAll.addEventListener('click', () => {
    resetCsv();
    resetSheet();
    showToast('Input telah direset.');
  });

  els.btnCopyReport.addEventListener('click', async () => {
    if (!state.writePlan) {
      return;
    }
    const text = formatAlertReport(state.writePlan);
    const copied = await copyTextSafe(text);
    showToast(copied ? 'Laporan alert disalin ke clipboard.' : 'Gagal menyalin laporan.');
  });
}

initVersion();
bindEvents();
