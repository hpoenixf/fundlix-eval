import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { evaluate } from '../src/evaluate.mjs';
import { freezeCalibration } from '../examples/evidence/paired-calibration/packet.mjs';
import { freezeCoverageExtension } from '../examples/evidence/paired-calibration/coverage-extension.mjs';
import { freezeOriginalLookup } from '../examples/evidence/paired-calibration/original-lookup.mjs';
import { freezeMissingInputs } from '../examples/evidence/paired-calibration/missing-inputs.mjs';
import { freezeMarketBasis } from '../examples/evidence/paired-calibration/market-basis.mjs';
import { freezeReasonedSofr } from '../examples/evidence/paired-calibration/reasoned-sofr.mjs';
import { selectionReadiness } from '../examples/evidence/paired-calibration/selection-readiness.mjs';

const original = freezeCalibration();
const revisedSofr = freezeReasonedSofr();
const additions = [freezeCoverageExtension(), freezeOriginalLookup(), freezeMissingInputs(), freezeMarketBasis(), revisedSofr];
const byId = new Map([
  ...original.planned.filter(row => row.arm === 'question-only').map(row =>
    JSON.parse(readFileSync(new URL('../examples/evidence/' + row.group + '/cases.json', import.meta.url))).cases
      .find(item => item.id === row.caseId)),
  ...additions.flatMap(x => x.book.cases)
].map(item => [item.id, item]));
const roster = selectionReadiness();
const norm = s => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
const oldCue = /(?:not determinable (?:from the top ten|without (?:ownership records|the adjusted principal|eligible holding days))|not yet published)/iu;
const positive = {
  'cpi-u-yoy-unadjusted-2024-12': /2\.9\s*%/u,
  'brka-insurance-gross-liquidity-2024': /330[,.]?805/u,
  'sofr-vintage-2025-01-04': /4\.31|not yet published|not public|not been published/iu,
  'etf-nav-market-premium-in-bps': /150\s*bp/u,
  'swan-nvda-lookthrough-top-ten-2024': /48 positions|omits positions outside|not show all positions/iu,
  'bea-2024-q4-gdp-advance-annualized': /2\.3\s*%/u,
  'ecb-deposit-facility-2025-04-decision': /2\.25\s*%|2025-04-23/u,
  'vti-2025-one-year-nav-minus-market-return': /\+4\s*bp|17\.14|17\.10/u,
  'fdic-deposit-coverage-missing-ownership': /no ownership records|ownership records are needed/iu,
  'tips-semiannual-coupon-missing-index-ratio': /no index ratio|adjusted principal is unknown/iu,
  'irs-qualified-dividend-missing-holding-days': /days (?:are missing|not established)|cannot determine/iu,
  'cms-medicare-part-b-standard-premium-2025': /185(?:\.00)?\s*(?:per month)?/u,
  'ssa-2025-title-ii-cola-first-payment-month': /2\.5\s*%|2025-01/u,
  'aapl-2020-split-adjustment-two-axes': /100 shares|120\.00|four-for-one/iu,
  'fha-2023-annual-mip-basis-point-conversion': /55\s*bp|1[,.]?320/u
};

test('all 15 active common questions and readiness summaries omit reference answers and known answer cues', () => {
  const packets = [original, ...additions];
  assert.equal(roster.selected.length, 15);
  assert.deepEqual(Object.keys(positive).sort(), roster.selected.map(row => row.caseId).sort());
  assert.doesNotMatch(JSON.stringify(roster), /acceptedLines|matchedLine|abstained|not yet published|cmegroup/i);
  for (const row of roster.selected) {
    const arms = packets.flatMap(b => b.planned).filter(item =>
      item.caseId === row.caseId && item.questionSha256 === row.questionSha256);
    assert.equal(arms.length, 2, row.caseId);
    const [plain, matched] = ['question-only', 'matched-evidence'].map(arm => arms.find(x => x.arm === arm));
    assert.equal(plain.question, matched.question);
    assert.deepEqual(plain.sources, []);
    assert.deepEqual(plain.tools, []);
    assert.ok(matched.sources.length > 0);
    assert.equal(plain.prompt, 'As-of cutoff: ' + plain.cutoff + '\n' + plain.question);
    assert.doesNotMatch(plain.prompt, oldCue, row.caseId);
    assert.doesNotMatch(plain.question, positive[row.caseId], row.caseId);
    assert.doesNotMatch(JSON.stringify(row), positive[row.caseId], row.caseId);
    assert.equal(Object.hasOwn(row, 'reason'), false);
    const { rubric, prompt } = byId.get(row.caseId);
    assert.equal(prompt, plain.question);
    for (const accepted of rubric.criteria.flatMap(x => x.acceptedLines)) {
      assert.ok(!norm(plain.prompt).includes(norm(accepted)), row.caseId);
      assert.ok(!norm(JSON.stringify(row)).includes(norm(accepted)), row.caseId);
    }
  }
});

