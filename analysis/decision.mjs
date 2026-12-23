// Synthetic policy rehearsal only. Consume graded rows, never original answers.
import { isMain } from '../src/is-main.mjs';
import { check, digest, hash, hex, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { unknown } from '../pilot/evidence.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { describe, validPilotJudgment } from './paired.mjs';

const candidate = (agent) => ({
  id: 'fixture-' + agent, agent, model: 'fixture-v1',
  sourceType: 'synthetic-fixture', configSha256: hash('same controls')
});
const policy = {
  schema: 'fundlix-synthetic-policy@1',
  baseline: candidate('single'),
  challenger: candidate('multi'),
  suiteSha256,
  metric: 'strict-pass-rate-difference',
  minGain: 0,
  riskGroup: 'gap',
  riskMargin: 0.05,
  minRiskPairs: 9,
  maxUnpaired: 1,
  familyAlpha: 0.05
};

function compatible(report, expected) {
  const frozen = plan(expected);
  return report?.schema === 'fundlix-pilot-report@1' &&
    report.sourceType === expected.sourceType &&
    report.suiteSha256 === suiteSha256 &&
    report.selectionSha256 === frozen.selectionSha256 &&
    report.planSha256 === digest(frozen) &&
    report.candidateSha256 === digest(expected) &&
    report.controlsSha256 === expected.configSha256 &&
    report.unknownReason === 'synthetic' &&
    report.observed != null && digest(report.observed) === digest(unknown) &&
    hex(report.evidenceSha256);
}

function consistent(rows) {
  return Array.isArray(rows) && rows.length === suite.evidence.length &&
    rows.every((r, i) => {
      const { caseId, group } = suite.evidence[i];
      return r?.caseId === caseId && r.group === group && validPilotJudgment(r);
    });
}

// A paired difference lies in [-1,1]. Bonferroni over two two-sided
// Hoeffding intervals. Expand the completion bounds, never impute missing rows.
function assess(left, right) {
  const stats = describe(left, right);
  const radius = Math.sqrt(2 * Math.log(4 / policy.familyAlpha) / left.length);
  const [lo, hi] = stats.rightMinusLeft.bounds;
  return { ...stats, simultaneous95: [Math.max(-1, lo - radius), Math.min(1, hi + radius)] };
}

export function decide(left, right) {
  const base = {
    schema: 'fundlix-synthetic-decision@1', advisory: true, policy: structuredClone(policy),
    policySha256: digest(policy),
    reportSha256: [left, right].map(r => r == null ? null : digest(r))
  };
  const inconclusive = reason => ({ ...base, decision: 'INCONCLUSIVE', reasons: [reason] });
  if (!left || !right) return inconclusive('MISSING_REPORT');
  if (!compatible(left, policy.baseline) || !compatible(right, policy.challenger) ||
      left.evidenceSha256 === right.evidenceSha256)
    return inconclusive('INCOMPATIBLE_MANIFEST');
  if (!consistent(left.rows) || !consistent(right.rows)) return inconclusive('INVALID_ROWS');
  const risk = r => r.group === policy.riskGroup;
  let overall, highRisk;
  try {
    overall = assess(left.rows, right.rows);
    highRisk = assess(left.rows.filter(risk), right.rows.filter(risk));
  } catch (error) {
    if (!['TELEMETRY', 'OUTCOME_STATE'].includes(error.message)) throw error;
    return inconclusive('INVALID_ROWS');
  }
  const reasons = [];
  if (overall.unpaired > policy.maxUnpaired) reasons.push('EXCESS_MISSING');
  if (highRisk.both < policy.minRiskPairs) reasons.push('SMALL_RISK_SAMPLE');
  let decision = 'INCONCLUSIVE';
  if (!reasons.length) {
    // A finite-suite veto is independent of a population-level inference.
    if (highRisk.rightMinusLeft.bounds[1] < -policy.riskMargin) reasons.push('RISK_REGRESSION');
    if (overall.rightMinusLeft.bounds[1] < policy.minGain) reasons.push('OVERALL_REGRESSION');
    if (reasons.length) decision = 'BLOCK';
    else {
      if (overall.simultaneous95[0] <= policy.minGain) reasons.push('GAIN_UNPROVEN');
      if (highRisk.simultaneous95[0] < -policy.riskMargin) reasons.push('NONINFERIORITY_UNPROVEN');
      if (!reasons.length) {
        decision = 'PASS';
        reasons.push('BOTH_THRESHOLDS_MET');
      }
    }
  }
  return { ...base, overall, highRisk, decision, reasons };
}

if (isMain(import.meta)) {
  try {
    const paths = process.argv.slice(2);
    check(paths.length === 2, 'USAGE');
    const reports = await Promise.all(paths.map(async p => (await readJson(p)).doc));
    process.stdout.write(selectionJson(decide(...reports)));
  } catch {
    console.error('INVALID_DECISION_INPUT');
    process.exitCode = 2;
  }
}
