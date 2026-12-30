// Summarize an already frozen selection. Only selected cases need result rows.
export function coverageByStratum(selection, report) {
  if (selection?.schema !== 'fundlix-eval-frozen-selection@1' || !Array.isArray(selection.strata) ||
      !selection.strata.length || report?.schema !== 'fundlix-eval-result@1' || !Array.isArray(report.results)) {
    throw new TypeError('expected a frozen selection and a result');
  }

  const pending = new Map();
  const groups = new Set();
  const table = selection.strata.map(({ id, candidates, selected, count }) => {
    if (typeof id !== 'string' || !id || groups.has(id) || !Array.isArray(candidates) ||
        !Array.isArray(selected) || !selected.length || selected.length !== count) {
      throw new TypeError('invalid stratum');
    }
    groups.add(id);
    const pool = new Set(candidates);
    if (pool.size !== candidates.length) throw new TypeError('duplicate candidate');
    const row = { id, candidates: pool.size, planned: selected.length, graded: 0 };
    for (const caseId of selected) {
      if (typeof caseId !== 'string' || !caseId || !pool.has(caseId) || pending.has(caseId)) {
        throw new TypeError('invalid or repeated selection');
      }
      pending.set(caseId, row);
    }
    return row;
  });

  for (const result of report.results) {
    const row = pending.get(result?.caseId);
    if (!row) throw new TypeError('foreign or repeated result ID');
    pending.delete(result.caseId);
    if (!['pass', 'fail', 'blocked', 'unscored'].includes(result.verdict)) {
      throw new TypeError('invalid verdict');
    }
    if (result.verdict !== 'unscored') row.graded++;
  }
  if (pending.size) throw new TypeError('missing selected result');
  return table;
}
