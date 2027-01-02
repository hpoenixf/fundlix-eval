// Eligibility and de-identification only. All scoring stays in calibration/report.mjs.
import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { check, digest } from '../src/evidence-identity.mjs';
import { calibrate } from './report.mjs';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const policy = read('./blind-study.json');
const book = read('../examples/roadmap/review-2.0-v1.json');
check(digest(book) === policy.casebookSha256, 'CASEBOOK_CHANGED');
export const policySha256 = digest(policy);
const frame = new Map(
  policy.items.map(([id, split, stratum, firstOrder]) => [id, { split, stratum, firstOrder }])
);
check(frame.size === book.length && book.every((x) => frame.has(x.id)), 'FRAME_CHANGED');

function splitCounts(name, report) {
  const planned = policy.items.filter(([, split]) => split === name).length;
  const count = report?.splits[name];
  const falseClearance = count?.highRisk.falseClearance;
  const enough = (falseClearance?.denominator ?? 0) >= policy.minimumStableProblems;
  const disagreements = (count?.unresolvedDisputes ?? 0) + (count?.arbitrated ?? 0);
  return {
    planned,
    missingOrIneligible: planned - (count?.planned ?? 0),
    eligible: count?.planned ?? 0,
    missingHuman: count?.missingHuman ?? 0,
    disagreements,
    arbitrated: count?.arbitrated ?? 0,
    unresolvedDisputes: count?.unresolvedDisputes ?? 0,
    resolved: count?.resolved ?? 0,
    missingJudgeOrder: count?.missingOrder ?? 0,
    unstableJudge: count?.unstable ?? 0,
    humanHuman: count?.humanHuman.agreement ?? null,
    judgeHuman: count?.referenceJudge.agreement ?? null,
    confirmedProblems: count?.highRisk.confirmedProblems ?? 0,
    confirmedProblemOutcomes: count?.highRisk.outcomes ?? null,
    stableProblems: falseClearance?.denominator ?? 0,
    falseClearances: falseClearance?.numerator ?? 0,
    reviewRequired:
      (falseClearance?.numerator ?? 0) >= policy.reviewOnFalseClearance
        ? true
        : enough
          ? false
          : null,
    falseClearance: enough ? falseClearance : null,
    missedOrUnresolved: enough ? count.highRisk.missedOrUnresolved : null,
    estimate: enough ? 'descriptive-only' : 'not-estimable'
  };
}

export function blindSummary(capture, frozenPlanDigest) {
  let report;
  if (capture !== undefined) {
    const { plan, votes, attestation } = capture;
    check(plan?.policySha256 === policySha256 && digest(plan) === frozenPlanDigest, 'WRONG_FREEZE');
    check(
      attestation?.planSha256 === frozenPlanDigest &&
        attestation.blindReviewAuthorized === true &&
        attestation.independentHumans === true &&
        attestation.scoresHidden === true &&
        attestation.unseenHoldout === true &&
        attestation.firstVotesSealed === true,
      'BLINDING_NOT_CONFIRMED'
    );
    for (const x of plan.items) {
      const p = frame.get(x.id);
      check(
        p &&
          p.split === x.split &&
          p.stratum === x.stratum &&
          p.firstOrder === x.firstOrder &&
          x.risk === 'high' &&
          x.family === x.id,
        'OUTSIDE_FRAME'
      );
    }
    check(
      new Set(plan.items.map((x) => x.answerSha256)).size === plan.items.length,
      'REUSED_ORIGINAL'
    );
    report = calibrate(plan, votes);
  }
  return {
    schema: 'fundlix-blind-study-summary@1',
    advisory: true,
    policySha256,
    population: report?.population ?? 'unobserved',
    judgeSha256: report?.judgeSha256 ?? null,
    development: splitCounts('development', report),
    holdout: splitCounts('holdout', report)
  };
}

if (isMain(import.meta)) {
  try {
    const args = process.argv.slice(2);
    check(
      (args.length === 1 && args[0] === '--empty') || (args.length === 2 && args[0] !== '--empty'),
      'USAGE'
    );
    const summary =
      args[0] === '--empty' ? blindSummary() : blindSummary((await readJson(args[0])).doc, args[1]);
    process.stdout.write(selectionJson(summary));
  } catch {
    console.error('Expected --empty or a private calibration file and its frozen plan digest.');
    process.exitCode = 1;
  }
}
