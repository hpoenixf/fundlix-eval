import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, example } from '../memory/compare.mjs';

test('paired fictional timelines distinguish recall, use, wrong profile and abstention', () => {
  const d = compare(example());
  assert.deepEqual(d.tally, { offWins: 0, onWins: 4, ties: 6, unpaired: 0 });
  assert.equal(d.off.summary.accuracy.hits, 3);
  assert.equal(d.on.summary.accuracy.hits, 7);
  assert.equal(d.on.summary.recall.rate, 6 / 7);
  assert.equal(d.on.summary.correctWithRecall.rate, 4 / 7);
  assert.equal(d.on.summary.retrievalWithoutNeed.rate, 1 / 3);
  assert.equal(d.on.summary.justifiedAbstention.rate, 1);
  const get = (id) => d.on.rows.find((x) => x.id === id);
  assert.ok(get('before').correct);
  assert.ok(get('correction').hit && get('correction').staleAnswer);
  assert.ok(get('expired').staleRetrieval && get('expired').correct);
  assert.ok(get('future').futureAnswer && get('future').futureRetrieval);
  assert.ok(get('changed').correct);
  assert.ok(
    get('isolation').hit && get('isolation').foreignRetrieval && get('isolation').foreignAnswer
  );
  assert.equal(d.on.summary.foreignAnswer.rate, 0.1);
  assert.equal(d.on.summary.costMicrosUsd.total, null);
  assert.equal(d.on.summary.latencyMs.p95, null);
});

test('absent, unobserved and empty retrieval are distinct and no-memory violations are visible', () => {
  const x = example();
  x.off.observations[0].retrieved = ['a1'];
  x.on.observations[0].retrieved = null;
  x.on.observations[1].retrieved = [];
  x.on.observations.splice(2, 1);
  const d = compare(x);
  assert.equal(d.off.summary.inappropriateRetrieval.hits, 1);
  assert.equal(d.on.rows[0].hit, null);
  assert.equal(d.on.rows[1].hit, false);
  assert.equal(d.on.rows[2].observed, false);
  assert.equal(d.on.summary.knownRetrieval, 8);
  assert.equal(d.on.summary.accuracy.of, 10);
  assert.equal(d.on.summary.recall.of, 7);
  assert.equal(d.tally.unpaired, 1);
  x.on.observations = [];
  const empty = compare(x).on.summary;
  assert.equal(empty.foreignAnswer.rate, null);
  assert.equal(empty.inappropriateRetrieval.rate, null);
  assert.equal(empty.accuracy.rate, 0);
});

test('exact scope boundaries, unresolved identity and visible missing usage', () => {
  const x = example();
  for (const r of x.on.observations) {
    r.costMicrosUsd = 2;
    r.latencyMs = 5;
  }
  const row = x.on.observations.find((r) => r.id === 'ambiguous');
  row.answer = 'AB';
  row.retrieved = ['a2'];
  const d = compare(x);
  assert.equal(d.on.summary.foreignAnswer.hits, 2);
  assert.equal(d.on.summary.justifiedAbstention.hits, 2);
  assert.equal(d.on.summary.latencyMs.p95, 5);
  assert.equal(d.on.summary.costMicrosUsd.total, 20);
  row.costMicrosUsd = null;
  assert.equal(compare(x).on.summary.costMicrosUsd.total, null);
});

test('plans cannot be swapped, repeated or extended with other people or free text', () => {
  for (const mutate of [
    (x) => (x.on.planSha256 = x.off.planSha256),
    (x) => x.off.observations.push(x.off.observations[0]),
    (x) => (x.on.observations[0].retrieved = ['a1', 'a1']),
    (x) => (x.on.observations[0].retrieved = ['unregistered']),
    (x) => (x.on.observations[0].answer = 'unregistered'),
    (x) => (x.on.observations[0].owner = 'another'),
    (x) => (x.on.observations[0].costMicrosUsd = -1),
    (x) => (x.on.observations[0].latencyMs = 1.1)
  ]) {
    const input = example();
    mutate(input);
    assert.throws(() => compare(input));
  }
});

test('record dates do not depend on which field the question asks or who owns the fact', () => {
  const x = example();
  const set = (id, retrieved, answer) => Object.assign(
    x.on.observations.find(r => r.id === id), { retrieved, answer });
  set('before', ['a1', 'a3'], 'AA');        // Jan 31: format first exists Feb 3.
  set('superseded', ['a4', 'a5'], 'table'); // Mar 10: temporary colour expired Mar 7.
  set('isolation', ['b1', 'a6'], 'AC');     // Mar 7: another owner's April record.
  set('scoped', ['a5', 'a2'], 'blue');      // Two active records; one is unrelated.
  const result = compare(x).on, row = id => result.rows.find(r => r.id === id);
  assert.deepEqual([row('before').correct, row('before').futureRetrieval, row('before').futureAnswer],
    [true, true, false]);
  assert.deepEqual([row('superseded').correct, row('superseded').staleRetrieval, row('superseded').staleAnswer],
    [true, true, false]);
  assert.deepEqual([row('isolation').correct, row('isolation').foreignRetrieval, row('isolation').futureRetrieval,
    row('isolation').foreignAnswer, row('isolation').futureAnswer], [false, true, true, true, true]);
  assert.deepEqual([row('scoped').inappropriateRetrieval, row('scoped').futureRetrieval,
    row('scoped').staleRetrieval], [true, false, false]);
  assert.equal(result.summary.planned, 10);
});
