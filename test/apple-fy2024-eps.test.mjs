import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluate, questions } from '../src/evaluate.mjs';

const bytes = name => readFileSync(new URL('../examples/evidence/apple-fy2024-eps/' + name + '.json', import.meta.url));
const read = name => JSON.parse(bytes(name));

test('Apple EPS lookup distinguishes adjacent period and share basis, retaining one question', () => {
  for (const [file, sha] of [
    ['facts', '320c00fc638f2043cb2b87f8dc0f1f006e685ab093131f922508f2869d6f741c'],
    ['cases', 'cc9ecd6f2e2291e1fe951ccf330b60145d65743346acb58217b8474bb84b8fcf']
  ]) assert.equal(createHash('sha256').update(bytes(file)).digest('hex'), sha);
  const facts = read('facts'), cases = read('cases'), gold = read('source-gold');
  const [current, prior] = facts.observations;
  const [question] = questions(cases);
  assert.doesNotMatch(question.prompt, /6[.](08|11|13)|page 29/i);
  assert.equal(question.rubric, undefined);
  const answer = v => 'USD ' + v + '/share | page 29';
  assert.equal(gold.answers[0].answer, answer(current.diluted));
  assert.equal(evaluate(cases, gold).summary.pass, 1);
  for (const text of [answer(current.basic), answer(prior.diluted), answer(current.diluted).replace('29','31'),
    answer(current.diluted) + '\n' + answer(current.basic)]) {
    const control = structuredClone(gold);
    control.answers[0].answer = text;
    assert.deepEqual(evaluate(cases, control).summary, {total: 1, pass: 0, fail: 1, blocked: 0, unscored: 0});
  }
});
