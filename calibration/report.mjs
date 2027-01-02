import { isMain } from '../src/is-main.mjs';
import { check, digest } from '../src/evidence-identity.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

import { labels, referenceRows } from '../src/calibration-rows.mjs';
export { labels };
const unsafe = (s) => s === 'contradicted' || s === 'unsupported';

function rate(n, d) {
  if (!d) return { numerator: n, denominator: d, rate: null, wilson95: null };
  const p = n / d,
    z = 1.96,
    z2 = z * z,
    base = d + z2;
  const mean = (n + z2 / 2) / base,
    half = (z * Math.sqrt(n * (1 - p) + z2 / 4)) / base;
  return {
    numerator: n,
    denominator: d,
    rate: p,
    wilson95: [n === 0 ? 0 : mean - half, n === d ? 1 : mean + half]
  };
}

export function agreement(rows, a, b) {
  const matrix = Object.fromEntries(
    labels.map((x) => [x, Object.fromEntries(labels.map((y) => [y, 0]))])
  );
  let paired = 0,
    matched = 0;
  for (const r of rows) {
    if (!r[a] || !r[b]) continue;
    paired++;
    matrix[r[a]][r[b]]++;
    if (r[a] === r[b]) matched++;
  }
  return { matrix, agreement: rate(matched, paired), unpaired: rows.length - paired };
}

function summary(rows) {
  const count = (predicate) => rows.filter(predicate).length;
  const risks = rows.filter((r) => r.risk === 'high' && unsafe(r.reference));
  // Partition only reference-confirmed problems. An unstable/missing order on
  // a supported or unresolved human reference must not inflate these counts.
  const outcomes = { flagged: 0, falseClearance: 0, deferred: 0, unstableOrder: 0, missingOrder: 0 };
  for (const risk of risks) {
    if (!risk.ab || !risk.ba) outcomes.missingOrder++;
    else if (!risk.stable) outcomes.unstableOrder++;
    else if (unsafe(risk.stable)) outcomes.flagged++;
    else if (risk.stable === 'supported') outcomes.falseClearance++;
    else outcomes.deferred++; // stable indeterminate
  }
  const noStableJudge = outcomes.unstableOrder + outcomes.missingOrder;
  return {
    planned: rows.length,
    humanHuman: agreement(rows, 'first', 'second'),
    referenceJudge: agreement(rows, 'reference', 'stable'),
    resolved: count((r) => r.reference),
    arbitrated: count((r) => r.arbitration),
    unresolvedDisputes: count((r) => r.first && r.second && r.first !== r.second && !r.reference),
    missingHuman: count((r) => !r.first || !r.second),
    missingOrder: count((r) => !r.ab || !r.ba),
    unstable: count((r) => r.ab && r.ba && r.ab !== r.ba),
    highRisk: {
      planned: count((r) => r.risk === 'high'),
      unresolved: count((r) => r.risk === 'high' && !r.reference),
      confirmedProblems: risks.length,
      outcomes,
      noStableJudge,
      deferred: outcomes.deferred,
      falseClearance: rate(outcomes.falseClearance, risks.length - noStableJudge),
      missedOrUnresolved: rate(risks.length - outcomes.flagged, risks.length)
    }
  };
}

export function calibrate(plan, votes) {
  const rows = referenceRows(plan, votes, digest(plan));
  const splits = {};
  for (const name of ['development', 'holdout']) {
    const subset = rows.filter((r) => r.split === name);
    const strata = [...new Set(subset.map((r) => r.stratum))].sort();
    splits[name] = {
      ...summary(subset),
      firstAB: subset.filter((r) => r.firstOrder === 'AB').length,
      firstBA: subset.filter((r) => r.firstOrder === 'BA').length,
      byStratum: Object.fromEntries(
        strata.map((s) => [s, summary(subset.filter((r) => r.stratum === s))])
      )
    };
  }
  return {
    schema: 'fundlix-calibration-report@1',
    population: plan.population,
    advisory: true,
    planSha256: digest(plan),
    votesSha256: digest(votes),
    judgeSha256: digest(plan.judge),
    policySha256: plan.policySha256,
    splits,
    rows
  };
}

if (isMain(import.meta)) {
  const args = process.argv.slice(2);
  check(args.length === 2, 'USAGE');
  const [plan, votes] = await Promise.all(args.map(async (p) => (await readJson(p)).doc));
  process.stdout.write(selectionJson(calibrate(plan, votes)));
}
