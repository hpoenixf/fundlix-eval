import { retain } from './npm-release.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cwd = mkdtempSync(join(tmpdir(), 'fundlix consumer '));
const run = (file, ...args) => execFileSync(file, args, { cwd, encoding: 'utf8', stdio: 'pipe' });
try {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', cwd]));
  const fixtures = ['pilot/finance-v1', 'release/request', 'release/changes', 'answers', 'cases', 'native/frozen-strata', 'native/lantern.report',
    'native/manifest', 'native/v1.4-cli-cases', 'native/v1.4-cli-cases-v2'];
  const allowed = new Set(['LICENSE', 'README.md', 'README.zh-CN.md', 'index.d.ts', 'index.mjs',
    'pilot/README.md', 'pilot/cli.mjs', 'pilot/freeze.mjs', 'pilot/evidence.mjs', 'pilot/report.mjs',
    'integrations/candidate.mjs', 'docs/candidate.md', 'docs/cli.md', 'docs/cli.zh-CN.md',
    'package.json', 'bin/fundlix-eval.mjs', ...fixtures.map(name => 'examples/' + name + '.json')]);
  for (const path of allowed) assert.ok(pack.files.some(f => f.path === path), path);
  for (const {path} of pack.files) assert.ok(allowed.has(path) || /^src\/[\w-]+\.mjs$/.test(path), path);
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}');
  run('npm', 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', './' + pack.filename);
  const cli = (...args) => run(join(cwd, 'node_modules/.bin/fundlix-eval'), ...args);
  const comparison = JSON.parse(cli('pilot', 'demo'));
  for (const side of [comparison.left, comparison.right]) {
    assert.equal(side.sourceType, 'synthetic-fixture');
    assert.equal(side.summary.planned, 30);
    assert.equal(side.summary.passed, 23);
  }
  assert.equal(createHash('sha256').update(cli('pilot', 'freeze')).digest('hex'),
    '001db2c7a2dd1d6dd9662ff2b77de7112f72302828c736c0aa77633e81fae823');
  assert.throws(() => cli('pilot','demo','extra'), error => error.status === 2);
  assert.match(cli('--help'), /candidate first\|next\|all/);
  assert.throws(() => cli('candidate', 'first', '.', '--example', '--gate'),
    error => error.status === 2 && error.stderr.trim() === 'USAGE');
  run('git', 'init', '-q');
  run('git', '-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
  assert.throws(() => cli('candidate', 'status', '.', '--example'),
    error => error.status === 2 && error.stderr.trim() === 'CANDIDATE_CHANGED');
  assert.match(cli('demo'), /Cases: 1 · Pass: 1/);
  assert.throws(() => cli('unknown'), error => error.status === 2);
  assert.throws(() => cli('score', 'missing.json', 'missing.json'), error => error.status === 1);
  const batch = JSON.parse(cli('batch', 'demo', 'demo output'));
  assert.equal(batch.scoring.pass, 10);
  assert.equal(batch.total, 10);
  assert.equal(batch.provider.realRequests, 0);
  const base = 'node_modules/@fundlix/eval/examples/';
  cli('evaluate', base + 'cases.json', base + 'answers.json', 'plain');
  run(process.execPath, '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {readFileSync} from 'node:fs';
    import {evaluate, toMarkdown, scoreFundlix} from '@fundlix/eval';
    const read = file => JSON.parse(readFileSync(file));
    const base = '${base}';
    const report = evaluate(read(base+'cases.json'), read(base+'answers.json'));
    assert.deepEqual(report, read('plain/result.json'));
    assert.equal(toMarkdown(report), readFileSync('plain/result.md', 'utf8'));
    assert.throws(() => evaluate({}, {}), TypeError);
    const native = await scoreFundlix(base+'cases.json', base+'native/manifest.json');
    assert.equal(JSON.parse(native.resultJson).summary.pass, 1);
  `);
  console.log(pack.id, pack.integrity, 'CLI and ESM passed');
  retain(pack, cwd);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