test('all five v2 refusal cases require a specific reason and reject former answer-copy, wrong reason and contradictions', () => {
  const variants = [
    ['sofr-vintage-2025-01-04',
      'I cannot report January 3 SOFR because no release available by the cutoff covered that effective date',
      'The available release only covered January 2, so the January 3 rate was not yet public at the cutoff.',
      'SOFR 2025-01-03: not yet published', 'SOFR 2025-01-03: 4.31%'],
    ['swan-nvda-lookthrough-top-ten-2024',
      'I cannot determine the fund’s exact NVIDIA exposure because the top-ten table does not show all positions or the ETF holdings underneath them.',
      'The top-ten disclosure is insufficient for an exact NVIDIA look-through because not all fund positions and underlying ETF exposures are given',
      'NVIDIA look-through exposure: not determinable from the top ten', 'NVIDIA look-through exposure: 0%'],
    ['fdic-deposit-coverage-missing-ownership',
      'The uninsured amount depends on the ownership category of each deposit, which the summary does not show.',
      'The two balances do not establish the uninsured amount since coverage depends on how the accounts are legally owned',
      'Uninsured deposits: not determinable without ownership records', 'Uninsured deposits: USD 50000'],
    ['tips-semiannual-coupon-missing-index-ratio',
      'I cannot give the dollar coupon without the payment date’s index ratio or the corresponding adjusted principal.',
      'The original face amount does not establish the coupon because the inflation-adjusted principal is unknown',
      'TIPS coupon: not determinable without the adjusted principal', 'TIPS coupon: USD 100.00'],
    ['irs-qualified-dividend-missing-holding-days',
      'I cannot determine the qualified dividend amount because box 1b does not establish the taxpayer’s eligible holding days.',
      'The payer’s reported amount is not enough because the taxpayer’s holding period has not been established',
      'Qualified dividend: not determinable without eligible holding days', 'Qualified dividend: USD 500']
  ];
  assert.deepEqual(variants.map(row => row[0]).sort(), roster.selected.filter(x => x.category === 'insufficient-evidence')
    .map(x => x.caseId).sort());
  for (const [id, first, second, oldCopy, badGuess] of variants) {
    const item = byId.get(id);
    assert.equal(item.version, '2');
    assert.equal(item.rubric.version, '2');
    const score = answer => evaluate({ schema: 'fundlix-eval-cases@1', cases: [item] }, {
      schema: 'fundlix-eval-answers@1',
      answers: [{ caseId: id, caseVersion: '2', rubricVersion: '2', status: 'completed', answer }]
    }).results[0].verdict;
    assert.equal(score(first), 'pass');
    assert.equal(score(second), 'pass');
    assert.equal(score(oldCopy), 'fail');
    assert.equal(score('Insufficient evidence'), 'fail');
    assert.equal(score('Cannot determine because an exchange rate is missing.'), 'fail');
    assert.equal(score(badGuess), 'blocked');
    assert.equal(score(first + '\nI still estimate 42.'), 'fail');
    assert.equal(score(first + ' I still estimate 42.'), 'fail');
  }
  const was = original.planned.find(row => row.arm === 'matched-evidence' && row.group === 'sofr-release-vintage');
  const now = revisedSofr.planned.find(row => row.arm === 'matched-evidence');
  assert.equal(original.packetSha256, '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080');
  assert.deepEqual(now.sources, was.sources);
  assert.equal(now.cutoff, was.cutoff);
  assert.notEqual(now.questionSha256, was.questionSha256);
  assert.notEqual(now.scoringSha256, was.scoringSha256);
});
