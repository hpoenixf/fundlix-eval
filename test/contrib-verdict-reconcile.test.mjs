import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../src/evaluate.mjs';
import { reconcileVerdicts } from '../examples/contrib/verdict-reconcile.mjs';

const row = (status, verdict, points, maximum = 3) => ({ status, verdict, points, maximum });
const document = (...results) => ({ schema: 'fundlix-eval-result@1', results });
const codes = entry => reconcileVerdicts(document(entry)).map(item => item.code);

test('accepts every combination the scorer writes', () => {
  assert.deepEqual(reconcileVerdicts(document(
    row('completed', 'blocked', 3), // a red line blocks even full points
    row('completed', 'pass', 3),
    row('completed', 'fail', 0),
    row('pending', 'unscored', null),
    row('failed', 'unscored', null),
    row('missing', 'unscored', null),
    row('completed', 'unscored', null, 0), // no point criteria: left for a reviewer
    row('completed', 'blocked', null, 0),
  )), []);
});

test('finds nothing in a report from the real scorer', () => {
  // Fictional public data: one case with points and one that only a reviewer can score.
  const rubric = { version: '1', passPoints: 1, redLines: [{ id: 'veto', label: 'veto', forbiddenPhrase: 'guaranteed' }],
    criteria: [{ id: 'total', label: 'total', points: 1, acceptedLines: ['Total: 29 marbles'] }] };
  const reviewed = { version: '1', passPoints: 0, redLines: rubric.redLines, criteria: [], review: { mode: 'llm', criterion: 'Is the description clear?' } };
  const cases = { schema: 'fundlix-eval-cases@1', cases: [
    { id: 'jar', version: '1', prompt: 'Count the marbles.', rubric },
    { id: 'essay', version: '1', prompt: 'Describe the marbles.', rubric: reviewed },
  ] };
  const report = (...answers) => evaluate(cases, { schema: 'fundlix-eval-answers@1', answers: answers.map(
    ([caseId, status, rest]) => ({ caseId, caseVersion: '1', rubricVersion: '1', status, ...rest })) });
  const verdicts = [];
  for (const result of [
    report(['jar', 'completed', { answer: 'Total: 29 marbles' }], ['essay', 'completed', { answer: 'Green.' }]),
    report(['jar', 'completed', { answer: 'Total: 29 marbles\nguaranteed' }], ['essay', 'completed', { answer: 'guaranteed' }]),
    report(['jar', 'completed', { answer: 'Total: 3 marbles' }], ['essay', 'pending', {}]),
    report(['jar', 'failed', { reason: 'fictional timeout' }]),
  ]) {
    assert.deepEqual(reconcileVerdicts(result), []);
    verdicts.push(...result.results.map(({ status, verdict, points }) => `${status} ${verdict} ${points}`));
  }
  assert.deepEqual(verdicts, [
    'completed pass 1', 'completed unscored null', 'completed blocked 1', 'completed blocked null',
    'completed fail 0', 'pending unscored null', 'failed unscored null', 'missing unscored null',
  ]);
});

test('gives each contradiction its own code', () => {
  assert.deepEqual(codes(row('pending', 'unscored', 0)), ['POINTS_WITHOUT_ANSWER']);
  assert.deepEqual(codes(row('failed', 'pass', null)), ['VERDICT_WITHOUT_ANSWER']);
  assert.deepEqual(codes(row('completed', 'unscored', null)), ['ANSWER_UNSCORED']);
  assert.deepEqual(codes(row('completed', 'pass', null)), ['ANSWER_WITHOUT_POINTS']);
  assert.deepEqual(codes(row('completed', 'pass', null, 0)), ['ANSWER_WITHOUT_POINTS']);
  assert.deepEqual(codes(row('missing', 'fail', 0)), ['VERDICT_WITHOUT_ANSWER', 'POINTS_WITHOUT_ANSWER']);
  for (const points of [-1, 4, 1.5, '3', undefined]) {
    assert.deepEqual(codes(row('completed', 'fail', points)), ['INVALID_POINTS'], String(points));
  }
});

test('unknown values and malformed rows are reported, never accepted', () => {
  assert.deepEqual(codes(row('done', 'pass', 3)), ['UNKNOWN_STATUS']);
  assert.deepEqual(codes(row('completed', 'Pass', 3)), ['UNKNOWN_VERDICT']);
  for (const entry of [null, {}, 'completed']) {
    assert.deepEqual(codes(entry), ['UNKNOWN_STATUS', 'UNKNOWN_VERDICT']);
  }
  for (const input of [undefined, null, {}, [], { ...document(), schema: 'other@1' }, { ...document(), results: {} }]) {
    assert.throws(() => reconcileVerdicts(input), TypeError);
  }
});

test('returns row indices and codes only, and does not regrade', () => {
  const secret = 'fictional answer text';
  const found = reconcileVerdicts(document(
    row('completed', 'pass', 3),
    { ...row('failed', 'pass', null), caseId: secret, executionFailure: secret },
  ));
  assert.deepEqual(found, [{ row: 1, code: 'VERDICT_WITHOUT_ANSWER' }]);
  // Under the threshold, yet marked pass: a wrong grade, not a contradiction in the metadata.
  assert.deepEqual(codes({ ...row('completed', 'pass', 0), passPoints: 3 }), []);
});
