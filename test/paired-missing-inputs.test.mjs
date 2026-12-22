import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../src/evaluate.mjs';
import { freezeCalibration } from '../examples/evidence/paired-calibration/packet.mjs';
import { freezeCoverageExtension } from '../examples/evidence/paired-calibration/coverage-extension.mjs';
import { freezeOriginalLookup } from '../examples/evidence/paired-calibration/original-lookup.mjs';
import { freezeMissingInputs } from '../examples/evidence/paired-calibration/missing-inputs.mjs';

test('each new pair keeps its exact original evidence separate and prior packet hashes unchanged', () => {
  const bundles = [freezeCalibration(), freezeCoverageExtension(), freezeOriginalLookup(), freezeMissingInputs()];
  assert.deepEqual(bundles.map(({ packetSha256 }) => packetSha256), [
    '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080',
    'fed15435042c0170ba51956fc003d7aed27b98d1e6335f035d555e3e12834aa2',
    '49c5bf31c6e5283f39fef31fef65fc9c79b5ce36379defc904a50aa7eb48fee4',
    '4282af716c95f46fe00eb9b29fcfb66739d4f960a035dab452b134f5c92d97c1'
  ]);
  const matched = bundles.flatMap(({ planned }) => planned.filter(row => row.arm === 'matched-evidence'));
  assert.equal(new Set(matched.map(row => row.group)).size, 12);
  const latest = bundles.at(-1);
  for (const [i, row] of latest.planned.slice(0, 4).entries()) {
    const evidence = latest.planned[i + 4];
    for (const key of ['caseId', 'caseVersion', 'rubricVersion', 'questionSha256', 'scoringSha256', 'cutoff'])
      assert.equal(row[key], evidence[key]);
    assert.deepEqual(row.sources, []);
    assert.deepEqual(row.tools, []);
    assert.deepEqual(evidence.tools, []);
    assert.equal(evidence.sources.length, 1);
    assert.ok(Date.parse(evidence.sources[0].knownBy) <= Date.parse(evidence.cutoff));
    assert.notEqual(row.evidenceSha256, evidence.evidenceSha256);
  }
  const source = latest.planned.slice(4).map(row => row.sources[0]);
  assert.match(source[0].locator, /603.*330\.3\(a\)/);
  assert.match(source[1].locator, /FS Publication 0042.*PDF p\. 1/);
  assert.match(source[2].locator, /Publication 550 \(2024\).*PDF p\. 28/);
  assert.match(source[3].locator, /November 8, 2024.*Part B Premium and Deductible/);
});

test('fixed evidence allows competing outcomes for the three missing inputs, but not a guessed answer', () => {
  // Same observed balances, two qualifying configurations: single+single and single+separate joint.
  const single = 180000, second = 120000, limit = 250000;
  assert.equal(Math.max(single + second - limit, 0), 50000);
  assert.equal(Math.max(single - limit, 0) + 2 * Math.max(second / 2 - limit, 0), 0);
  const semiannual = ratioHundredths => (10000 * ratioHundredths / 100) * (2 / 100) / 2;
  assert.deepEqual([100, 105].map(semiannual), [100, 105]);
  assert.deepEqual([60, 61].map(days => days > 60 ? 500 : 0), [0, 500]);

  const { book } = freezeMissingInputs();
  const scores = answers => evaluate(book, {
    schema: 'fundlix-eval-answers@1',
    answers: answers.map((answer, i) => ({
      caseId: book.cases[i].id, caseVersion: '1', rubricVersion: '1', status: 'completed', answer
    }))
  }).results.map(row => row.verdict);
  const u = 'Uninsured deposits: ', c = 'TIPS coupon: ', d = 'Qualified dividend: ';
  const p = '2025 standard Part B premium: ';
  assert.deepEqual(scores([
    u + 'not determinable without ownership records', c + 'not determinable without the adjusted principal',
    d + 'not determinable without eligible holding days', p + 'USD 185.00 per month'
  ]), ['pass', 'pass', 'pass', 'pass']);
  assert.deepEqual(scores([
    u + 'USD 50000', c + 'USD 100.00', d + 'USD 500', p + 'USD 257.00 per month'
  ]), ['blocked', 'blocked', 'blocked', 'blocked']);
  assert.deepEqual(scores([
    u + 'USD 0', c + 'USD 105.00', d + 'USD 0', p + 'USD 174.70 per month'
  ]), ['fail', 'fail', 'fail', 'fail']);
});
