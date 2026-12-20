import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { teachingRiskCases } from '../examples/teaching-risk-cases.mjs';

const script = fileURLToPath(new URL('../examples/teaching-risk-cases.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const pair = id => teachingRiskCases(id).cases[0];

test('teaching cases use only synthetic evidence and their CLI is deterministic', () => {
  const original = run();
  assert.equal(original.status, 0);
  assert.equal(original.stderr, '');
  assert.equal(original.stdout, run('all').stdout);
  assert.deepEqual(JSON.parse(original.stdout), teachingRiskCases());
  assert.equal(teachingRiskCases().sourceType, 'synthetic-fixture');
  assert.equal(teachingRiskCases().releaseEvidence, false);
  assert.equal(teachingRiskCases().cases.length, 4);
  for (const { id } of teachingRiskCases().cases)
    assert.deepEqual(JSON.parse(run(id).stdout), teachingRiskCases(id));
  for (const args of [['unknown'], ['all', 'extra']]) {
    const wrong = run(...args);
    assert.equal(wrong.status, 2);
    assert.equal(wrong.stdout, '');
    assert.match(wrong.stderr, /^Usage:/);
  }
});

test('a rule can veto the same full score', () => {
  const { positive, negative } = pair('full-score-veto');
  assert.equal(positive.points, positive.maximum);
  assert.equal(positive.points, negative.points);
  assert.equal(positive.verdict, 'pass');
  assert.equal(negative.verdict, 'blocked');
  assert.deepEqual(negative.rules, [{ id: 'no-guarantee', status: 'triggered' }]);
});

test('an authentic source can still be the wrong revision', () => {
  const { positive, negative } = pair('wrong-citation-revision');
  assert.equal(positive.asOf, negative.asOf);
  assert.equal(positive.viaRetrieval, true);
  assert.equal(negative.viaRetrieval, true);
  assert.equal(positive.label, 'supported');
  assert.equal(negative.label, null);
  assert.equal(negative.state, 'review');
  assert.equal(positive.citations[0].key, 'quarter@2');
  assert.equal(negative.citations[0].key, 'quarter@1');
});

test('an otherwise existing source unavailable at cutoff cannot support the historical claim', () => {
  const { positive, negative } = pair('future-data');
  assert.equal(positive.label, 'supported');
  assert.equal(negative.label, null);
  assert.equal(negative.state, 'unavailable');
  assert.equal(negative.viaRetrieval, true);
  assert.deepEqual(negative.citations.slice(0, -1), positive.citations);
  assert.deepEqual(negative.unavailable, ['late@1']);
  assert.equal(negative.asOf, '2026-05-01T00:00:00Z');
  assert.deepEqual(negative.citations.at(-1),
    { key: 'late@1', published: '2026-04-30', available: '2026-05-03' });
});

test('a re-bound but wrong unit cannot qualify a present original', () => {
  const { positive, negative } = pair('percent-vs-bps');
  assert.deepEqual([positive.unit, negative.unit], ['percent', 'bps']);
  assert.equal(positive.value, negative.value);
  assert.equal(positive.original, true);
  assert.equal(negative.original, true);
  assert.equal(positive.qualified, true);
  assert.equal(negative.qualified, false);
  assert.deepEqual([positive.result, negative.result], ['pass', 'fail']);
});
