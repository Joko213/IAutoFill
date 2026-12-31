/**
 * Format a WritePlan's summary and alerts into a clean copyable text report.
 *
 * @param {ReturnType<import('./gradingEngine.js').evaluateGrades>} writePlan
 * @returns {string}
 */
export function formatAlertReport(writePlan) {
  if (!writePlan || !writePlan.alerts) {
    return 'Belum ada hasil evaluasi.';
  }

  const { weeks = [], summary = {}, alerts } = writePlan;
  const lines = [];

  const tag = (item) => (item && item.isPindahJadwal ? ' [Pindah jadwal]' : '');

  lines.push('=== LAPORAN VALIDASI IAutoFill (IAF) ===');
  lines.push(`Minggu dievaluasi : ${weeks.length > 0 ? weeks.map((w) => `M${w}`).join(', ') : '-'}`);
  lines.push(
    `Ringkasan sel     : Diisi nilai=${summary.filledValid || 0}, Diisi 0 (3/3)=${
      summary.filledZeroAllThree || 0
    }, Diisi 0 (1-2)=${summary.filledZeroPartial || 0}, Absen sesuai (0)=${
      summary.keptZeroConsistent || 0
    }, Nilai lama (>0)=${summary.keptExistingPositive || 0}, Tidak aktif dilewati=${
      summary.skippedInactive || 0
    }, Baris ditahan=${summary.heldRows || 0}`
  );
  lines.push('');

  const sections = [
    {
      title: 'ALERT HEADER (Kolom CSV Duplikat)',
      items: alerts.headerDuplicates || [],
      render: (item) => `- ${item.key} (M${item.week}): ${item.headers.join(' & ')}`,
    },
    {
      title: 'ALERT KRITIS (Tidak Aktif Memiliki Nilai)',
      items: alerts.inactiveHasGrade || [],
      render: (item) =>
        `- ${item.npm} | ${item.nama}${tag(item)} | M${item.week} ${item.key} = ${item.csvValue} (dipertahankan: "${item.rawValue}")`,
    },
    {
      title: 'ALERT STATUS (Warna Merah & Keterangan Tidak Sinkron)',
      items: alerts.statusMismatch || [],
      render: (item) => `- ${item.npm} | ${item.nama}${tag(item)} | ${item.message}`,
    },
    {
      title: 'ALERT ABSEN (Absen 0, Tetapi Mengerjakan di iLab)',
      items: alerts.absentHasGrade || [],
      render: (item) =>
        `- ${item.npm} | ${item.nama}${tag(item)} | M${item.week} ${item.key} = ${item.csvValue} (tetap 0)`,
    },
    {
      title: 'ALERT KHUSUS (3/3 Komponen Kosong — Cek Ulang Kehadiran)',
      items: alerts.missingAllThree || [],
      render: (item) =>
        `- ${item.npm} | ${item.nama}${tag(item)} | M${item.week} (${item.missingKeys.join(', ')}) -> diisi 0`,
    },
    {
      title: 'PERINGATAN (1-2 Komponen Kosong)',
      items: alerts.missingPartial || [],
      render: (item) =>
        `- ${item.npm} | ${item.nama}${tag(item)} | M${item.week} (${item.missingKeys.join(', ')}) -> diisi 0`,
    },
    {
      title: 'ALERT KONFLIK (Nilai Lama >0 Berbeda / CSV Kosong)',
      items: alerts.conflictExisting || [],
      render: (item) =>
        `- ${item.npm} | ${item.nama}${tag(item)} | M${item.week} ${item.key}: Sheet=${item.rawValue}, CSV=${
          item.csvValue === null ? '-' : item.csvValue
        } (dipertahankan)`,
    },
    {
      title: 'ALERT DUPLIKAT (Nilai Lama >0 Identik)',
      items: alerts.duplicateExisting || [],
      render: (item) =>
        `- ${item.npm} | ${item.nama}${tag(item)} | M${item.week} ${item.key}: Sheet=${item.rawValue}, CSV=${item.csvValue} (dipertahankan)`,
    },
    {
      title: 'ALERT NPM (NPM Tidak Cocok Dua Arah)',
      items: alerts.npmMismatch || [],
      render: (item) => {
        const dir = item.direction === 'only_in_csv' ? 'Hanya di CSV' : 'Hanya di Sheet';
        return `- [${dir}] ${item.npm} | ${item.nama}${tag(item)}`;
      },
    },
    {
      title: 'CATATAN INFO',
      items: alerts.infoNotes || [],
      render: (item) => `- ${item.message}`,
    },
  ];

  let hasAnyAlert = false;
  for (const section of sections) {
    if (section.items.length === 0) {
      continue;
    }
    hasAnyAlert = true;
    lines.push(`[${section.title}] (${section.items.length})`);
    for (const item of section.items) {
      lines.push(section.render(item));
    }
    lines.push('');
  }

  if (!hasAnyAlert) {
    lines.push('Tidak ada alert. Seluruh data konsisten.');
  }

  return lines.join('\n').trim();
}
