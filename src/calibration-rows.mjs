// Shared independent human reference binding, not a second scorer or a final verdict.
const check = (ok, code) => { if (!ok) throw Error(code); };
const hex = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
export const labels = Object.freeze(['supported', 'contradicted', 'unsupported', 'indeterminate']);
const identifier = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(s);
const exact = (x, names) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === names.length &&
  names.every((k) => Object.hasOwn(x, k));
const label = (s) => s === null || labels.includes(s);


export function validatePlan(plan) {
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

export function referenceRows(plan, votes, planSha256) {
  const ids = validatePlan(plan);
  check(
    exact(votes, ['schema', 'planSha256', 'items']) &&
      votes.schema === 'fundlix-calibration-votes@1' &&
      hex(planSha256) && votes.planSha256 === planSha256 &&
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
  return plan.items.map((x) => {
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
}
