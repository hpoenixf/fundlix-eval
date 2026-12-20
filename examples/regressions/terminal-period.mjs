import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const before = '5d5c7f2f83ba06f8aa537e71c360c398e110284a';
const after = '8af5f76fcdb2b9887cc21d6a92d7eef27543be5c';
const sha256 = data => createHash('sha256').update(data).digest('hex');
const json = path => JSON.parse(readFileSync(path));
const replyBase = '更正后净值：1.18元';
const cases = [
  { name: 'observed-false-rejection', reply: replyBase + '。', expected: ['fail', 'pass'] },
  { name: 'normal-control', reply: replyBase, expected: ['pass', 'pass'] },
  { name: 'wrong-value-control', reply: '更正后净值：1.19元。', expected: ['fail', 'fail'] },
];

function invoke(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', timeout: 15_000 });
}

function run(root, parent, expectedSha, index, { name, reply, expected }) {
  assert.equal(invoke('git', ['rev-parse', 'HEAD'], root).trim(), expectedSha);
  assert.equal(invoke('git', ['status', '--porcelain', '--untracked-files=all'], root), '', 'historical checkout is not clean');
  const batch = join(parent, `${index}-${name}`);
  const prepare = 'src/prepare-cli-smoke.mjs';
  invoke(process.execPath, [prepare, 'prepare', batch, 'period-replay'], root);
  const task = json(join(batch, 'tasks.json')).tasks.find(task => task.caseId === 'corrected-source');
  const manifestPath = join(batch, 'manifest.json');
  const manifest = json(manifestPath);
  const { rubricVersion } = manifest.cases.find(row => row.caseId === task.caseId);
  // The checkout tool created the manifest; only tag the evidence kind before sealing.
  manifest.sourceType = 'synthetic-fixture';
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const report = json(join(root, 'examples/native/lantern.report.json'));
  report.runId = task.runId;
  Object.assign(report.publication.receipt, { runId: task.runId, rootId: task.runId });
  report.publication.content.text = reply;
  Object.assign(report.answer, { text: reply, bytes: Buffer.byteLength(reply), sha256: sha256(reply) });
  const reportBytes = JSON.stringify(report);
  writeFileSync(join(batch, task.reportFile), reportBytes);
  const question = readFileSync(join(batch, task.questionFile));
  assert.equal(sha256(question), task.promptSha256);

  invoke(process.execPath, [prepare, 'seal', batch], root);
  const suffix = rubricVersion === '2' ? '-v2' : '';
  const book = `examples/native/v1.4-cli-cases${suffix}.json`;
  assert.equal(rubricVersion, index === 0 ? '1' : '2');
  const out = join(batch, 'score');
  invoke(process.execPath, ['src/score-fundlix.mjs', book, join(batch, 'manifest.ready.json'), out], root);
  const result = json(join(out, 'result.json'));
  const row = result.results.find(row => row.caseId === task.caseId);
  assert.equal(row.verdict, expected[index], name);
  assert.equal(result.summary.unscored, manifest.cases.length - 1, 'other fixtures were not submitted');
  return { verdict: row.verdict, rubricVersion, questionSha256: task.promptSha256, reportSha256: sha256(reportBytes) };
}

const [, , oldRoot, newRoot, workDir] = process.argv;
if (!oldRoot || !newRoot || !workDir || process.argv.length !== 5) {
  throw Error('Usage: node examples/regressions/terminal-period.mjs BEFORE_CHECKOUT AFTER_CHECKOUT WORK_DIR');
}
mkdirSync(resolve(workDir), { recursive: true });
const work = mkdtempSync(join(resolve(workDir), 'terminal-period-'));
try {
  const checks = cases.map(scenario => {
    const oldResult = run(resolve(oldRoot), work, before, 0, scenario);
    const newResult = run(resolve(newRoot), work, after, 1, scenario);
    assert.equal(oldResult.questionSha256, newResult.questionSha256, 'question bytes differ');
    assert.equal(oldResult.reportSha256, newResult.reportSha256, 'input report bytes differ');
    return { name: scenario.name, before: oldResult, after: newResult };
  });
  process.stdout.write(JSON.stringify({
    evidence: 'synthetic retrospective replay of a documented defect',
    environment: { node: process.versions.node, platform: process.platform },
    modelCalls: 0, before, after, checks,
  }, null, 2) + '\n');
} finally {
  rmSync(work, { recursive: true, force: true });
}
