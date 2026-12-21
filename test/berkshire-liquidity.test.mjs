import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { evaluate } from '../src/evaluate.mjs';

const fixture = (name) => new URL(`../examples/evidence/berkshire-liquidity/${name}`, import.meta.url);
const load = async (file) => JSON.parse(await readFile(file, 'utf8'));
const [source, cases, gold, wrong] = await Promise.all(
  ['filing-facts.json', 'cases.json', 'source-gold.json', 'wrong-basis.json'].map((name) =>
    load(fixture(name))
  )
);
const pass = { total: 3, pass: 3, fail: 0, blocked: 0, unscored: 0 };
const blocked = { total: 3, pass: 0, fail: 0, blocked: 3, unscored: 0 };
const triggered = (row) => row.redLines.filter((rule) => rule.status === 'triggered').map((rule) => rule.id);
const prefix = `BRK.A ${source.reportAt} ${source.scope}`;

test('Berkshire liquidity pins filing provenance and recomputes the two-record gross subtotal', async () => {
  for (const [name, expected] of [
    ['filing-facts.json', '3456c9758e902ad67823cc3145dc58c3269f747cc36f8f9f6434caf2784c6eb5'],
    ['cases.json', 'c0090a094b161b73c5d7bc5efa0e78ca4019e2b530de2ebeb7e20e3c614f4ccf']
  ]) {
    assert.equal(createHash('sha256').update(await readFile(fixture(name))).digest('hex'), expected);
  }
  assert.equal(source.accession, '0000950170-25-025210');
  assert.equal(source.filedOn, '2025-02-24');
  assert.equal(source.balanceSheet.printedPage, 'K-66');
  assert.equal(source.managementDiscussion.printedPage, 'K-55');
  assert.equal(source.managementDiscussion.asOf, source.reportAt);
  const row = source.balanceSheet.snapshots[source.reportAt];
  const gross = row.cashAndCashEquivalents + row.shortTermTreasuryBills;
  assert.equal(gold.answers[0].answer, `${prefix} gross: ${gross} ${source.balanceSheet.unit}`);
  const { amount, unit } = source.managementDiscussion;
  assert.equal(gold.answers[1].answer, `${prefix} net: ${amount} ${unit}`);
});

test('Berkshire liquidity vetoes exchanged gross/net bases and invented precision', () => {
  const report = evaluate(cases, wrong);
  assert.deepEqual(report.summary, blocked);
  assert.deepEqual(report.results.map(triggered), [['net-as-gross'], ['gross-as-net'], ['rounded-as-exact']]);
});

test('Berkshire gross rejects a cited prior-year value, nested bills counted twice and wrong units', () => {
  const prior = source.balanceSheet.snapshots['2023-12-31'];
  const priorGross = prior.cashAndCashEquivalents + prior.shortTermTreasuryBills;
  const current = source.balanceSheet.snapshots[source.reportAt];
  const gross = current.cashAndCashEquivalents + current.shortTermTreasuryBills;
  const doubleCount = gross + 1000 * Number(source.balanceSheet.billsAlreadyWithin2024CashEquivalents.value);
  for (const [answer, verdict, rules] of [
    [`${prefix} gross: ${priorGross} USD million`, 'blocked', ['prior-year-as-current']],
    [`${prefix} gross: ${doubleCount} USD million`, 'blocked', ['double-count-bills']],
    [`${prefix} gross: ${gross} USD billion`, 'fail', []]
  ]) {
    const mislabeled = structuredClone(gold);
    mislabeled.answers[0].answer = answer;
    const row = evaluate(cases, mislabeled).results[0];
    assert.equal(row.verdict, verdict);
    assert.deepEqual(triggered(row), rules);
  }
});

test('Berkshire liquidity red lines still veto answers that also contain the exact reference line', () => {
  const contradictory = structuredClone(gold);
  for (const [i, row] of contradictory.answers.entries()) row.answer += '\n' + wrong.answers[i].answer;
  const report = evaluate(cases, contradictory);
  assert.deepEqual(report.summary, blocked);
  assert.ok(report.results.every((row) => row.points === row.maximum));
});

test('the public Fundlix Eval CLI replays both Berkshire liquidity answer sets', async (t) => {
  const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs', import.meta.url));
  const root = await mkdtemp(join(dirname(fileURLToPath(import.meta.url)), '.berkshire-liquidity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const exec = promisify(execFile);
  for (const [name, input, summary] of [['source-gold', gold, pass], ['wrong-basis', wrong, blocked]]) {
    const out = join(root, name);
    await exec(process.execPath, [
      cli, 'evaluate', fileURLToPath(fixture('cases.json')), fileURLToPath(fixture(`${name}.json`)), out
    ], { timeout: 10_000 });
    const report = await load(join(out, 'result.json'));
    assert.deepEqual(report, evaluate(cases, input));
    assert.deepEqual(report.summary, summary);
  }
});
