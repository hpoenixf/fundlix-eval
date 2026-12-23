import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluate } from '../src/evaluate.mjs';

const file = name => new URL('../examples/evidence/bea-gdp-vintages/' + name, import.meta.url);
const json = name => JSON.parse(readFileSync(file(name)));
const book = json('cases.json'), gold = json('source-gold.json'), wrong = json('wrong-vintage-or-unit.json');
const { releases } = json('releases.json');
const cutoffs = ['2025-05-29T12:29:00Z', '2025-05-29T12:31:00Z', '2025-06-26T12:31:00Z'];
const triggered = row => row.redLines.filter(r => r.status === 'triggered').map(r => r.id);

test('archived BEA release times select exact as-of facts and the immediately preceding vintage', () => {
  for (const [name, hash] of [
    ['releases.json','94f541ce85a517a179684f4380aa52bdd882332683d7f4b7258d09c1c666fc8b'],
    ['cases.json','94f4a06fc879fc909a3bb3a2b307c34d370782f8c1ec91176156e0d1888ede7a']
  ]) assert.equal(createHash('sha256').update(readFileSync(file(name))).digest('hex'), hash);
  assert.equal(Date.parse(cutoffs[1]) - Date.parse(cutoffs[0]), 120_000);
  for (const [i, cutoff] of cutoffs.entries()) {
    const available = releases.filter(r => Date.parse(r.published) <= Date.parse(cutoff));
    const {prompt} = book.cases[i], rawCutoff = /Cutoff: ([^ ]+)\. Use only/.exec(prompt)[1];
    assert.equal(Date.parse(rawCutoff), Date.parse(cutoff));
    assert.deepEqual(prompt.split('\n').slice(1,-1), available.map(
      r => r.vintage + ' | ' + r.published + ' | ' + r.percent.toFixed(1) + '%'));
    const last = available.at(-1), prev = available.at(-2);
    const expected = ['Available: ' + last.vintage + ' ' + last.percent.toFixed(1) + '%'];
    if (prev) {
      const change = Math.round(last.percent * 10) - Math.round(prev.percent * 10);
      expected.push('Revision: ' + (change > 0 ? '+' : '') + (change / 10).toFixed(1) + ' pp');
    }
    assert.deepEqual(gold.answers[i].answer.split('\n'), expected);
  }
});

test('future values, wrong units and wrong predecessors do not pass, even appended to the right answer', () => {
  assert.equal(evaluate(book,gold).summary.pass, 3);
  const mixed = structuredClone(wrong);
  for (const [i, a] of mixed.answers.entries()) a.answer = gold.answers[i].answer + '\n' + a.answer;
  for (const controls of [wrong, mixed]) {
    const report = evaluate(book,controls);
    assert.deepEqual(report.summary,{total:3, pass:0, fail:0, blocked:3, unscored:0});
    assert.deepEqual(report.results.map(triggered), [['premature-second'],['wrong-revision-unit'],['compared-to-advance']]);
  }
});
