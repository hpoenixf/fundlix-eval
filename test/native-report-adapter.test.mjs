import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { adaptManifest } from '../src/native-report-adapter.mjs';

const base = dirname(fileURLToPath(import.meta.url));
const script = fileURLToPath(new URL('../src/native-report-adapter.mjs', import.meta.url));
const examples = new URL('../examples/native/', import.meta.url);
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const example = await json(new URL('lantern.report.json', examples));
const manifest = await json(new URL('manifest.json', examples));
const exec = promisify(execFile);
const digest = (data) => createHash('sha256').update(data).digest('hex');
const write = (path, data) => writeFile(path, JSON.stringify(data));

async function arrange(t, editingReport = (r) => r, editingManifest = (m) => m) {
  const dir = await mkdtemp(join(base, '.adapter-case-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const m = join(dir, 'manifest.json'), r = join(dir, 'lantern.report.json'), out = join(dir, 'output');
  await write(m, editingManifest(structuredClone(manifest)));
  await write(r, editingReport(structuredClone(example)));
  return { m, r, dir, out };
}
const answer = ({ answerJson }) => JSON.parse(answerJson).answers[0];

test('completed native report converts only strict answer fields and immutable evidence digests', async (t) => {
  const f = await arrange(t, (r) => ({ ...r, directory: '/internal/test/private', usage: { input: 1, output: 1 }, apiKey: 'synthetic-private-tag' }));
  const x = await adaptManifest(f.m), p = JSON.parse(x.provenanceJson);
  assert.deepEqual(answer(x), { caseId: 'lantern-envelope', caseVersion: '1', rubricVersion: '1', status: 'completed', answer: 'Remaining: 285 tokens' });
  assert.deepEqual(p.records[0], { caseId: 'lantern-envelope', caseVersion: '1', rubricVersion: '1', promptSha256: manifest.cases[0].promptSha256, runId: example.runId,
    reportSha256: digest(await readFile(f.r)), answerSha256: example.answer.sha256, usage: 'unknown', state: 'verified-original-text' });
  assert.equal(p.manifestSha256, digest(await readFile(f.m)));
  assert.equal(p.answersSha256, digest(x.answerJson));
  assert.doesNotMatch(x.answerJson + x.provenanceJson, /internal\/test|private-tag|inputTokens|outputTokens|usd|price|charge|Remaining: 285 tokens.*Remaining/);
  assert.deepEqual(await adaptManifest(f.m), x);
});

test('verified text keeps exact UTF-8, CRLF and whitespace; does not normalize evidence', async (t) => {
  const text = '秋天\r\n合成数据 🧮  \n';
  const f = await arrange(t, (r) => {
    r.answer = { ...r.answer, text, bytes: Buffer.byteLength(text), sha256: digest(text) };
    r.publication.content.text = text;
    return r;
  });
  assert.equal(answer(await adaptManifest(f.m)).answer, text);
});

test('empty, invalid, mismatched, oversize or unverified original text fails without a substitution', async (t) => {
  for (const change of [
    (r) => { r.answer.text += ' tampered'; }, (r) => { delete r.answer.sha256; }, (r) => { r.answer.bytes += 1; },
    (r) => { r.answer.verification = 'unsupported'; }, (r) => { delete r.answer; },
    (r) => { const s=' '; r.answer.text=s; r.answer.sha256=digest(s); r.answer.bytes=1; },
    (r) => { const s='x'.repeat(50_001); r.answer.text=s; r.answer.sha256=digest(s); r.answer.bytes=s.length; },
    (r) => { const s='\ud800'; r.answer.text=s; r.answer.sha256=digest(s); r.answer.bytes=3; }
  ]) {
    const f = await arrange(t, (r) => { change(r); return r; });
    await assert.rejects(adaptManifest(f.m), /REPORT_ANSWER_INTEGRITY/);
  }
});

test('requires pinned run and publication receipt; work diagnostics and unsupported artifact forms are rejected', async (t) => {
  for (const [change, error] of [
    [(r) => ({ ...r, runId: 'different-run' }), /REPORT_IDENTITY_OR_SHAPE/],
    [(r) => ({ runId: r.runId, run: { status: 'completed' }, output: r, usageDiagnostics: [] }), /REPORT_IDENTITY_OR_SHAPE/],
    [(r) => ({ ...r, kind: 'report' }), /REPORT_NOT_ORIGINAL_TEXT/],
    [(r) => ({ ...r, kind: 'degraded-answer' }), /REPORT_NOT_ORIGINAL_TEXT/],
    [(r) => { r.publication.content.text='different'; return r; }, /REPORT_PUBLICATION_BINDING/],
    [(r) => { r.publication.receipt.rootId='different'; return r; }, /REPORT_PUBLICATION_BINDING/]
  ]) {
    const f = await arrange(t, change);
    await assert.rejects(adaptManifest(f.m), error);
  }
});

test('no report and explicitly unresolved states retain denominator without answer, score or fake usage', async (t) => {
  for (const [change, m] of [[(x) => x, (x) => { x.cases[0].report=null; return x; }],
    [(r) => ({ ...r, status:'active' })], [(r) => ({ ...r, status:'failed', code:'MODEL_OUTCOME_UNKNOWN' })],
    [(r) => ({ ...r, status:'unknown' })]]) {
    const f = await arrange(t, change, m), x = await adaptManifest(f.m);
    assert.deepEqual(answer(x), { caseId:'lantern-envelope', caseVersion:'1', rubricVersion:'1', status:'pending' });
    assert.match(x.provenanceJson, /"answerSha256": null,[\s\S]*"usage": "unknown"/);
    assert.doesNotMatch(x.provenanceJson + x.answerJson, /Remaining|MODEL_OUTCOME_UNKNOWN/);
  }
});

test('terminal failure or cancellation never discloses retained body, diagnostic or raw code', async (t) => {
  for (const status of ['failed','cancelled']) {
    const f = await arrange(t, (r) => ({ ...r, status, code:'synthetic-confidential-detail' }));
    const x = await adaptManifest(f.m);
    assert.equal(answer(x).status, 'failed');
    assert.match(answer(x).reason, new RegExp(status));
    assert.doesNotMatch(x.answerJson + x.provenanceJson, /Remaining|confidential-detail/);
  }
});

test('strict manifest rejects duplicates, extra fields, traversal, unsupported versions and unknown body shape', async (t) => {
  for (const [change, expected] of [
    [(m) => (m.cases.push({ ...m.cases[0] }), m), /MANIFEST_CASE_OR_RUN/],
    [(m) => (m.cases[0].extra = true, m), /MANIFEST_CASE_OR_RUN/],
    [(m) => (m.cases[0].rubricVersion = 1, m), /MANIFEST_CASE_OR_RUN/],
    [(m) => (m.cases[0].report = '../secret.json', m), /MANIFEST_REPORT_PATH/],
    [(m) => (m.cases[0].report = 'https://example.invalid/report.json', m), /MANIFEST_REPORT_PATH/]
  ]) {
    const f = await arrange(t, (r) => r, change);
    await assert.rejects(adaptManifest(f.m), expected);
  }
  const f = await arrange(t, () => null);
  await assert.rejects(adaptManifest(f.m), /REPORT_IDENTITY_OR_SHAPE/);
});

test('symbolic links and non-UTF-8 are refused without reading from alternate locations', async (t) => {
  const f = await arrange(t, (r) => r, (m) => (m.cases[0].report='linked.json', m));
  if (process.platform !== 'win32') {
    await symlink('lantern.report.json', join(f.dir, 'linked.json'));
    await assert.rejects(adaptManifest(f.m), /MANIFEST_REPORT_PATH/);
  }
  const g = await arrange(t);
  await writeFile(g.r, Buffer.from([0xff]));
  await assert.rejects(adaptManifest(g.m), /INPUT_NOT_UTF8_JSON/);
});

test('CLI writes only complete separate files and refuses to overwrite prior output; invalid data leaves nothing', async (t) => {
  const f = await arrange(t);
  await exec(process.execPath, [script, f.m, f.out]);
  const answers = await readFile(join(f.out, 'answers.json'), 'utf8');
  assert.equal(digest(answers), (await json(join(f.out, 'provenance.json'))).answersSha256);
  if (process.platform !== 'win32') assert.equal((await stat(join(f.out, 'provenance.json'))).mode & 0o777, 0o400);
  await assert.rejects(exec(process.execPath, [script, f.m, f.out]), (e) => /OUTPUT_MUST_BE_NEW/.test(e.stderr));
  assert.equal(await readFile(join(f.out, 'answers.json'), 'utf8'), answers);
  const g = await arrange(t, (r) => ({ ...r, answer:{ ...r.answer, sha256:'f'.repeat(64) }, hidden:'confidential payload' }));
  await assert.rejects(exec(process.execPath, [script, g.m, g.out]), (e) => /REPORT_ANSWER_INTEGRITY/.test(e.stderr) && !/confidential payload|f{64}/.test(e.stderr));
  await assert.rejects(stat(g.out), { code:'ENOENT' });
});

test('typed publication readback recomputes the committed text payload independent of the answer hash', async (t) => {
  const modern = (r, text = r.answer.text) => {
    r.answer = { ...r.answer, text, bytes: Buffer.byteLength(text), sha256: digest(text) };
    // Deliberately supply properties in opposite order to the canonical Fundlix producer.
    r.publication.content = { text, type: 'text' };
    r.publication.receipt.payloadHash = digest(JSON.stringify({ type: 'text', text }));
    return r;
  };
  const text = '发布正文 📈\r\n保留原始换行  ';
  const valid = await arrange(t, r => modern(r, text));
  assert.equal(answer(await adaptManifest(valid.m)).answer, text);
  const changed = await arrange(t, r => {
    modern(r, text);
    const substituted = 'different manuscript';
    r.answer = { ...r.answer, text: substituted, sha256: digest(substituted), bytes: Buffer.byteLength(substituted) };
    r.publication.content.text = substituted;
    return r; // Old committed payload digest was not reissued.
  });
  await assert.rejects(adaptManifest(changed.m), /REPORT_PUBLICATION_PAYLOAD/);
  for (const mutate of [
    r => { r.publication.receipt.payloadHash = '0'.repeat(64); },
    r => { r.publication.content.type = 'image'; },
    r => { r.publication.content.assessment = {}; },
    r => { r.publication.receipt.payloadHash = digest(r.answer.text); }
  ]) {
    const f = await arrange(t, r => { modern(r, text); mutate(r); return r; });
    await assert.rejects(adaptManifest(f.m), /REPORT_PUBLICATION_PAYLOAD/);
  }
  // Existing untyped fixtures are part of the historical replay contract and
  // never acquire a new digest assertion or changed result/provenance shape.
  const legacy = await arrange(t);
  const evidence = await adaptManifest(legacy.m);
  assert.equal(answer(evidence).answer, example.answer.text);
  assert.equal(JSON.parse(evidence.provenanceJson).records[0].state, 'verified-original-text');
});
