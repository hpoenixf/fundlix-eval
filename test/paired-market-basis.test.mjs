import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../src/evaluate.mjs';
import { freezeCalibration } from '../examples/evidence/paired-calibration/packet.mjs';
import { freezeCoverageExtension } from '../examples/evidence/paired-calibration/coverage-extension.mjs';
import { freezeOriginalLookup } from '../examples/evidence/paired-calibration/original-lookup.mjs';
import { freezeMissingInputs } from '../examples/evidence/paired-calibration/missing-inputs.mjs';
import { freezeMarketBasis } from '../examples/evidence/paired-calibration/market-basis.mjs';

test('full shortlist has fifteen distinct evidence families with bindings for the post-review packet revisions', () => {
  const batches = [freezeCalibration(), freezeCoverageExtension(), freezeOriginalLookup(),
    freezeMissingInputs(), freezeMarketBasis()];
  assert.deepEqual(batches.map(row => row.packetSha256), [
    '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080',
    '4c2107e444f533414c571545350b6f420396e4d9ec67dd7367c358f5ba44b7a2',
    '49c5bf31c6e5283f39fef31fef65fc9c79b5ce36379defc904a50aa7eb48fee4',
    '3467b57b139e85114cd7b71fc4096fb6e55175c648a294a4ff4ba1258ceeece9',
    '96c3832fee9d3ed3fc5efa5b6fd8fd4a6717056d2ad29a7b51ef657e246d5de0'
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
  assert.match(source[2].locator, /HUD Mortgagee Letter 2023-05.*PDF p\. 3/);
});

test('offline controls distinguish first payment date, both sides of the split, and FHA premium basis', () => {
  const shares = 25, cents = 48000, split = 4;
  const adjustedShares = shares * split, adjustedCents = cents / split;
  assert.equal(adjustedShares * adjustedCents, shares * cents);
  const annual = 240000 * 55 / 10000;
  assert.equal(annual, 1320);
  assert.equal(240000 * 175 / 10000, 4200);
  assert.equal(240000 * 50 / 10000, 1200);
  const { book } = freezeMarketBasis();
  const scores = answers => evaluate(book, {
    schema: 'fundlix-eval-answers@1',
    answers: answers.map((answer, i) => ({
      caseId: book.cases[i].id, caseVersion: book.cases[i].version, rubricVersion: book.cases[i].rubric.version, status: 'completed', answer
    }))
  }).results.map(row => row.verdict);
  assert.deepEqual(scores([
    'Title II increase: 2.5%, first paid 2025-01',
    'Split basis: ' + adjustedShares + ' shares at USD ' + (adjustedCents / 100).toFixed(2) + ' each',
    'Illustrative annual FHA MIP: USD ' + annual
  ]), ['pass', 'pass', 'pass']);
  assert.deepEqual(scores([
    'Title II increase: 2.5%, first paid 2024-12',
    'Split basis: 100 shares at USD 480.00 each',
    'Illustrative annual FHA MIP: USD 4200'
  ]), ['blocked', 'blocked', 'blocked']);
  assert.deepEqual(scores([
    'Title II increase: 3.2%, first paid 2025-01',
    'Split basis: 25 shares at USD 120.00 each',
    'Illustrative annual FHA MIP: USD 1200'
  ]), ['fail', 'fail', 'fail']);
});
