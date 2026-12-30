import assert from 'node:assert/strict';
import test from 'node:test';
import { coverageByStratum } from '../examples/contrib/coverage-by-stratum.mjs';

const selection = {
  schema: 'fundlix-eval-frozen-selection@1',
  strata: [
    { id: 'fruit', count: 2, candidates: ['lime', 'pear', 'fig'], selected: ['pear', 'fig'] },
    { id: 'plants', count: 2, candidates: ['oak', 'fern'], selected: ['oak', 'fern'] },
  ],
};
const rows = [
  { caseId: 'fern', verdict: 'blocked' },
  { caseId: 'fig', verdict: 'unscored' },
  { caseId: 'oak', verdict: 'fail' },
  { caseId: 'pear', verdict: 'pass' },
];
const report = results => ({ schema: 'fundlix-eval-result@1', results });

test('uses selected cases as the denominator and joins scores by ID without changing inputs', () => {
  const inputs = [selection, report(rows)];
  const before = structuredClone(inputs);
  assert.deepEqual(coverageByStratum(...inputs), [
    { id: 'fruit', candidates: 3, planned: 2, graded: 1 },
    { id: 'plants', candidates: 2, planned: 2, graded: 2 },
  ]);
  assert.deepEqual(inputs, before);
});

test('an unscored case still needs a result row', () => {
  assert.throws(() => coverageByStratum(selection, report(rows.filter(r => r.caseId !== 'fig'))), /missing/);
});

test('rejects replacement rows even when the total number of results matches', () => {
  for (const caseId of ['lime', 'foreign', 'fern']) {
    const results = [...rows.slice(0, -1), { caseId, verdict: 'pass' }];
    assert.throws(() => coverageByStratum(selection, report(results)), /foreign or repeated/);
  }
});

test('a missing verdict cannot count as graded', () => {
  const results = [{ caseId: 'fern' }, ...rows.slice(1)];
  assert.throws(() => coverageByStratum(selection, report(results)), /invalid verdict/);
});
