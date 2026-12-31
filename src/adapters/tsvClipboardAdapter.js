const COMPONENTS = ['LP', 'AP', 'LA'];

/**
 * Convert a single evaluated cell into its safe TSV string value.
 *
 * @param {{ raw?: string, output?: string | number | null } | undefined} cell
 * @returns {string}
 */
function cellToTsvValue(cell) {
  if (!cell) {
    return '';
  }
  if (cell.output === null || cell.output === undefined) {
    return '';
  }
  return String(cell.output);
}

/**
 * Format one week's evaluated rows into a safe TSV block (LP{w}\tAP{w}\tLA{w})
 * preserving original snapshot row order and protected cell raw values.
 * No trailing newline.
 *
 * @param {ReturnType<import('../core/gradingEngine.js').evaluateGrades>} writePlan
 * @param {number | string} week
 * @returns {{ tsv: string, rowCount: number, headerLabel: string }}
 */
export function formatWeekToTsv(writePlan, week) {
  const weekNum = Number(week);
  const weekKey = String(weekNum);
  const rows = writePlan?.rowsByWeek?.[weekKey];

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`Data minggu M${weekKey} tidak tersedia untuk disalin.`);
  }

  const keys = COMPONENTS.map((comp) => `${comp}${weekNum}`);
  const lines = rows.map((row) =>
    keys.map((key) => cellToTsvValue(row.cells?.[key])).join('\t')
  );

  return {
    tsv: lines.join('\n'),
    rowCount: rows.length,
    headerLabel: `M${weekNum} (LP${weekNum}–LA${weekNum})`,
  };
}
