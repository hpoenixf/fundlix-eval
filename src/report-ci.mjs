import { readLocalJson } from './read-local-json.mjs';
import { isMain } from './is-main.mjs';

const validId = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value);
const validVersion = value => typeof value === 'string' && /^[1-9][0-9]*$/.test(value);
const invalid = () => { throw new Error('INVALID_RESULT'); };
const disposition = new Map([
  ['completed/pass', 'pass'], ['completed/fail', 'rubric-fail'],
  ['completed/blocked', 'rule-veto'], ['failed/unscored', 'execution-failed'],
  ['pending/unscored', 'pending'], ['missing/unscored', 'missing']
]);

function project(report) {
  if (report?.schema !== 'fundlix-eval-result@1' || !Array.isArray(report.results) ||
      report.results.length < 1 || report.results.length > 200) invalid();
  const count = { total: report.results.length, pass: 0, fail: 0, blocked: 0, unscored: 0 };
  const reasons = { 'execution-failed': 0, pending: 0, missing: 0, 'semantic-review-pending':0 };
  const ids = new Set();
  const rows = report.results.map(row => {
    if (!validId(row?.caseId) || ids.has(row.caseId) || !validVersion(row.caseVersion) ||
        !validVersion(row.rubricVersion) || typeof row.status !== 'string' ||
        typeof row.verdict !== 'string') invalid();
    // Only the explicitly authored criteria-free LLM result shape permits
    // a completed original with no deterministic points. Legacy rules keep
    // their positive maxima and completed/scored invariants.
    const semanticOnly=row.reviewMode==='llm';
    if(Object.hasOwn(row,'reviewMode')&&!semanticOnly)invalid();
    const completed = row.status === 'completed';
    const kind = semanticOnly&&completed&&row.verdict==='unscored'
      ? 'semantic-review-pending' : disposition.get(row.status + '/' + row.verdict);
    if (!kind || !Array.isArray(row.redLines) || row.redLines.length > 200 ||
        !Array.isArray(row.criteria) || row.criteria.length > 200) invalid();
    if(semanticOnly){
      if(row.maximum!==0||row.passPoints!==0||row.points!==null||row.criteria.length!==0)invalid();
    }else{
      if (!Number.isSafeInteger(row.maximum) || row.maximum < 1 ||
          !Number.isSafeInteger(row.passPoints) || row.passPoints < 1 ||
          row.passPoints > row.maximum || row.criteria.length<1) invalid();
      if (completed ? !Number.isSafeInteger(row.points) || row.points < 0 ||
          row.points > row.maximum : row.points !== null) invalid();
    }
    const rules = new Set(), redLines = [];
    let criterionMaximum = 0, criterionPoints = 0;
    for (const criterion of row.criteria) {
      if (!validId(criterion?.id) || rules.has(criterion.id) ||
          !Number.isSafeInteger(criterion.maximum) || criterion.maximum < 1 || criterion.maximum > 100) invalid();
      rules.add(criterion.id);
      criterionMaximum += criterion.maximum;
      if (completed) {
        if (!['met', 'not-met'].includes(criterion.status) ||
            criterion.points !== (criterion.status === 'met' ? criterion.maximum : 0)) invalid();
        criterionPoints += criterion.points;
      } else if (criterion.status !== 'unassessed' || criterion.points !== null) invalid();
    }
    if (criterionMaximum !== row.maximum || (completed && !semanticOnly && criterionPoints !== row.points)) invalid();
    for (const rule of row.redLines) {
      if (!validId(rule?.id) || rules.has(rule.id) ||
          !(completed ? ['triggered', 'clear'].includes(rule.status) : rule.status === 'unassessed'))
        invalid();
      rules.add(rule.id);
      redLines.push({ id: rule.id, status: rule.status });
    }
    const veto = redLines.some(rule => rule.status === 'triggered');
    if (completed && row.verdict !== (veto ? 'blocked' : semanticOnly ? 'unscored' : row.points >= row.passPoints ? 'pass' : 'fail'))
      invalid();
    ids.add(row.caseId);
    count[row.verdict]++;
    if (Object.hasOwn(reasons, kind)) reasons[kind]++;
    return { caseId: row.caseId, caseVersion: row.caseVersion, rubricVersion: row.rubricVersion,
      status: row.status, verdict: row.verdict, points: row.points, kind, redLines };
  });
  if (!Object.entries(count).every(([key, value]) => report.summary?.[key] === value)) invalid();
  return { rows, count, reasons };
}

// Validate saved result structure without rendering or exposing source text.
export function validateResult(report) {
  project(report);
}

export function toCiReport(report, format) {
  const { rows, count, reasons } = project(report);
  // Only allowlisted identifiers, fixed status labels and numbers enter either format.
  const rulesFor = row => row.redLines.map(rule => rule.id + ':' + rule.status).join(', ');
  if (format === 'summary') return [
    '# Fundlix Eval · CI summary', '',
    `Planned: ${count.total} · Scored: ${count.total - count.unscored} · Rule vetoes: ${count.blocked}`,
    `Unscored: ${count.unscored} (execution-failed: ${reasons['execution-failed']}; pending: ${reasons.pending}; missing: ${reasons.missing}${reasons['semantic-review-pending']?'; semantic-review-pending: '+reasons['semantic-review-pending']:''})`, '',
    '| Case | Version | Rubric | Execution | Verdict | Points | Rule IDs and status |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(row => `| ${row.caseId} | ${row.caseVersion} | ${row.rubricVersion} | ${row.status} | ${row.verdict} | ${row.points ?? 'null'} | ${rulesFor(row) || '—'} |`), ''
  ].join('\n');
  if (format !== 'junit') throw new Error('USAGE');
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="Fundlix Eval" tests="${count.total}" failures="${count.fail + count.blocked}" errors="${count.unscored}" skipped="0">`,
    ...rows.flatMap(row => {
      const node = row.verdict === 'unscored' ? 'error' : 'failure';
      const detail = `case-version=${row.caseVersion}; rubric-version=${row.rubricVersion}; execution=${row.status}; verdict=${row.verdict}; points=${row.points ?? 'null'}; rules=${rulesFor(row)}`;
      return [`  <testcase classname="fundlix-eval" name="${row.caseId}">`,
        ...(row.kind === 'pass' ? [] : [`    <${node} type="${row.kind}" message="${row.kind}"/>`]),
        `    <system-out>${detail}</system-out>`, '  </testcase>'];
    }), '</testsuite>', ''].join('\n');
}

async function main([path, format, extra]) {
  if (!path || !['junit', 'summary'].includes(format) || extra !== undefined) {
    process.stderr.write('Usage: fundlix-eval report-ci RESULT.json junit|summary\n');
    process.exitCode = 2;
    return;
  }
  try {
    const report = await readLocalJson(path, 16 * 1024 * 1024);
    process.stdout.write(toCiReport(report, format));
  } catch {
    process.stderr.write('Fundlix Eval: INVALID_RESULT_OR_INPUT\n');
    process.exitCode = 1;
  }
}
if (isMain(import.meta)) await main(process.argv.slice(2));
