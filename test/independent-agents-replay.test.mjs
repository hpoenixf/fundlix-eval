import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const pinnedEval = JSON.parse(await readFile(join(here, '..', 'examples', 'independent-agents', 'package.json'), 'utf8')).dependencies['@fundlix/eval'];
const py = 'python3';
const exec = promisify(execFile);
const supported = process.platform !== 'win32' && spawnSync(py, ['--version']).status === 0;
const expectedPairs = [
  ['opencode', 'positive'],
  ['opencode', 'negative'],
  ['aider', 'positive'],
  ['aider', 'negative']
];
const fakeAgent = `#!/usr/bin/env node
import { basename, join } from 'node:path';
import { readFileSync } from 'node:fs';
const file = basename(process.argv[1]);
const opencode = file.startsWith('opencode');
const pi = file.startsWith('pi');
if (process.argv[2] === '--version') {
  console.log(opencode ? (file.includes('prerelease') ? '1.19.6-beta.1' : '1.19.6') : pi ? '1.11.0' : 'aider 0.86.0');
  process.exit(0);
}
const question = process.argv.at(-1);
const origin = opencode
  ? JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).provider.local.options.baseURL
  : pi ? JSON.parse(readFileSync(join(process.env.PI_CODING_AGENT_DIR, 'models.json'), 'utf8')).providers.local.baseUrl
       : process.env.OPENAI_API_BASE;
const url = new URL(origin + '/chat/completions');
if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('not loopback');
const response = await fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ model: 'local-fixture', messages: [{ role: 'user', content: question }] })
});
if (!response.ok) throw new Error('fixture response failed');
const answer = (await response.json()).choices[0].message.content;
if (opencode) {
  const earlyStop = file.includes('early-stop') && basename(process.cwd()).endsWith('-negative');
  if (earlyStop) console.log(JSON.stringify({ type: 'step_finish', part: { reason: 'stop' } }));
  console.log(JSON.stringify({ type: 'text', part: { text: answer } }));
  if (!earlyStop && !(file.includes('fault') && basename(process.cwd()).endsWith('-negative')))
    console.log(JSON.stringify({ type: 'step_finish', part: { reason: 'stop' } }));
  else if (!earlyStop) console.error('synthetic-not-for-receipt');
} else if (pi) {
  console.log(JSON.stringify({type:'message_end',message:{role:'user',content:question}}));
  if (file.includes('drift')) console.log(JSON.stringify({type:'tool_execution_start'}));
  console.log(JSON.stringify({type:'message_end',message:{role:'assistant',provider:'local',
    model:'local-fixture',stopReason:'stop',content:[{type:'text',text:answer}]}}));
} else {
  console.log(answer);
}
`;
const timeoutControl = `from pathlib import Path
import runpy
import subprocess
import sys
from unittest.mock import patch

real_run = subprocess.run

def inject_timeout(args, *rest, **kwargs):
    home = Path(kwargs.get('cwd', '.')).name
    if home == 'aider-positive' and len(args) > 1 and args[1] == '--model':
        raise subprocess.TimeoutExpired(args, 30, stderr='synthetic-not-for-receipt')
    return real_run(args, *rest, **kwargs)

script = sys.argv.pop(1)
with patch.object(subprocess, 'run', side_effect=inject_timeout):
    runpy.run_path(script, run_name='__main__')
`;

