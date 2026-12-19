import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { realpathSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { prepare } from '../src/prepare-cli-smoke.mjs';
import { counts, grade, gateExit } from '../integrations/candidate.mjs';

const hash = (x) => createHash('sha256').update(x).digest('hex');
const load = (name) => readFileSync(new URL('../examples/native/' + name, import.meta.url));
async function fixture(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'eval-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const batch = join(dir, 'batch');
  const { tasks } = await prepare(batch, 'synthetic', undefined, '2');
  const book = load('v1.4-cli-cases-v2.json');
  mkdirSync(join(dir, 'project'));
  writeFileSync(join(dir, 'project/project.json'), '{}');
  writeFileSync(join(dir, 'plan.json'), JSON.stringify({ cases: tasks }));
  writeFileSync(join(batch, 'release-casebook.json'), book);
  const files = [
    'plan.json',
    'project/project.json',
    'batch/manifest.json',
    'batch/tasks.json',
    'batch/release-casebook.json',
    ...tasks.map((t) => 'batch/' + t.questionFile)
  ];
  const frozen = hash(JSON.stringify(files.map((name) => [name, hash(readFileSync(join(dir, name)))])));
  function arrive(text, run = tasks[0].runId) {
    const r = JSON.parse(load('lantern.report.json'));
    r.runId = run;
    Object.assign(r.publication.receipt, { runId: run, rootId: run });
    r.publication.content.text = text;
    Object.assign(r.answer, { text, sha256: hash(text), bytes: Buffer.byteLength(text) });
    const bytes = JSON.stringify(r);
    writeFileSync(join(batch, tasks[0].reportFile), bytes);
    writeFileSync(join(dir, tasks[0].caseId + '.readback'), JSON.stringify(hash(bytes)));
  }
  return { batch, tasks, arrive, score: () => grade(dir, 0, frozen) };
}

test('pending → immediately graded, one terminal period, no replacing a score', async (t) => {
  const { score, arrive } = await fixture(t);
  assert.equal(await score(), null);
  arrive('Remaining: 285 tokens。');
  const first = await score();
  assert.equal(first.verdict, 'pass');
  assert.deepEqual(await score(), first);
  arrive('Remaining: 285 tokens。。');
  await assert.rejects(score(), /ORIGINAL_OR_SCORE_CHANGED/);
});
test('wrong Run rejected, low scores and missing results remain in denominator', async (t) => {
  const { score, arrive } = await fixture(t);
  arrive('Remaining: 285 tokens', 'other');
  await assert.rejects(score(), /REPORT_IDENTITY/);
  arrive('Remaining: 285 tokens。。');
  const result = await score();
  assert.equal(result.verdict, 'fail');
  assert.deepEqual(
    counts([
      { sent: true, score: result },
      { sent: true, score: null }
    ]),
    { planned: 10, sent: 2, retrieved: 1, passed: 0 }
  );
});
for (const field of ['question', 'rubric'])
  test('reject late ' + field + ' change before scoring', async (t) => {
    const { score, arrive, batch, tasks } = await fixture(t);
    assert.equal(await score(), null);
    const path = join(batch, field === 'question' ? tasks[0].questionFile : 'release-casebook.json');
    if (field === 'question') writeFileSync(path, 'changed');
    else {
      const book = JSON.parse(readFileSync(path));
      book.cases[0].rubric.criteria[0].acceptedLines = ['changed'];
      writeFileSync(path, JSON.stringify(book));
    }
    arrive('Remaining: 285 tokens');
    await assert.rejects(score(), /FROZEN_INPUT_CHANGED/);
  });
test('gate is opt-in and requires ten original passes', () => {
  const rows = Array.from({ length: 10 }, () => ({ sent: true, score: { verdict: 'pass' } }));
  assert.equal(gateExit(counts(rows), true), 0);
  for (const score of [null, { verdict: 'fail' }, { verdict: 'blocked' }]) {
    rows[9].score = score;
    assert.equal(gateExit(counts(rows)), 0);
    assert.equal(gateExit(counts(rows), true), 1);
  }
});
