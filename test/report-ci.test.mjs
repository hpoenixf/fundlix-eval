import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { evaluate } from '../src/evaluate.mjs';
import { toCiReport } from '../src/report-ci.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const cases = read('../examples/cases.json');
const answers = read('../examples/answers.json');
const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs', import.meta.url));
const run = (...args) => execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', stdio: 'pipe' });

test('CI formats preserve 6 planned rows and distinguish gate outcomes', async t => {
  const parent = await mkdtemp(join(tmpdir(), 'fundlix-ci-report-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const dir = join(parent, 'report');
  run('evaluate', fileURLToPath(new URL('../examples/cases.json', import.meta.url)),
    fileURLToPath(new URL('../examples/answers.json', import.meta.url)), dir);
  const result = join(dir, 'result.json'), md = join(dir, 'result.md');
  const original = await readFile(result), originalMd = await readFile(md);
  const xml = run('report-ci', result, 'junit'), summary = run('report-ci', result, 'summary');
  assert.equal(xml, toCiReport(evaluate(cases, answers), 'junit'));
  assert.equal(summary, toCiReport(evaluate(cases, answers), 'summary'));
  assert.match(xml, /tests="6" failures="2" errors="3" skipped="0"/);
  for (const code of ['rubric-fail', 'rule-veto', 'execution-failed', 'pending', 'missing'])
    assert.match(xml, new RegExp('type="' + code + '"'));
  assert.match(xml, /verdict=blocked; points=1; rules=no-guarantee:triggered/);
  assert.match(summary, /Planned: 6 · Scored: 3 · Rule vetoes: 1/);
  assert.match(summary, /Unscored: 3 \(execution-failed: 1; pending: 1; missing: 1\)/);
  assert.deepEqual(await readFile(result), original);
  assert.deepEqual(await readFile(md), originalMd);
});

test('all missing or pending cannot present as green', () => {
  const questions = cases.cases;
  for (const status of ['pending', 'missing']) {
    const entries = status === 'missing' ? [] : questions.map(({ id, version, rubric }) => ({
      caseId: id, caseVersion: version, rubricVersion: rubric.version, status
    }));
    const report = evaluate(cases, { schema: 'fundlix-eval-answers@1', answers: entries });
    const xml = toCiReport(report, 'junit');
    const summary = toCiReport(report, 'summary');
    assert.match(xml, /tests="6" failures="0" errors="6" skipped="0"/);
    assert.equal((xml.match(/points=null/g) ?? []).length, 6);
    assert.match(summary, /Scored: 0/);
    assert.match(summary, new RegExp(status + ': 6'));
  }
});

test('CI formats omit raw evidence including text, paths and rendering delimiters', () => {
  const report = evaluate(cases, answers);
  const secret = '脱敏探针\n<&"\'| /private/host-key ' + 'x'.repeat(20_000);
  for (const row of report.results) {
    row.executionFailure = row.answer = row.prompt = secret;
    for (const line of row.criteria) line.label = line.matchedLine = secret;
    for (const line of row.redLines) line.label = line.matchedPhrase = secret;
  }
  for (const format of ['junit', 'summary']) {
    assert.equal(toCiReport(report, format), toCiReport(evaluate(cases, answers), format));
  }
  report.results[0].caseId = secret;
  assert.throws(() => toCiReport(report, 'junit'), { message: 'INVALID_RESULT' });
});

test('inconsistent or invalid results fail without partial output or local path', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fundlix-ci-malformed-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'machine-private-path.json');
  assert.throws(() => run('report-ci', file, 'html'), error => error.status === 2 && !error.stdout);
  const invalids = [
    r => { r.summary.total++; }, r => { r.results[1].caseId = r.results[0].caseId; },
    r => { r.results[2].verdict = 'pass'; }, r => { r.results[5].points = 0; },
    r => { r.results[0].status = { toString: 'completed' }; }
  ];
  const rejects = error => error.status === 1 && !error.stdout &&
    error.stderr.trim() === 'Fundlix Eval: INVALID_RESULT_OR_INPUT';
  for (const change of invalids) {
    const report = evaluate(cases, answers);
    change(report);
    await writeFile(file, JSON.stringify(report));
    assert.throws(() => run('report-ci', file, 'summary'), rejects);
  }
  await writeFile(file, 'not JSON');
  assert.throws(() => run('report-ci', file, 'junit'), rejects);
});

test('CI rejects contradictory criterion evidence rather than projecting a false green', () => {
  const baseline = evaluate(cases, answers);
  const original = toCiReport(baseline, 'junit');
  const invalids = [
    r => { r.results[1].points = 1; r.results[1].verdict = 'pass'; r.summary.fail--; r.summary.pass++; },
    r => { r.results[1].criteria[0].status = 'met'; },
    r => { r.results[0].criteria[0].maximum = 101; },
    r => { r.results[0].criteria[0].points = -1; },
    r => { delete r.results[0].criteria; },
    r => { r.results[3].criteria[0].points = 0; },
    r => { r.results[0].criteria.push(structuredClone(r.results[0].criteria[0])); },
    r => { r.results[2].criteria[0].id = r.results[2].redLines[0].id; }
  ];
  for (const change of invalids) {
    const report = structuredClone(baseline);
    change(report);
    for (const format of ['junit', 'summary'])
      assert.throws(() => toCiReport(report, format), { message: 'INVALID_RESULT' });
  }
  assert.equal(toCiReport(baseline, 'junit'), original);
});

test('CI output rejects malformed UTF-8 even in evidence fields that would otherwise be omitted', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fundlix-ci-invalid-encoding-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const report = evaluate(cases, answers);
  report.results[0].criteria[0].label = '合法替代字符 � 与 BADUTF8';
  const file = join(dir, 'result.json');
  const valid = Buffer.from(JSON.stringify(report));
  await writeFile(file, valid);
  assert.equal(run('report-ci', file, 'summary'), toCiReport(report, 'summary'));
  const corrupt = Buffer.from(valid);
  corrupt[corrupt.indexOf('BADUTF8')] = 0xff;
  await writeFile(file, corrupt);
  for (const format of ['junit', 'summary']) {
    assert.throws(() => run('report-ci', file, format), error => error.status === 1 && !error.stdout &&
      error.stderr.trim() === 'Fundlix Eval: INVALID_RESULT_OR_INPUT');
  }
  assert.deepEqual(await readFile(file), corrupt);
});
