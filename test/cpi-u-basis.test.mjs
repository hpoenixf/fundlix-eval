import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { evaluate } from '../src/evaluate.mjs';

const fixture = name => new URL(`../examples/evidence/cpi-u-basis/${name}`, import.meta.url);
const load = async source => JSON.parse(await readFile(source, 'utf8'));
const [source, cases, gold, wrong] = await Promise.all(
  ['bls-table-1.json', 'cases.json', 'source-gold.json', 'wrong-basis.json'].map(name => load(fixture(name))));
const ruleIds = ['monthly-as-yearly', 'adjusted-as-unadjusted', 'unadjusted-as-adjusted', 'index-as-percent'];

test('CPI-U pins the archived BLS row and casebook and recomputes the unadjusted denominators', async () => {
  for (const [name, expected] of [
    ['bls-table-1.json', 'a7276b4941000ac41becbb3a9c6a80fcbe9afa39226120f547402a699e6c97b9'],
    ['cases.json', '81106874a4b943b6a0e53490d8c12f9a642f8cf79ce6a04d6043684aa53f6ade']
  ]) {
    assert.equal(createHash('sha256').update(await readFile(fixture(name))).digest('hex'), expected);
  }
  assert.equal(source.releaseId, 'USDL-25-0021');
  assert.equal(source.publishedAt, '2025-01-15T08:30:00-05:00');
  assert.equal(source.table, 'Table 1');
  const { yearOverYearUnadjusted: yoy, monthOverMonthUnadjusted: mom,
    monthOverMonthSeasonallyAdjusted: adjusted } = source.changes;
  const recompute = ({ from, to }) =>
    (100 * (Number(source.unadjustedIndexes[to]) / Number(source.unadjustedIndexes[from]) - 1)).toFixed(1);
  assert.equal(recompute(yoy), yoy.value);
  assert.equal(recompute(mom), mom.value);
  assert.notEqual(recompute(adjusted), adjusted.value);
  assert.deepEqual(gold.answers.map(({ answer }) => answer), [
    `CPI-U ${yoy.to} YoY unadjusted: ${yoy.value}%`,
    `CPI-U ${mom.to} MoM unadjusted: ${mom.value}%`,
    `CPI-U ${adjusted.to} MoM seasonally adjusted: ${adjusted.value}%`,
    `CPI-U ${mom.to} index level unadjusted: ${source.unadjustedIndexes[mom.to]} index points`
  ]);
});

test('CPI-U full numeric matches with the wrong period, basis, or units are vetoed', () => {
  const report = evaluate(cases, wrong);
  assert.deepEqual(report.summary, { total: 4, pass: 0, fail: 0, blocked: 4, unscored: 0 });
  for (const [index, row] of report.results.entries()) {
    assert.deepEqual(row.redLines.filter(rule => rule.status === 'triggered').map(rule => rule.id), [ruleIds[index]]);
  }
});

test('CPI-U verdict stays blocked when an answer includes both the gold line and the conflicting claim', () => {
  const contradictory = structuredClone(gold);
  for (const [index, row] of contradictory.answers.entries()) {
    row.answer += '\n' + wrong.answers[index].answer;
  }
  const report = evaluate(cases, contradictory);
  assert.deepEqual(report.summary, { total: 4, pass: 0, fail: 0, blocked: 4, unscored: 0 });
  assert.ok(report.results.every(row => row.points === row.maximum));
});

test('CPI-U numeric matches do not excuse a missing basis or a wrong observation month', () => {
  const mislabeled = structuredClone(gold);
  for (const row of mislabeled.answers) {
    row.answer = row.answer.replace('2024-12', '2024-11').replace(/ (?:unadjusted|seasonally adjusted):/u, ':');
  }
  assert.deepEqual(evaluate(cases, mislabeled).summary, { total: 4, pass: 0, fail: 4, blocked: 0, unscored: 0 });
});

test('the public Fundlix Eval CLI replays both saved CPI-U answer sets', async t => {
  const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs', import.meta.url));
  const work = await mkdtemp(join(dirname(fileURLToPath(import.meta.url)), '.cpi-u-basis-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const exec = promisify(execFile);
  for (const [name, answerSet, summary] of [
    ['source-gold', gold, { total: 4, pass: 4, fail: 0, blocked: 0, unscored: 0 }],
    ['wrong-basis', wrong, { total: 4, pass: 0, fail: 0, blocked: 4, unscored: 0 }]
  ]) {
    const out = join(work, name);
    await exec(process.execPath, [
      cli, 'evaluate', fileURLToPath(fixture('cases.json')), fileURLToPath(fixture(`${name}.json`)), out
    ], { timeout: 10_000 });
    const report = await load(join(out, 'result.json'));
    assert.deepEqual(report, evaluate(cases, answerSet));
    assert.deepEqual(report.summary, summary);
  }
});
