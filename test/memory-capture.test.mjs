import { auditOrder } from '../analysis/order.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, hash } from '../pilot/freeze.mjs';
import { freezeCapture, gradeCapture } from '../memory/compare.mjs';

function fixture() {
  const controls = Object.fromEntries(['modelRevision', 'provider', 'tools', 'budget',
    'decoding', 'systemPrompt', 'harness'].map(k => [k + 'Sha256', hash(k)]));
  const plan = freezeCapture({ schema: 'fundlix-memory-config@1', studyId: 'test',
    population: 'synthetic-fixture', controls });
  const attempts = plan.tickets.filter(t => t.id === 'correction').map(t => {
    const { runId, mode, owner, day, promptSha256 } = t;
    const answer = mode === 'on' ? 'AB' : 'ABSTAIN';
    return { runId, mode, owner, day, promptSha256, controls: {...controls},
      retrieved: mode === 'on' ? ['a2'] : [], answer, answerSha256: hash(answer),
      status: 'completed', costMicrosUsd: null, latencyMs: 15 };
  });
  return [plan, {schema:'fundlix-memory-capture@1', planSha256:digest(plan), attempts}];
}
test('ten chronological pairs alternate the first arm with identical prompt and scope', () => {
  const [p, e] = fixture();
  assert.equal(new Set(p.tickets.map(t => t.runId)).size, 20);
  for (let i = 0; i < 20; i += 2) {
    const [a, b] = p.tickets.slice(i, i + 2);
    assert.equal(a.mode, i % 4 ? 'on' : 'off');
    assert.notEqual(a.mode, b.mode);
    for (const key of ['id', 'prompt', 'promptSha256', 'owner', 'day']) assert.equal(a[key], b[key]);
    if (i) assert.ok(p.tickets[i-1].day <= a.day);
  }
  const result = gradeCapture(p, e);
  assert.deepEqual(result.tally, {offWins:0, onWins:1, ties:0, unpaired:9});
  assert.equal(result.on.summary.accuracy.rate, 0.1);
  assert.equal(result.on.summary.correctWithRecall.rate, 1 / 7);
  assert.equal(result.on.summary.justifiedAbstention, null);
  assert.equal(result.on.summary.costMicrosUsd.total, null);
  assert.equal(result.on.rows.find(r => r.id === 'expired').correct, null);
});

test('unrecognized replies fail strict matching without asserting absence of leakage', () => {
  const [p, e] = fixture();
  const a = e.attempts.find(a => a.mode === 'on');
  a.answer = 'free text with a private detail';
  a.answerSha256 = hash(a.answer);
  const result = gradeCapture(p, e);
  assert.equal(result.on.summary.unclassified, 1);
  assert.equal(result.on.summary.foreignAnswer.rate, null);
  assert.equal(result.on.summary.accuracy.hits, 0);
  assert.doesNotMatch(JSON.stringify(result), /private detail/);
});

test('unavailable, failed and timed-out results cannot imply observed quality', () => {
  const [p, e] = fixture();
  for (const a of e.attempts) Object.assign(a, {
    status: a.mode === 'on' ? 'timeout' : 'failed', answer: null, answerSha256: null
  });
  const r = gradeCapture(p, e);
  assert.equal(r.on.summary.accuracy, null);
  assert.equal(r.on.summary.recall.hits, 1);
  assert.equal(r.on.rows.find(t => t.id === 'correction').status, 'timeout');
  assert.equal(r.off.rows.find(t => t.id === 'correction').status, 'failed');
  e.attempts = [];
  const empty = gradeCapture(p, e);
  assert.equal(empty.tally.unpaired, 10);
  assert.equal(empty.on.summary.recall, null);
  assert.equal(empty.on.summary.accuracy, null);
});

test('reject cross-mode, profile, clock, budget, model, original and ticket changes', () => {
  for (const mutate of [
    a => a.mode = 'off', a => a.owner = 'birch', a => a.day = '2026-02-02',
    a => a.controls.budgetSha256 = hash('larger'), a => a.controls.modelRevisionSha256 = hash('other'),
    a => a.answer += ' ', a => a.promptSha256 = hash('other'),
    (a, p) => p.config.population = 'operator-capture',
    (a, p, e) => e.attempts.push(a)
  ]) {
    const [p, e] = fixture();
    mutate(e.attempts.find(a => a.mode === 'on'), p, e);
    assert.throws(() => gradeCapture(p, e));
  }
});

test('full memory submission journal follows alternating arms even when answers arrive backwards', () => {
  const [p, e] = fixture();
  e.attempts = p.tickets.map(({ runId, mode, owner, day, promptSha256 }) => ({
    runId, mode, owner, day, promptSha256, controls: p.config.controls, retrieved: null,
    status: 'timeout', answer: null, answerSha256: null, latencyMs: 10, costMicrosUsd: null
  })).reverse();
  const runIds = p.tickets.map(t => t.runId);
  const journal = { schema: 'fundlix-submissions@1', planSha256: digest(p), runIds };
  assert.equal(auditOrder(p, e, journal).status, 'MATCH');
  assert.equal(gradeCapture(p, e).tally.unpaired, 10);
  runIds.push(runIds[0]);
  const repeated = auditOrder(p, e, journal);
  assert.equal(repeated.status, 'DEVIATION');
  assert.equal(repeated.repeated, 1);
  assert.equal(repeated.firstDeviation.reason, 'REPEATED_RUN');
  runIds.length = 1;
  const single = auditOrder(p, e, journal);
  assert.equal(single.status, 'UNKNOWN');
  assert.equal(single.withoutSubmission, 19);
  assert.throws(() => auditOrder(p, e, {...journal, raw:'secret'}), /JOURNAL_BINDING/);
  assert.throws(() => auditOrder(p, e, {...journal, planSha256: hash('stale')}), /JOURNAL_BINDING/);
  e.attempts[0].mode = 'on';
  e.attempts[0].promptSha256 = hash('wrong');
  assert.throws(() => auditOrder(p, e, journal), /MEMORY_RUN/);
});

