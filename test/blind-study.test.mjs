import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { blindSummary, policySha256 } from '../calibration/blind-study.mjs';
import { digest, hash } from '../pilot/freeze.mjs';
import { example } from '../calibration/example.mjs';
const policy = JSON.parse(
  readFileSync(new URL('../calibration/blind-study.json', import.meta.url))
);
function sample() {
  const { plan, votes } = example();
  plan.policySha256 = policySha256;
  plan.items = policy.items.map(([id, split, stratum, firstOrder]) => ({
    id,
    family: id,
    split,
    stratum,
    firstOrder,
    risk: 'high',
    answerSha256: hash('fixture-' + id),
    sourcesSha256: hash(id)
  }));
  votes.planSha256 = digest(plan);
  votes.items = plan.items.map(({ id }) => ({
    id,
    first: 'unsupported',
    second: 'unsupported',
    arbitration: null,
    ab: 'unsupported',
    ba: 'unsupported'
  }));
  const attestation = {
    planSha256: digest(plan),
    blindReviewAuthorized: true,
    independentHumans: true,
    scoresHidden: true,
    unseenHoldout: true,
    firstVotesSealed: true
  };
  return { plan, votes, attestation };
}
test('an empty study keeps the full denominator and produces no verdict or rate', () => {
  assert.equal(policySha256, '7e87d6e6f753c3b7b6993d47bbaceccbe117ce4d028f4a873abaf92dc4c27038');
  const r = blindSummary();
  assert.equal(r.holdout.reviewRequired, null);
  assert.equal(r.population, 'unobserved');
  assert.equal(r.development.planned, 2);
  assert.equal(r.holdout.missingOrIneligible, 6);
  assert.equal(r.holdout.falseClearance, null);
  assert.equal(r.holdout.estimate, 'not-estimable');
});
test('report a synthetic false clearance with Wilson bounds, separate disagreement and arbitration', () => {
  const c = sample();
  c.votes.items[2].ab = c.votes.items[2].ba = 'supported';
  c.votes.items[3].first = 'supported';
  c.votes.items[3].arbitration = 'unsupported';
  const r = blindSummary(c, digest(c.plan));
  assert.equal(r.population, 'synthetic-fixture');
  assert.equal(r.holdout.disagreements, 1);
  assert.equal(r.holdout.arbitrated, 1);
  assert.equal(r.holdout.falseClearance.numerator, 1);
  assert.equal(r.holdout.falseClearance.denominator, 6);
  assert.equal(r.holdout.falseClearance.wilson95.length, 2);
  assert.equal(r.holdout.reviewRequired, true);
  assert.equal(r.holdout.humanHuman.numerator, 5);
  assert.equal(r.holdout.judgeHuman.numerator, 5);
  assert.doesNotMatch(
    JSON.stringify(r),
    /fixture-r1|answerSha256|review-city|reviewers|arbitration"/
  );
});
test('keep missing originals, missing votes and unresolved disagreements separate', () => {
  const c = sample();
  c.plan.items.pop();
  c.votes.items.pop();
  c.votes.items.pop();
  c.votes.items[3].second = 'supported';
  c.votes.items[4].ab = c.votes.items[4].ba = 'supported';
  const pin = digest(c.plan);
  c.votes.planSha256 = pin;
  c.attestation.planSha256 = pin;
  const r = blindSummary(c, pin).holdout;
  assert.deepEqual(
    [r.planned, r.missingOrIneligible, r.missingHuman, r.unresolvedDisputes, r.resolved],
    [6, 1, 1, 1, 3]
  );
  assert.equal(r.reviewRequired, true);
  assert.equal(r.falseClearance, null);
  assert.equal(r.stableProblems, 3);
});
test('blindness, pinned policy, distinct people, split and independent samples are required', () => {
  for (const key of [
    'blindReviewAuthorized',
    'independentHumans',
    'scoresHidden',
    'unseenHoldout',
    'firstVotesSealed'
  ]) {
    const c = sample();
    c.attestation[key] = false;
    assert.throws(() => blindSummary(c, digest(c.plan)), /BLINDING/);
  }
  for (const change of [
    (p) => (p.reviewers[1] = p.reviewers[0]),
    (p) => (p.items[0].split = 'holdout'),
    (p) => (p.items[1].answerSha256 = p.items[0].answerSha256),
    (p) => (p.policySha256 = null)
  ]) {
    const c = sample();
    change(c.plan);
    const pin = digest(c.plan);
    c.votes.planSha256 = pin;
    c.attestation.planSha256 = pin;
    assert.throws(() => blindSummary(c, pin));
  }
  const c = sample();
  const pin = digest(c.plan);
  c.plan.judge.modelRevision = 'new';
  assert.throws(() => blindSummary(c, pin), /WRONG_FREEZE/);
});

test('confirmed human problems distinguish a missed risk, a deferral and incomplete order evidence', () => {
  const c = sample();
  // These two captures have the same number of eligible and confirmed cases, stable
  // problems, false clearances, missing orders and order disagreements overall.
  // Swap which of two cases has the missing order: only one is a confirmed problem.
  const [cleared, deferred, unstable, missing, notAProblem] = c.votes.items.slice(2);
  cleared.ab = cleared.ba = 'supported';
  deferred.ab = deferred.ba = 'indeterminate';
  unstable.ba = 'supported';
  missing.ba = null;
  notAProblem.first = notAProblem.second = 'supported';
  notAProblem.ba = 'supported';
  const first = blindSummary(c, digest(c.plan)).holdout;
  const expected = { flagged: 1, falseClearance: 1, deferred: 1, unstableOrder: 1, missingOrder: 1 };
  assert.deepEqual(first.confirmedProblemOutcomes, expected);
  assert.equal(Object.values(expected).reduce((a, b) => a + b, 0), first.confirmedProblems);
  assert.equal(first.falseClearance, null); // preserve the pre-registered minimum
  assert.equal(first.reviewRequired, true); // an observed false clearance still needs review
  [missing.ba, notAProblem.ba] = [notAProblem.ba, missing.ba];
  const second = blindSummary(c, digest(c.plan)).holdout;
  assert.equal(second.missingJudgeOrder, first.missingJudgeOrder);
  assert.equal(second.unstableJudge, first.unstableJudge);
  assert.equal(second.stableProblems, first.stableProblems);
  assert.deepEqual(second.confirmedProblemOutcomes, { ...expected, unstableOrder: 2, missingOrder: 0 });
  assert.equal(blindSummary().holdout.confirmedProblemOutcomes, null);
  c.votes.items = [];
  assert.deepEqual(blindSummary(c, digest(c.plan)).holdout.confirmedProblemOutcomes, {
    flagged: 0, falseClearance: 0, deferred: 0, unstableOrder: 0, missingOrder: 0
  });
});
