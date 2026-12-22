import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../src/evaluate.mjs';
import { freezeCalibration } from '../examples/evidence/paired-calibration/packet.mjs';
import { freezeCoverageExtension } from '../examples/evidence/paired-calibration/coverage-extension.mjs';
import { freezeOriginalLookup } from '../examples/evidence/paired-calibration/original-lookup.mjs';

test('new pairs bind source, cutoff and rubric without changing either existing packet', () => {
  const setup = freezeCalibration();
  const first = freezeCoverageExtension();
  const next = freezeOriginalLookup();
  assert.equal(setup.packetSha256, '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080');
  assert.equal(first.packetSha256, 'fed15435042c0170ba51956fc003d7aed27b98d1e6335f035d555e3e12834aa2');
  assert.equal(next.packetSha256, '49c5bf31c6e5283f39fef31fef65fc9c79b5ce36379defc904a50aa7eb48fee4');
  const groups = [setup, first, next].flatMap(({ planned }) =>
    planned.filter(row => row.arm === 'matched-evidence').map(row => row.group));
  assert.equal(new Set(groups).size, 8);
  const [plain, matched] = ['question-only', 'matched-evidence'].map(arm =>
    next.planned.filter(row => row.arm === arm));
  assert.equal(plain.length, 3);
  assert.equal(matched.length, 3);
  for (const [i, row] of plain.entries()) {
    const evidence = matched[i];
    for (const key of ['caseId', 'caseVersion', 'rubricVersion', 'questionSha256', 'scoringSha256', 'cutoff'])
      assert.equal(row[key], evidence[key]);
    assert.deepEqual(row.sources, []);
    assert.deepEqual(row.tools, []);
    assert.deepEqual(evidence.tools, []);
    assert.equal(evidence.sources.length, 1);
    assert.ok(Date.parse(evidence.sources[0].knownBy) <= Date.parse(evidence.cutoff));
    assert.notEqual(row.evidenceSha256, evidence.evidenceSha256);
  }
  assert.match(matched[0].sources[0].locator, /BEA 25–02.*page 1/);
  assert.equal(matched[0].sources[0].knownBy, '2025-01-30T13:30:00Z');
  assert.ok(Date.parse(matched[0].cutoff) < Date.parse('2025-02-27T13:30:00Z'));
  assert.match(matched[1].sources[0].locator, /Key ECB interest rates/);
  assert.ok(Date.parse(matched[1].cutoff) < Date.parse('2025-04-23T00:00:00+02:00'));
  assert.match(matched[2].sources[0].locator, /C000007808.*printed p. 5/);
  assert.equal(matched[2].sources[0].knownBy, '2026-04-29T04:00:00Z');
});

test('offline scorer rejects neighboring facility, later vintage and wrong return basis', () => {
  const { book } = freezeOriginalLookup();
  const scores = (gdp, deposit, spread) => evaluate(book, {
    schema: 'fundlix-eval-answers@1',
    answers: [gdp, deposit, spread].map((answer, i) => ({
      caseId: book.cases[i].id, caseVersion: '1', rubricVersion: '1', status: 'completed', answer
    }))
  }).results.map(row => row.verdict);
  // The reported 17.14% and 17.10% are exact at printed precision; each cent of a percentage point is one bp.
  const spreadBp = 1714 - 1710;
  assert.equal(spreadBp, 4);
  const gdp = 'Advance real GDP growth (annualized): ';
  const rate = 'Deposit facility: ';
  const gap = 'VTI NAV minus market total return: ';
  assert.deepEqual(scores(gdp + '2.3%', rate + '2.25% effective 2025-04-23', gap + '+' + spreadBp + ' bp'),
    ['pass', 'pass', 'pass']);
  assert.deepEqual(scores(gdp + '2.4%', rate + '2.25% effective 2025-04-17', gap + '-4 bp'),
    ['blocked', 'blocked', 'blocked']);
  assert.deepEqual(scores(gdp + '0.6%', rate + '2.40% effective 2025-04-23', gap + '+0.04 bp'),
    ['fail', 'fail', 'fail']);
});
