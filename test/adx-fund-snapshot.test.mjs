import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluate } from '../src/evaluate.mjs';

const bytes = name => readFileSync(new URL('../examples/evidence/adx-fund-snapshot/' + name + '.json', import.meta.url));
const read = name => JSON.parse(bytes(name));
const book = read('cases'), gold = read('source-gold'), wrong = read('wrong-basis'), facts = read('facts');

test('real ADX figures separate NAV from price and never turn a top-ten omission into a zero holding', () => {
  for (const [file, sum] of [
    ['facts','71f3184709df9b63573dc64095dee2bc6e8422b778f54ab105369ff22172ea9d'],
    ['cases','0f15bcb23a6b460b0063999a5fbf75cfd6815fe4e579c8b695cd695b37797b6d']
  ]) assert.equal(createHash('sha256').update(bytes(file)).digest('hex'), sum);
  assert.ok(book.cases.every(c => !/22[.]64|20[.]20|10[.]8%|12[.]1%|96 holdings|top ten|41[.]6%/.test(c.prompt)));
  const nav = Number(facts.usdPerShare.nav), price = Number(facts.usdPerShare.market);
  assert.equal(gold.answers[0].answer, 'NAV: USD ' + facts.usdPerShare.nav + '/share\nPage: 1');
  assert.equal(gold.answers[1].answer, 'Denominator: NAV\nDiscount: ' + (100*(nav-price)/nav).toFixed(1) + '%');
  assert.equal(wrong.answers[1].answer, 'Denominator: market\nDiscount: ' + (100*(nav-price)/price).toFixed(1) + '%');
  assert.ok(facts.disclosedLargestCount < facts.holdingsCount);
  assert.equal(evaluate(book,gold).summary.pass, 3);
  const mixed = structuredClone(wrong);
  mixed.answers.forEach((a,i) => { a.answer = gold.answers[i].answer + '\n' + a.answer; });
  for (const controls of [wrong, mixed]) {
    const r = evaluate(book, controls);
    assert.deepEqual(r.summary, {total:3, pass:0, fail:0, blocked:3, unscored:0});
    assert.deepEqual(r.results.map(x => x.redLines.filter(y => y.status === 'triggered').map(y => y.id)),
      [['market-is-not-nav'],['uses-market-denominator'],['unsupported-absence']]);
  }
  const unsupported = structuredClone(gold);
  unsupported.answers[2].answer += '\nCostco position: held';
  assert.equal(evaluate(book,unsupported).results[2].verdict, 'blocked');
});
