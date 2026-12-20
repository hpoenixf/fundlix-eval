import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import { agentHistory } from '../analysis/agents.mjs';
import { replayLunaHistory } from '../pilot/luna-history.mjs';

const path = relative => fileURLToPath(new URL(relative, import.meta.url));
const fixture = path('../examples/pilot/luna-history-v1.json');
const run = (...args) => execFileSync(process.execPath,
  [path('../bin/fundlix-eval.mjs'), 'pilot', 'history', 'luna', ...args],
  { encoding: 'utf8', stdio: 'pipe' });

test('regenerate only the allowlisted data from published sources', async () => {
  const generated = execFileSync(process.execPath, [path('../scripts/project-luna-history.mjs')]);
  assert.deepEqual(generated, await readFile(fixture));
});

test('historical replay recomputes 30 pairs with unknowns and no raw evidence', async () => {
  const result = await replayLunaHistory();
  assert.deepEqual(result.overall, agentHistory().overall);
  assert.equal(result.evidenceType, 'public-historical-summary');
  assert.equal(result.pairs.length, 30);
  assert.equal(result.reranModels, false);
  assert.equal(result.regradedOriginals, false);
  assert.equal(result.independentlyVerifiedUpstream, false);
  assert.equal(result.comparableAsControlledExperiment, false);
  assert.equal(result.releaseEvidence, false);
  assert.deepEqual(result.pairs.filter(p => p.outcome === 'fundlixOnly').map(p => p.caseId),
    ['yield', 'margin']);
  assert.deepEqual(result.pairs.filter(p => p.outcome === 'openCodeOnly').map(p => p.caseId),
    ['loss', 'shares', 'segment', 'spread', 'exposure', 'identity']);
  const unknown = result.pairs.find(row => row.caseId === 'shares').opencode;
  assert.deepEqual([unknown.verdict, unknown.returnedModelVerified, unknown.latencyMs,
    unknown.costMicrosUsd], ['pass', false, null, null]);
  assert.equal(result.overall.left.costMicrosUsd.total, null);
  assert.equal(result.overall.right.costMicrosUsd.total, null);
  for (const row of result.pairs) for (const arm of ['fundlix', 'opencode'])
    assert.deepEqual(Object.keys(row[arm]).sort(),
      ['basis','costMicrosUsd','latencyMs','references','returnedModelVerified','status','value','verdict']);
  assert.deepEqual(JSON.parse(run()), result);
  assert.equal(run(), run(fixture));
});

test('reject altered bytes, duplicate cases and alternate snapshots without output', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'luna-history-fixture-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'local-file.json'), contents = await readFile(fixture, 'utf8');
  await writeFile(file, contents);
  assert.equal(run(file), run());
  const rejects = error => error.status === 2 && !error.stdout &&
    error.stderr.trim() === 'HISTORICAL_SNAPSHOT_MISMATCH';
  await writeFile(file, contents + '\n');
  assert.throws(() => run(file), rejects);
  const edited = JSON.parse(contents);
  edited.rows.opencode[1].caseId = edited.rows.opencode[0].caseId;
  await writeFile(file, JSON.stringify(edited));
  assert.throws(() => run(file), rejects);
  await writeFile(file, '{}');
  assert.throws(() => run(file), rejects);
});
