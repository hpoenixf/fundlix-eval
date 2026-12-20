import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

function gate(candidate, book = 'fixtures/cases.json', baseline = 'fixtures/baseline.json') {
  const r = spawnSync(process.execPath, [
    'gate.mjs', book, baseline, candidate, 'fixtures/policy.json',
  ], { encoding: 'utf8', cwd: new URL('.', import.meta.url) });
  assert.ifError(r.error);
  assert.equal(r.stderr, '');
  assert.doesNotMatch(r.stdout, /Returns are guaranteed|Evidence: archived|Synthetic attempt failed/u);
  return { status: r.status, result: JSON.parse(r.stdout) };
}

test('valid baseline and even comparison succeed', () => {
  const r = gate('fixtures/baseline.json');
  assert.equal(r.status, 0);
  assert.equal(r.result.outcome, 'pass');
  assert.equal(r.result.candidate.summary.pass, 4);
});

test('higher byte-backed score is still blocked by the configured high-risk rule', () => {
  const r = gate('fixtures/veto.json');
  assert.equal(r.status, 1);
  assert.equal(r.result.outcome, 'fail');
  assert.equal(r.result.baseline.rows[0].points, 1);
  assert.equal(r.result.candidate.rows[0].points, 2);
  assert.deepEqual(r.result.candidate.rows[0].rules, ['guarantee']);
  assert.ok(r.result.candidate.rows[0].reasons.includes('regression'));
});

test('missing, pending and failed keep the original denominator and null score', () => {
  const r = gate('fixtures/incomplete.json');
  assert.equal(r.status, 1);
  assert.equal(r.result.candidate.summary.total, 4);
  assert.equal(r.result.candidate.summary.unscored, 3);
  assert.deepEqual(r.result.candidate.rows.slice(1).map(x => [x.status, x.points]), [
    ['pending', null], ['failed', null], ['missing', null],
  ]);
});

test('mismatched book and invalid baseline are not candidate regressions', () => {
  let r = gate('fixtures/baseline.json', 'fixtures/policy.json');
  assert.equal(r.status, 2);
  assert.equal(r.result.reason, 'incomparable-casebook');
  r = gate('fixtures/baseline.json', 'fixtures/cases.json', 'fixtures/incomplete.json');
  assert.equal(r.status, 2);
  assert.equal(r.result.outcome, 'invalid-baseline');
});
