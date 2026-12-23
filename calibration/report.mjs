import { isMain } from '../src/is-main.mjs';
import { check, digest, hex } from '../pilot/freeze.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

export const labels = Object.freeze(['supported', 'contradicted', 'unsupported', 'indeterminate']);
const identifier = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(s);
const exact = (x, names) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === names.length &&
  names.every((k) => Object.hasOwn(x, k));
const label = (s) => s === null || labels.includes(s);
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

function validatePlan(plan) {
  check(
    exact(plan, ['schema', 'population', 'judge', 'policySha256', 'reviewers', 'items']) &&
      plan.schema === 'fundlix-calibration-plan@1' &&
      ['synthetic-fixture', 'operator-capture'].includes(plan.population) &&
      (plan.policySha256 === null || hex(plan.policySha256)),
    'INVALID_PLAN'
  );
  const j = plan.judge;
  check(
    exact(j, ['modelRevision', 'promptSha256', 'rubricSha256', 'settingsSha256']) &&
      typeof j.modelRevision === 'string' &&
      j.modelRevision.trim() &&
      [j.promptSha256, j.rubricSha256, j.settingsSha256].every(hex),
    'INVALID_JUDGE'
  );
  check(
    Array.isArray(plan.reviewers) &&
      plan.reviewers.length === 3 &&
      plan.reviewers.every(identifier) &&
      new Set(plan.reviewers).size === 3,
    'REVIEWER_CONFLICT'
  );
  check(Array.isArray(plan.items) && plan.items.length, 'EMPTY_PLAN');
  const ids = new Set(),
    families = new Map(),
    originals = new Set();
  for (const x of plan.items) {
    check(
      exact(x, [
        'id',
        'family',
        'split',
        'stratum',
        'risk',
        'answerSha256',
        'sourcesSha256',
        'firstOrder'
      ]) &&
        identifier(x.id) &&
        identifier(x.family) &&
        identifier(x.stratum) &&
        !ids.has(x.id) &&
        ['development', 'holdout'].includes(x.split) &&
        ['standard', 'high'].includes(x.risk) &&
        ['AB', 'BA'].includes(x.firstOrder) &&
        hex(x.answerSha256) &&
        hex(x.sourcesSha256),
      'INVALID_ITEM'
    );
    const key = x.answerSha256 + x.sourcesSha256;
    check(
      !originals.has(key) && (!families.has(x.family) || families.get(x.family) === x.split),
      'SAMPLE_OVERLAP'
    );
    originals.add(key);
    families.set(x.family, x.split);
    ids.add(x.id);
  }
  return ids;
}

export function calibrate(plan, votes) {
  const ids = validatePlan(plan);
  check(
    exact(votes, ['schema', 'planSha256', 'items']) &&
      votes.schema === 'fundlix-calibration-votes@1' &&
      votes.planSha256 === digest(plan) &&
      Array.isArray(votes.items),
    'PLAN_BINDING'
  );
  const lookup = new Map();
  for (const v of votes.items) {
    check(
      exact(v, ['id', 'first', 'second', 'arbitration', 'ab', 'ba']) &&
        ids.has(v.id) &&
        !lookup.has(v.id) &&
        [v.first, v.second, v.arbitration, v.ab, v.ba].every(label),
      'INVALID_VOTE'
    );
    check(!v.arbitration || (v.first && v.second && v.first !== v.second), 'INVALID_ARBITRATION');
    lookup.set(v.id, v);
  }
  const rows = plan.items.map((x) => {
    const {
      first = null,
      second = null,
      arbitration = null,
      ab = null,
      ba = null
    } = lookup.get(x.id) ?? {};
    const reference = first === second ? first : arbitration;
    const stable = ab === ba ? ab : null;
    return {
      id: x.id,
      split: x.split,
      stratum: x.stratum,
      risk: x.risk,
      firstOrder: x.firstOrder,
      first,
      second,
      arbitration,
      reference,
      ab,
      ba,
      stable
    };
  });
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
