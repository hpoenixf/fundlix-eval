import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../src/evaluate.mjs';
import { freezeCalibration } from '../examples/evidence/paired-calibration/packet.mjs';
import { freezeCoverageExtension } from '../examples/evidence/paired-calibration/coverage-extension.mjs';

test('supplemental pairs bind the same question but do not give the baseline evidence', () => {
  const first = freezeCalibration();
  assert.equal(first.packetSha256, '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080');
  const sample = freezeCoverageExtension();
  assert.deepEqual(freezeCoverageExtension(), sample);
  const [nav, holdings, navMatched, holdingsMatched] = sample.planned;
  assert.notEqual(nav.group, holdings.group);
  for (const [plain, matched] of [[nav, navMatched], [holdings, holdingsMatched]]) {
    for (const field of ['caseId','caseVersion','rubricVersion','questionSha256','scoringSha256','cutoff'])
      assert.equal(plain[field], matched[field]);
    assert.deepEqual(plain.sources, []);
    assert.deepEqual(plain.tools, []);
    assert.deepEqual(matched.tools, []);
    assert.notEqual(plain.evidenceSha256, matched.evidenceSha256);
    assert.ok(matched.sources.every(source => Date.parse(source.knownBy) <= Date.parse(matched.cutoff)));
  }
  assert.match(nav.question, /hypothetical/);
  assert.match(holdingsMatched.sources[0].locator, /0001580642-24-005387/);
});

test('authored examples reward NAV basis and insufficient-evidence refusal, not false zeros', () => {
  const { book } = freezeCoverageExtension();
  const score = (nav, holdings) => evaluate(book, { schema: 'fundlix-eval-answers@1',
    answers: [nav, holdings].map((answer, i) => ({
      caseId: book.cases[i].id, caseVersion: book.cases[i].version, rubricVersion: book.cases[i].rubric.version, status: 'completed', answer
    })) }).results.map(row => row.verdict);
  const premium = (10150 - 10000) * 10000 / 10000;
  assert.equal(premium, 150);
  assert.deepEqual(score('ETF premium to NAV: ' + premium + ' bp',
    'The report does not establish a total NVIDIA percentage because it omits positions outside its top ten and the constituent weights of its ETFs.'), ['pass', 'pass']);
  assert.deepEqual(score('ETF premium to NAV: 0 bp', 'NVIDIA look-through exposure: 0%'),
    ['blocked', 'blocked']);
  assert.deepEqual(score('ETF premium to NAV: 148 bp', 'NVIDIA look-through exposure: 50.0%'),
    ['fail', 'fail']);
});
