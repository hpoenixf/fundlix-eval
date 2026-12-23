import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { collectCandidate, compareCandidates } from '../integrations/agent-matrix.mjs';
import { freezeSelection, selectionJson, verifySelection } from '../src/frozen-selection.mjs';

const load = (name) =>
  JSON.parse(readFileSync(new URL('../examples/native/' + name + '.json', import.meta.url)));
const book = load('v1.4-cli-cases-v2'),
  config = load('agent-model-matrix');
const selection = freezeSelection(book, load('frozen-strata'), 'matrix-demo');
const cases = verifySelection(selection, book);
const collect = (id, fn) => collectCandidate(book, selection, config, id, 'synthetic-fixture', fn);
const compare = (...captures) => compareCandidates(book, selection, config, captures);

test('score each saved candidate once and retain missing candidates and failures', async (t) => {
  let calls = 0;
  const left = await collect('fundlix-small', (q) => {
    assert.deepEqual(Object.keys(q).sort(), ['caseId', 'caseVersion', 'prompt', 'rubricVersion']);
    assert.equal(q.prompt, cases[calls].prompt);
    if (calls++ === 0) throw Error('private provider failure');
    return cases[calls - 1].rubric.criteria[0].acceptedLines[0] + '。';
  });
  const right = await collect('opencode-small', (q) => {
    if (q.caseId === cases.at(-1).id) throw Error('no response');
    return 'private wrong answer';
  });
  const report = compare(right, left);
  assert.equal(calls, 5);
  assert.equal(report.plannedResultSlots, 20);
  assert.equal(report.excluded.length, 2);
  const a = report.candidates.find((x) => x.id === left.id);
  assert.equal(a.strictRate, 0.8);
  assert.equal(a.rows[0].status, 'failed');
  assert.equal(report.candidates.find((x) => x.id === 'opencode-large').summary.unscored, 5);
  const pair = report.pairs.find((x) => x.left === left.id && x.right === right.id);
  assert.equal(pair.factor, 'agent');
  assert.equal(pair.unpaired, 2);
  assert.equal(pair.leftWins, 3);
  assert.doesNotMatch(JSON.stringify(report), /private|matchedLine|executionFailure|prompt/);
  const dir = mkdtempSync(join(tmpdir(), 'agent-matrix-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = [book, selection, config, left, right].map((x, i) => {
    const f = join(dir, String(i) + '.json');
    writeFileSync(f, JSON.stringify(x));
    return f;
  });
  const entry = fileURLToPath(new URL('../integrations/agent-matrix.mjs', import.meta.url));
  assert.deepEqual(
    JSON.parse(execFileSync(process.execPath, [entry, ...files], { env: {} })),
    report
  );
});

test('reject changed plans and mixed evidence, never dispatch unknown candidates', async () => {
  let count = 0;
  await assert.rejects(
    collect('other', () => {
      count++;
    }),
    /UNKNOWN_CANDIDATE/
  );
  assert.equal(count, 0);
  const a = await collect('fundlix-small', () => 'answer');
  const b = await collect('opencode-small', () => 'answer');
  assert.throws(() => compare(a, a), /DUPLICATE_CAPTURE/);
  assert.throws(() => compare({ ...a, id: b.id }), /CAPTURE_CHANGED/);
  assert.throws(() => compare({ ...a, sourceType: 'operator-capture' }), /CAPTURE_CHANGED/);
  const incomplete = structuredClone(a);
  incomplete.answers.answers.pop();
  assert.throws(() => compare(incomplete), /CAPTURE_CHANGED/);
  assert.throws(() => compare(a, { ...b, sourceType: 'operator-capture' }), /INVALID_SOURCE/);
  assert.throws(() => compare({ ...a, planSha256: '0'.repeat(64) }), /BINDING/);
  const changed = structuredClone(config);
  changed.candidates[0].agent = 'replacement';
  assert.throws(() => compareCandidates(book, selection, changed, [a]), /BINDING/);
  const changedBook = structuredClone(book);
  changedBook.cases[0].prompt += '.';
  assert.throws(
    () => compareCandidates(changedBook, selection, config, [a]),
    /FROZEN_SELECTION_MISMATCH/
  );
  assert.equal(
    compare().candidates.every((c) => c.summary.unscored === 5),
    true
  );
});

test('candidate coverage separates unscored captures from genuinely wrong answers', async () => {
  const failed = await collect('opencode-large', () => { throw Error('offline fixture'); });
  const wrong = await collect('opencode-small', () => 'incorrect fixture answer');
  const mixed = await collect('fundlix-small', () => 'incorrect fixture answer');
  // A separately saved capture, not the callback runner, can record pending and absent slots.
  const [first, second, third, fourth] = mixed.answers.answers;
  first.answer = cases[0].rubric.criteria[0].acceptedLines[0];
  delete third.answer;
  third.status = 'pending';
  delete fourth.answer;
  fourth.status = 'failed';
  fourth.reason = 'fixture';
  mixed.answers.answers = [first, second, third, fourth];
  const { captureSha256: before, ...record } = mixed;
  mixed.captureSha256 = createHash('sha256').update(selectionJson(record)).digest('hex');
  assert.notEqual(mixed.captureSha256, before);

  const rows = new Map(compare(failed, wrong, mixed).candidates.map(c => [c.id, c]));
  for (const [id, counts, observed, strict] of [
    ['fundlix-large',  [0, 0, 0, 5], null, 0],
    ['opencode-large', [0, 5, 0, 0], null, 0],
    ['opencode-small', [5, 0, 0, 0], 0, 0],
    ['fundlix-small',  [2, 1, 1, 1], 1 / 2, 1 / 5]
  ]) {
    const c = rows.get(id);
    assert.equal(c.observedPassRate, observed);
    assert.equal(c.strictRate, strict);
    const [completed, failed, pending, missing] = counts;
    assert.deepEqual(c.execution, {completed, failed, pending, missing});
    assert.equal(c.retrieved, completed);
    assert.equal(completed + failed + pending + missing, c.summary.total);
  }
});
