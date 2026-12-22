import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, toMarkdown } from '../src/evaluate.mjs';

const exec = promisify(execFile);
const path = s => fileURLToPath(new URL(s, import.meta.url));
const bin = path('../bin/fundlix-eval.mjs');
const cases = path('../examples/cases.json');
const answers = path('../examples/answers.json');
const readPair = dir => Promise.all(['result.json', 'result.md'].map(f => readFile(join(dir, f), 'utf8')));
const score = (input, out) => exec(process.execPath, [bin, 'evaluate', cases, input, out]);
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'fundlix-eval-new-dir-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const changed = JSON.parse(await readFile(answers, 'utf8'));
  changed.answers[0].answer = 'An intentionally incorrect synthetic answer.';
  const other = join(root, 'other.json');
  await writeFile(other, JSON.stringify(changed));
  return { root, other };
}
const refused = error => error.code === 1 && /choose a new output directory/.test(error.stderr);

test('installed evaluate preserves earlier reports byte for byte; an empty existing directory is also not claimed', async t => {
  const { root, other } = await setup(t);
  const first = join(root, 'nested', 'first');
  await score(answers, first);
  const saved = await readPair(first);
  await assert.rejects(score(other, first), refused);
  assert.deepEqual(await readPair(first), saved);
  const empty = join(root, 'empty');
  await mkdir(empty);
  await assert.rejects(score(other, empty), refused);
  assert.deepEqual(await readdir(empty), []);
  const next = join(root, 'next');
  await score(other, next);
  assert.notDeepEqual(await readPair(next), saved);
});

test('two simultaneous evaluate writers produce exactly one complete matching report pair', async t => {
  const { root, other } = await setup(t);
  const out = join(root, 'nested', 'one');
  const inputs = [answers, other];
  const attempts = await Promise.allSettled(inputs.map(input => score(input, out)));
  const passed = attempts.findIndex(r => r.status === 'fulfilled');
  assert.notEqual(passed, -1);
  assert.equal(attempts[1 - passed].status, 'rejected');
  assert.ok(refused(attempts[1 - passed].reason));
  const winner = evaluate(JSON.parse(await readFile(cases, 'utf8')), JSON.parse(await readFile(inputs[passed], 'utf8')));
  assert.deepEqual(await readPair(out), [JSON.stringify(winner, null, 2) + '\n', toMarkdown(winner)]);
});

test('legacy source-only demo can still refresh its scratch directory', async t => {
  const { root, other } = await setup(t);
  const dir = join(root, 'scratch');
  const raw = path('../src/cli.mjs');
  await exec(process.execPath, [raw, cases, answers, dir]);
  const saved = await readPair(dir);
  await exec(process.execPath, [raw, cases, other, dir]);
  assert.notDeepEqual(await readPair(dir), saved);
});

test('questions and evaluate reject malformed UTF-8 before emitting or saving evidence', async t => {
  const { root } = await setup(t);
  const original = JSON.parse(await readFile(cases, 'utf8'));
  original.cases[0].prompt = '真实 U+FFFD 字符 � 与 BADUTF8';
  const valid = join(root, 'valid.json');
  await writeFile(valid, JSON.stringify(original));
  const questions = await exec(process.execPath, [bin, 'questions', valid]);
  assert.equal(JSON.parse(questions.stdout)[0].prompt, original.cases[0].prompt);
  const bad = join(root, 'bad.json');
  const corrupt = Buffer.from(JSON.stringify(original));
  corrupt[corrupt.indexOf('BADUTF8')] = 0xff;
  await writeFile(bad, corrupt);
  const rejected = error => error.code === 1 && !error.stdout && /JSON_INPUT_NOT_UTF8_JSON/.test(error.stderr);
  await assert.rejects(exec(process.execPath, [bin, 'questions', bad]), rejected);
  const changed = JSON.parse(await readFile(answers, 'utf8'));
  changed.answers[0].answer = 'BADUTF8  answer';
  const badAnswer = Buffer.from(JSON.stringify(changed));
  badAnswer[badAnswer.indexOf('BADUTF8')] = 0xff;
  await writeFile(bad, badAnswer);
  const out = join(root, 'must-not-exist');
  await assert.rejects(score(bad, out), rejected);
  assert.ok(!(await readdir(root)).includes('must-not-exist'));
});