async function replay(t, { inject = false, missingAider = false, preflight = false, prerelease = false, wrongScorer = false, usePi = false, piDrift = false, earlyStop = false } = {}) {
  const root = await mkdtemp(join(here, '.independent-agent-replay-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const examples = join(here, '..', 'examples', 'independent-agents');
  const entry = join(root, 'replay.py');
  const opencode = join(root, inject ? 'opencode-fault.mjs' : earlyStop ? 'opencode-early-stop.mjs' : prerelease ? 'opencode-prerelease.mjs' : 'opencode.mjs');
  const aider = join(root, usePi ? (piDrift ? 'pi-drift.mjs' : 'pi.mjs') : 'aider.mjs');
  const wrapper = join(root, 'inject-timeout.py');
  const core = join(root, 'node_modules', '@fundlix', 'eval');
  await mkdir(join(core, 'src'), { recursive: true });
  await Promise.all([
    writeFile(opencode, fakeAgent, { mode: 0o700 }),
    ...(!missingAider ? [writeFile(aider, fakeAgent, { mode: 0o700 })] : []),
    copyFile(join(examples, 'replay.py'), entry),
    copyFile(join(examples, 'score.mjs'), join(root, 'score.mjs')),
    copyFile(join(here, '..', 'src', 'evaluate.mjs'), join(core, 'src', 'evaluate.mjs')),
    copyFile(join(examples, 'package.json'), join(root, 'package.json')),
    writeFile(join(core, 'package.json'), JSON.stringify({ name: '@fundlix/eval', version: wrongScorer ? '0.0.0' : pinnedEval, exports: { './core': './src/evaluate.mjs' } })),
    ...(inject ? [writeFile(wrapper, timeoutControl)] : [])
  ]);
  const args = [
    ...(inject ? [wrapper] : []),
    entry, '--opencode', opencode, usePi ? '--pi' : '--aider', aider, '--work-dir', join(root, 'work'), ...(preflight ? ['--preflight'] : [])
  ];
  let invoked;
  try {
    invoked = { ...(await exec(py, args, { timeout: 20_000 })), code: 0 };
  } catch (error) {
    if (!Number.isInteger(error.code)) throw error;
    invoked = error;
  }
  assert.match(invoked.stdout, /^\{/, 'replay must emit one complete machine-readable batch even on failure');
  assert.doesNotMatch(invoked.stdout + invoked.stderr, /synthetic-not-for-receipt|Traceback/);
  const report = JSON.parse(invoked.stdout);
  assert.equal(report.liveModelCalls, 0);
  if (preflight) return { code: invoked.code, report };
  assert.match(report.questionSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(report.results.map((row) => [row.agent, row.case]),
    usePi ? expectedPairs.map(([agent, kind]) => [agent === 'aider' ? 'pi' : agent, kind]) : expectedPairs);
  return { code: invoked.code, rows: report.results };
}

function checkScored(row, expected) {
  assert.equal(row.nativeExit, 0);
  assert.equal(row.scorerVersion, pinnedEval);
  assert.equal(row.loopbackRequests, 1);
  assert.match(row.answerSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(row.eval, { verdict: expected, points: expected === 'pass' ? 1 : 0, maximum: 1 });
  assert.equal(row.failureCode, undefined);
}

test('the real replay entry keeps the legacy four scored rows for a complete offline batch',
  { skip: !supported, timeout: 25_000 }, async (t) => {
    const { code, rows } = await replay(t);
    assert.equal(code, 0);
    rows.forEach((row, i) => checkScored(row, i % 2 === 0 ? 'pass' : 'fail'));
  });

test('the real replay entry preserves successes, known failed capture, and unknown timeout in order',
  { skip: !supported, timeout: 25_000 }, async (t) => {
    const { code, rows } = await replay(t, { inject: true });
    assert.equal(code, 1);
    checkScored(rows[0], 'pass');
    checkScored(rows[3], 'fail');
    assert.equal(rows[1].failureCode, 'CAPTURE_FAILED');
    assert.equal(rows[1].nativeExit, 0);
    assert.equal(rows[1].loopbackRequests, 1);
    assert.equal(rows[2].failureCode, 'NATIVE_TIMEOUT');
    assert.equal(rows[2].nativeExit, null);
    assert.equal(rows[2].loopbackRequests, null);
    for (const row of rows.slice(1,3)) {
      assert.equal(row.scorerVersion, null);
      assert.equal(row.answerSha256, null);
      assert.deepEqual(row.eval, { verdict: 'unscored', points: null, maximum: null });
    }
    const reordered = await replay(t, { earlyStop: true });
    assert.equal(reordered.code, 1);
    assert.equal(reordered.rows[1].nativeExit, 0);
    assert.equal(reordered.rows[1].failureCode, 'CAPTURE_FAILED');
    assert.equal(reordered.rows[1].answerSha256, null);
    assert.equal(reordered.rows[1].eval.verdict, 'unscored');
  });

test('the real replay entry records a missing second CLI without deleting the first CLI receipts',
  { skip: !supported, timeout: 25_000 }, async (t) => {
    const { code, rows } = await replay(t, { missingAider: true });
    assert.equal(code, 1);
    checkScored(rows[0], 'pass');
    checkScored(rows[1], 'fail');
    for (const row of rows.slice(2)) {
      assert.equal(row.failureCode, 'NATIVE_UNAVAILABLE');
      assert.equal(row.nativeExit, null);
      assert.equal(row.loopbackRequests, null);
      assert.deepEqual(row.eval, { verdict: 'unscored', points: null, maximum: null });
    }
  });


test('preflight verifies the installed scorer and exact clients without any model fixture',
  { skip: !supported, timeout: 25_000 }, async (t) => {
    const {code, report} = await replay(t, {preflight: true});
    assert.equal(code, 0);
    assert.equal(report.ready, true);
    assert.equal(report.phase, 'preflight');
    assert.equal(report.loopbackModelCalls, 0);
    assert.equal(report.nativeAnswersCaptured, 0);
    assert.deepEqual(report.checks.map(r => [r.name, r.ready, r.observed]),
      [['eval', true, pinnedEval], ['opencode', true, '1.19.6'], ['aider', true, '0.86.0']]);
  });

test('preflight separates missing or mismatched clients and a wrong scorer cannot earn a scoring receipt',
  { skip: !supported, timeout: 25_000 }, async (t) => {
    const {code, report} = await replay(t, {preflight: true, prerelease: true, wrongScorer: true, missingAider: true});
    assert.equal(code, 1);
    assert.equal(report.ready, false);
    assert.equal(report.loopbackModelCalls, 0);
    assert.equal(report.nativeAnswersCaptured, 0);
    assert.deepEqual(report.checks.map(r => [r.ready, r.failureCode]),
      [[false, 'SCORER_INSTALL_OR_VERSION_FAILED'], [false, 'VERSION_MISMATCH'], [false, 'NATIVE_UNAVAILABLE']]);
    assert.equal(report.checks[1].observed, '1.19.6-beta.1');
    const run = await replay(t, {wrongScorer: true});
    assert.equal(run.code, 1);
    for (const row of run.rows) {
      assert.match(row.answerSha256, /^[a-f0-9]{64}$/);
      assert.equal(row.failureCode, 'SCORE_FAILED');
      assert.equal(row.eval.verdict, 'unscored');
      assert.equal(row.scorerVersion, null);
    }
  });


test('Pi lane scores only the final assistant stop message and rejects a tool event',
  { skip: !supported, timeout: 25_000 }, async (t) => {
    const ok = await replay(t, {usePi: true});
    assert.equal(ok.code, 0);
    checkScored(ok.rows[2], 'pass');
    checkScored(ok.rows[3], 'fail');
    const drift = await replay(t, {usePi: true, piDrift: true});
    assert.equal(drift.code, 1);
    checkScored(drift.rows[0], 'pass');
    assert.deepEqual(drift.rows.slice(2).map(r => r.failureCode), ['CAPTURE_FAILED','CAPTURE_FAILED']);
  });
