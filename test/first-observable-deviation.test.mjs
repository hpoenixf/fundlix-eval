import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digest } from '../pilot/freeze.mjs';
import {
  fixture,
  firstDeviation,
  freezeCandidate,
  replayOne,
  study
} from '../analysis/trace-study/study.mjs';

const result = study(fixture, { includeTraces: true });
const pair = (c, n) => result.pairs.find((p) => p.caseId === c && p.repeat === n);
test('the authored zero-model schedule and disjoint case, cutoff and rubric contract are frozen', () => {
  assert.equal(
    result.suiteSha256,
    '001db2c7a2dd1d6dd9662ff2b77de7112f72302828c736c0aa77633e81fae823'
  );
  assert.equal(
    result.planSha256,
    'f693f121c6f112b36d41eb61ef30897b6b88ec37025f68481391e578a01aed3a'
  );
  assert.deepEqual(study(), study());
  const p = structuredClone(fixture);
  p.cases.push({ ...p.cases[0], split: 'holdout' });
  assert.throws(() => study(p), /overlap/);
});
test('all six controlled failures have distinct observable first steps and actual downstream replay', () => {
  for (const [c, n, stage] of [
    ['sales', 1, 'retrieval'],
    ['sales', 2, 'context'],
    ['cash', 1, 'arguments'],
    ['cash', 2, 'execution'],
    ['debt', 1, 'answer'],
    ['cash', 3, 'judge']
  ]) {
    const r = pair(c, n);
    assert.equal(r.deviation.kind, 'observed');
    assert.equal(r.deviation.step, stage);
    assert.equal(r.replacement.result, 'corrected');
    assert.equal(r.replacement.originalSha256, r.candidateTrace);
    assert.notEqual(r.traces[0].runId, r.traces[1].runId);
    assert.equal(r.deviation.candidate.runId, r.traces[1].runId);
  }
  const wrongJudge = pair('cash', 3);
  assert.deepEqual(wrongJudge.traces[0].rawAnswer, wrongJudge.traces[1].rawAnswer);
});
test('planned denominator, repeat variability, lack of captured token usage and not-run are explicit', () => {
  assert.deepEqual(result.counts, {
    plannedPairs: 12,
    completedCandidates: 11,
    controlPassed: 12,
    pairedControlPassCandidateFail: 8,
    failed: 8,
    passed: 3,
    notRun: 1,
    unknownTokenUsageAmongCompleted: 11,
    unavailableAttribution: 1
  });
  assert.equal(result.byCase.sales.failed, 2);
  assert.equal(result.byCase.sales.passed, 1);
  assert.equal(pair('sales', 3).deviation.kind, 'no-observed-deviation');
  assert.equal(pair('debt', 2).deviation.kind, 'insufficient');
  assert.equal(pair('debt', 2).traces[1].verdict, 'pass');
  assert.equal(pair('debt', 3).traces[1].rawAnswer, null);
  assert.equal(pair('debt', 3).traces[1].events.length, 0);
});
test('single-step swap leaves captured inputs unchanged and an unrelated replacement cannot magically repair', () => {
  const [left, right] = pair('debt', 1).traces;
  const before = structuredClone(right);
  const c = fixture.cases.find((c) => c.caseId === 'debt');
  const swap = replayOne(fixture, c, 1, left, right, 'retrieval');
  assert.equal(swap.result, 'not-corrected');
  assert.equal(swap.after, 'fail');
  const rubberStamp = replayOne(fixture, c, 1, left, right, 'judge');
  assert.equal(rubberStamp.after, 'pass');
  assert.equal(rubberStamp.independentlyRescored, 'fail');
  assert.equal(rubberStamp.result, 'not-corrected');
  assert.throws(() => replayOne(fixture, c, 2, left, right, 'judge'), /replay identity/);
  assert.deepEqual(right, before);
  const hidden = pair('debt', 2).traces;
  assert.equal(replayOne(fixture, c, 2, ...hidden, 'judge').result, 'not-replayable');
});
test('even an identical-looking verdict cannot be paired across model, seed, budget, source, question, or repeat', () => {
  for (const key of [
    'modelVersion',
    'seed',
    'budget',
    'evidenceSha256',
    'rubricSha256',
    'promptSha256',
    'toolSnapshot',
    'repeat'
  ]) {
    const [left, right] = structuredClone(pair('sales', 1).traces);
    right.identity[key] = 'different';
    assert.throws(() => firstDeviation(left, right), /confounded pair/);
  }
  const [l, r] = structuredClone(pair('sales', 2).traces);
  r.events.at(-1).runId = l.runId;
  assert.throws(() => firstDeviation(l, r), /different run/);
  r.events.at(-1).runId = r.runId;
  r.rawAnswer.text += '!';
  assert.throws(() => firstDeviation(l, r), /raw answer changed/);
});
test('policy is picked from development only and held-out replay shows ineffective as well as effective changes', () => {
  assert.equal(result.policy.step, 'retrieval');
  const trial = result.heldOutIntervention.map((r) => r.trial.result);
  assert.deepEqual(trial, [
    'not-corrected',
    'not-replayable',
    'not-replayable',
    'corrected',
    'not-applicable',
    'not-corrected'
  ]);
  assert.throws(() => freezeCandidate([{ split: 'holdout' }]), /development rows only/);
  const p = structuredClone(fixture);
  p.cases.filter((c) => c.split === 'holdout').forEach((c) => c.repeats.fill('clean'));
  assert.equal(study(p).policy.sha256, result.policy.sha256);
  assert.notEqual(study(p).planSha256, result.planSha256);
  assert.equal(digest(result.pairs[0].traces[0]), result.pairs[0].controlTrace);
});
