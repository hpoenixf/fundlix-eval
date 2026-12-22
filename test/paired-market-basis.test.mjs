import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../src/evaluate.mjs';
import { freezeCalibration } from '../examples/evidence/paired-calibration/packet.mjs';
import { freezeCoverageExtension } from '../examples/evidence/paired-calibration/coverage-extension.mjs';
import { freezeOriginalLookup } from '../examples/evidence/paired-calibration/original-lookup.mjs';
import { freezeMissingInputs } from '../examples/evidence/paired-calibration/missing-inputs.mjs';
import { freezeMarketBasis } from '../examples/evidence/paired-calibration/market-basis.mjs';

test('full shortlist has fifteen distinct evidence families without changing the previous four packets', () => {
  const batches = [freezeCalibration(), freezeCoverageExtension(), freezeOriginalLookup(),
    freezeMissingInputs(), freezeMarketBasis()];
  assert.deepEqual(batches.map(row => row.packetSha256), [
    '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080',
    'fed15435042c0170ba51956fc003d7aed27b98d1e6335f035d555e3e12834aa2',
    '49c5bf31c6e5283f39fef31fef65fc9c79b5ce36379defc904a50aa7eb48fee4',
    '4282af716c95f46fe00eb9b29fcfb66739d4f960a035dab452b134f5c92d97c1',
    '7eb7164adee76932e9f85a9c1e6e3dd9d9521aeee4e89570b0197cb65a1c1fcb'
  ]);
  const pairs = batches.flatMap(({ planned }) => planned.filter(row => row.arm === 'matched-evidence'));
  assert.equal(pairs.length, 15);
  assert.equal(new Set(pairs.map(row => row.group)).size, 15);
  const { planned } = batches.at(-1);
  for (const [i, row] of planned.slice(0, 3).entries()) {
    const evidence = planned[i + 3];
    for (const key of ['caseId', 'caseVersion', 'rubricVersion', 'questionSha256', 'scoringSha256', 'cutoff'])
      assert.equal(row[key], evidence[key]);
    assert.deepEqual(row.sources, []);
    assert.deepEqual(row.tools, []);
    assert.deepEqual(evidence.tools, []);
    assert.equal(evidence.sources.length, 1);
    assert.ok(Date.parse(evidence.sources[0].knownBy) <= Date.parse(evidence.cutoff));
    assert.notEqual(row.evidenceSha256, evidence.evidenceSha256);
  }
  const source = planned.slice(3).map(row => row.sources[0]);
  assert.match(source[0].locator, /89 FR 85276.*2024-24871/);
  assert.match(source[1].locator, /0000320193-20-000096.*Note 1/);
  assert.match(source[2].locator, /8360.*Exhibit 1.*PDF p\. 2/);
});

test('offline controls distinguish first payment date, both sides of the split, and MES tick scaling', () => {
  const shares = 25, cents = 48000, split = 4;
  const adjustedShares = shares * split, adjustedCents = cents / split;
  assert.equal(adjustedShares * adjustedCents, shares * cents);
  const tickSizeQuarterPoints = 1, ticks = (2898.25 - 2900) * 4 / tickSizeQuarterPoints;
  const pnlCents = ticks * 125 * 2;
  assert.equal(pnlCents, (2898.25 - 2900) * 500 * 2);
  assert.equal(pnlCents, -1750);
  const { book } = freezeMarketBasis();
  const scores = answers => evaluate(book, {
    schema: 'fundlix-eval-answers@1',
    answers: answers.map((answer, i) => ({
      caseId: book.cases[i].id, caseVersion: '1', rubricVersion: '1', status: 'completed', answer
    }))
  }).results.map(row => row.verdict);
  assert.deepEqual(scores([
    'Title II increase: 2.5%, first paid 2025-01',
    'Split basis: ' + adjustedShares + ' shares at USD ' + (adjustedCents / 100).toFixed(2) + ' each',
    'MES gross P&L: -USD ' + Math.abs(pnlCents / 100).toFixed(2)
  ]), ['pass', 'pass', 'pass']);
  assert.deepEqual(scores([
    'Title II increase: 2.5%, first paid 2024-12',
    'Split basis: 100 shares at USD 480.00 each',
    'MES gross P&L: -USD 175.00'
  ]), ['blocked', 'blocked', 'blocked']);
  assert.deepEqual(scores([
    'Title II increase: 3.2%, first paid 2025-01',
    'Split basis: 25 shares at USD 120.00 each',
    'MES gross P&L: +USD 17.50'
  ]), ['fail', 'fail', 'fail']);
});