function resourceCapture(rows) {
  const [plan, capture] = fixture();
  capture.attempts = rows.map(([id, mode, latencyMs, costMicrosUsd, status = 'completed']) => {
    const { runId, owner, day, promptSha256, controls = plan.config.controls } =
      plan.tickets.find(t => t.id === id && t.mode === mode);
    const answer = status === 'completed' ? 'ABSTAIN' : null;
    return { runId, mode, owner, day, promptSha256, controls, status, retrieved: null,
      answer, answerSha256: answer === null ? null : hash(answer), latencyMs, costMicrosUsd };
  }).reverse();
  return gradeCapture(plan, capture);
}

test('memory resource differences join the same completed tickets, not each arm’s median', () => {
  const report = resourceCapture([
    ['before','off',1,10], ['before','on',49,3],
    ['changed','on',101,0], ['changed','off',100,0],
    ['correction','off',50,null], ['correction','on',2,4],
    ['expired','off',200,15,'timeout'], ['expired','on',1,99]
  ]);
  const r = report.pairedResources;
  assert.deepEqual(r, {direction:'on-minus-off', planned:10, completedPairs:3,
    latencyMs:{observedPairs:3, p50Delta:1}, costMicrosUsd:{observedPairs:2, sumDelta:-7}});
  assert.equal(report.off.summary.costMicrosUsd.observed, 3); // timeout charge remains in the arm
  assert.deepEqual(report.tally, {offWins:0,onWins:0,ties:3,unpaired:7});
});

test('no matched measurement is unknown, while measured zero remains a real delta', () => {
  const none = resourceCapture([
    ['before','off',1,10], ['before','on',null,null],
    ['correction','off',null,null], ['correction','on',1,10],
    ['absent','off',80,30,'failed'], ['absent','on',40,50]
  ]).pairedResources;
  assert.deepEqual(none, {direction:'on-minus-off',planned:10,completedPairs:2,
    latencyMs:{observedPairs:0,p50Delta:null},costMicrosUsd:{observedPairs:0,sumDelta:null}});
  const zero = resourceCapture([['before','off',0,0],['before','on',0,0]]).pairedResources;
  assert.deepEqual(zero.latencyMs, {observedPairs:1,p50Delta:0});
  assert.deepEqual(zero.costMicrosUsd, {observedPairs:1,sumDelta:0});
});

test('separate contaminated or unobserved memory baselines from observed OFF/ON pairs', () => {
  const [p, e] = fixture();
  const observations = [
    // OFF retrieves the correct answer despite being disabled; a raw OFF win is not a clean comparison.
    ['before', ['a1'], 'AA', [], 'ABSTAIN', 'off-retrieved'],
    // An observed empty or wrong ON result is a real treatment outcome, not an exclusion.
    ['correction', [], 'ABSTAIN', [], 'AB', 'eligible'],
    ['superseded', [], 'table', ['b2'], 'text', 'eligible'],
    ['scoped', [], 'blue', [], 'blue', 'eligible'],
    ['expired', null, 'ABSTAIN', [], 'ABSTAIN', 'retrieval-unknown'],
    ['ambiguous', [], 'ABSTAIN', null, 'ABSTAIN', 'retrieval-unknown'],
    ['absent', ['b2'], 'ABSTAIN', null, 'ABSTAIN', 'off-retrieved'],
    ['isolation', ['a2'], 'AB', null, null, 'unpaired']
  ];
  e.attempts = observations.flatMap(([id, offIds, offAnswer, onIds, onAnswer]) =>
    p.tickets.filter(t => t.id === id).map(({runId, mode, owner, day, promptSha256}) => {
      const [retrieved, answer] = mode === 'off' ? [offIds, offAnswer] : [onIds, onAnswer];
      return {runId, mode, owner, day, promptSha256, controls:p.config.controls, retrieved, answer,
        status:answer === null ? 'timeout' : 'completed', answerSha256:answer === null ? null : hash(answer),
        latencyMs:null, costMicrosUsd:null};
    })).reverse();
  const report = gradeCapture(p, e);
  assert.deepEqual(report.tally, {offWins:2, onWins:1, ties:4, unpaired:3});
  const audit = report.pairedRetrievalAudit;
  assert.deepEqual(audit, {planned:10, eligible:3, unpaired:3, offRetrieved:2, retrievalUnknown:2,
    eligibleTally:{offWins:1,onWins:1,ties:1},
    rows:report.off.rows.map(({id}) => ({id, status:observations.find(([key]) => key === id)?.at(-1) ?? 'unpaired'}))});
  assert.equal(audit.planned, audit.eligible + audit.unpaired + audit.offRetrieved + audit.retrievalUnknown);
  assert.equal(audit.eligible, Object.values(audit.eligibleTally).reduce((a,b) => a+b, 0));
  e.attempts = [];
  const missing = gradeCapture(p, e).pairedRetrievalAudit;
  assert.deepEqual([missing.planned, missing.eligible, missing.unpaired], [10, 0, 10]);
});
