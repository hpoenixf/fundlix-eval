import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { evaluate, questions, runEvaluation } from '../src/evaluate.mjs';
import { freezeSelection, selectionProof } from '../src/frozen-selection.mjs';

const load = name => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url)));
const book = load('cases'), answers = load('answers');
const id = book.cases[0].id;
const plan = { schema: 'fundlix-eval-strata@1', strata: [{ id: 'demo', count: 1, candidates: [id] }] };
const hash = text => createHash('sha256').update(text).digest('hex');
const badUnicode = /well-formed Unicode/;

test('reject a lone-surrogate frozen prompt before its lossy UTF-8 digest can bind different text', async () => {
  const broken = structuredClone(book);
  // Round-trip through JSON preserves the invalid code unit, even though the
  // JSON file itself can have valid UTF-8 bytes (escaped surrogate).
  broken.cases[0].prompt = JSON.parse('"bad\\ud800"');
  const replacement = 'bad�';
  assert.notEqual(broken.cases[0].prompt, replacement);
  assert.equal(hash(broken.cases[0].prompt), hash(replacement));
  assert.throws(() => questions(broken), badUnicode);
  assert.throws(() => freezeSelection(broken, plan, 'unicode-proof'), badUnicode);
  let calls = 0;
  await assert.rejects(runEvaluation(broken, () => { calls++; return 'unused'; }), badUnicode);
  assert.equal(calls, 0);
});

test('reject invalid rubric and raw answer code units without changing legitimate Unicode evidence', async () => {
  for (const mutate of [
    c => { c.rubric.criteria[0].label += '\ud800'; },
    c => { c.rubric.criteria[0].acceptedLines[0] += '\udfff'; },
    c => { c.rubric.redLines.push({ id: 'invalid', label: 'invalid', forbiddenPhrase: 'bad\ud800' }); }
  ]) {
    const broken = structuredClone(book);
    mutate(broken.cases[0]);
    assert.throws(() => evaluate(broken, answers), badUnicode);
  }
  const broken = structuredClone(answers);
  broken.answers[0].answer += '\ud800';
  assert.throws(() => evaluate(book, broken), badUnicode);
  const failed = structuredClone(answers);
  failed.answers[0].status = 'failed';
  delete failed.answers[0].answer;
  failed.answers[0].reason = 'reason\udfff';
  assert.throws(() => evaluate(book, failed), badUnicode);
  let calls = 0;
  await assert.rejects(runEvaluation(book, () => { calls++; return 'bad\ud800'; }), badUnicode);
  assert.equal(calls, 1, 'stop a broken adapter before sending another question');
  const validBook = structuredClone(book), validAnswers = structuredClone(answers);
  validBook.cases[0].prompt = '中文 emoji ✨ 📈 and genuine �';
  validBook.cases[0].rubric.criteria[0].acceptedLines[0] = '正确： 📈 �';
  validAnswers.answers[0].answer = '正确： 📈 �';
  assert.equal(evaluate(validBook, validAnswers).results[0].verdict, 'pass');
  const frozen = freezeSelection(validBook, plan, 'unicode-proof');
  const q = questions(validBook)[0];
  const record = { caseId: q.caseId, caseVersion: q.caseVersion, rubricVersion: q.rubricVersion, promptSha256: hash(q.prompt) };
  assert.deepEqual(selectionProof(frozen, validBook, validBook, [record]).caseIds, [id]);
});
