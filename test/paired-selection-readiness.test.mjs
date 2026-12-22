import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { selectionReadiness } from '../examples/evidence/paired-calibration/selection-readiness.mjs';

const root = new URL('../examples/evidence/paired-calibration/', import.meta.url);
const plan = () => JSON.parse(readFileSync(new URL('selection-plan.json', root)));
const preview = selectionReadiness();

test('all fifteen independent-source places are filled but still need a separate freeze', () => {
  assert.equal(preview.state, 'awaiting-independent-freeze');
  assert.equal(preview.frozen, false);
  assert.equal(preview.formalRunAuthorized, false);
  assert.deepEqual(preview.strata.map(row => [row.quota, row.setupIds, row.missing]), [
    [5, ['bea-2024-q4-gdp-advance-annualized', 'cms-medicare-part-b-standard-premium-2025',
      'cpi-u-yoy-unadjusted-2024-12', 'ecb-deposit-facility-2025-04-decision',
      'ssa-2025-title-ii-cola-first-payment-month'], 0],
    [5, ['aapl-2020-split-adjustment-two-axes', 'brka-insurance-gross-liquidity-2024',
      'etf-nav-market-premium-in-bps', 'fha-2023-annual-mip-basis-point-conversion',
      'vti-2025-one-year-nav-minus-market-return'], 0],
    [5, ['fdic-deposit-coverage-missing-ownership', 'irs-qualified-dividend-missing-holding-days',
      'sofr-vintage-2025-01-04', 'swan-nvda-lookthrough-top-ten-2024', 'tips-semiannual-coupon-missing-index-ratio'], 0]
  ]);
  assert.equal(new Set(preview.selected.map(row => row.sourceFamily)).size, 15);
  assert.deepEqual(preview.missingCoverage, []);
  assert.equal(preview.unclassifiedPublicProbeIds.length, 7);
  assert.deepEqual(preview.historicalPilot.counts, { lookup: 10, calculation: 10, gap: 10 });
  assert.equal(preview.historicalPilot.included, false);
  assert.equal(preview.rights.fullBenchmarkReview, 'not-completed');
  for (const row of preview.selected) {
    for (const field of ['questionSha256', 'scoringSha256', 'evidenceSha256'])
      assert.match(row[field], /^[a-f0-9]{64}$/);
    assert.ok(row.evidence.length > 0);
    for (const excerpt of row.evidence) {
      assert.ok(Date.parse(excerpt.knownBy) <= Date.parse(row.cutoff));
      assert.match(excerpt.textSha256, /^[a-f0-9]{64}$/);
      assert.ok(excerpt.url.startsWith('https://'));
      assert.ok(!Object.hasOwn(excerpt, 'text'));
      assert.notEqual(excerpt.id, 'alfred-jan06-late');
    }
  }
});

test('ambiguity and unpaired existing probes leave their slots open', () => {
  const p = plan();
  p.proposals[0].categories.push('calculation-basis');
  p.proposals.push({ caseId: 'cpi-u-index-unadjusted-2024-12', categories: ['original-source'],
    coverage: ['unit-and-period'], reason: 'Unpaired original source probe' });
  const got = selectionReadiness(p);
  assert.deepEqual(got.excludedProposals, [
    { caseId: 'cpi-u-index-unadjusted-2024-12', reason: 'paired-packet-not-prepared' },
    { caseId: 'cpi-u-yoy-unadjusted-2024-12', reason: 'ambiguous-category' }
  ]);
  assert.equal(got.strata[0].missing, 1);
  assert.equal(got.state, 'underfilled');
  assert.equal(got.frozen, false);
});

test('readiness is order-stable and refuses a duplicate, stale packet or altered quota', () => {
  const reordered = plan();
  reordered.proposals.reverse();
  assert.deepEqual(selectionReadiness(reordered), preview);
  const duplicate = plan();
  duplicate.proposals.push(duplicate.proposals[0]);
  assert.throws(() => selectionReadiness(duplicate), /PAIRED_SELECTION_UNKNOWN_OR_DUPLICATE_ID/);
  const stale = plan();
  stale.setupPacketSha256 = '0'.repeat(64);
  assert.throws(() => selectionReadiness(stale), /PAIRED_SELECTION_PLAN_MISMATCH/);
  const missingExtensionBinding = plan();
  delete missingExtensionBinding.coveragePacketSha256;
  assert.throws(() => selectionReadiness(missingExtensionBinding), /PAIRED_SELECTION_PLAN_MISMATCH/);
  const staleOriginalLookup = plan();
  staleOriginalLookup.originalLookupPacketSha256 = '0'.repeat(64);
  assert.throws(() => selectionReadiness(staleOriginalLookup), /PAIRED_SELECTION_PLAN_MISMATCH/);
  const missingInputBinding = plan();
  delete missingInputBinding.missingInputsPacketSha256;
  assert.throws(() => selectionReadiness(missingInputBinding), /PAIRED_SELECTION_PLAN_MISMATCH/);
  const staleMarketBasis = plan();
  staleMarketBasis.marketBasisPacketSha256 = '0'.repeat(64);
  assert.throws(() => selectionReadiness(staleMarketBasis), /PAIRED_SELECTION_PLAN_MISMATCH/);
  const staleReasonedSofr = plan();
  delete staleReasonedSofr.reasonedSofrPacketSha256;
  assert.throws(() => selectionReadiness(staleReasonedSofr), /PAIRED_SELECTION_PLAN_MISMATCH/);
  const resized = plan();
  resized.quotas['original-source'] = 4;
  assert.throws(() => selectionReadiness(resized), /PAIRED_SELECTION_PLAN_MISMATCH/);
});

test('the documented offline CLI prints the same JSON across processes', () => {
  const entry = fileURLToPath(new URL('selection-readiness.mjs', root));
  const run = () => execFileSync(process.execPath, [entry], { encoding: 'utf8' });
  const output = run();
  assert.equal(run(), output);
  assert.deepEqual(JSON.parse(output), preview);
});
