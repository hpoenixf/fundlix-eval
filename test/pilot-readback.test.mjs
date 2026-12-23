import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demo } from '../pilot/cli.mjs';
import { digest, hash, plan } from '../pilot/freeze.mjs';
import { project, verify } from '../pilot/readback.mjs';

test('project every ticket with independent source clocks, truncation and unknowns', () => {
  const args = demo('single');
  const saved = project(...args);
  const row = id => saved.rows.find(r => r.caseId === id);
  assert.equal(saved.rows.length, 30);
  assert.equal(row('identity').status, 'missing');
  assert.equal(row('identity').answerSha256, null);
  assert.equal(row('fx').usage.amountMicros, null);
  assert.deepEqual(row('sales').usage, {amountMicros:125, currency:'USD', evidence:'synthetic'});
  assert.deepEqual(row('sales').citedSourceIds, ['A']);
  assert.equal(row('late').sources[0].available > saved.asOf, true);
  const [s] = row('truncated').sources;
  assert.deepEqual([s.truncated, s.returned, s.total, row('truncated').handling], [true, 2, 8, 'complete']);
  assert.equal(saved.unknownReason, 'synthetic');
  assert.equal(saved.attestation, null);
  assert.equal(verify(...args, saved).readbackSha256, digest(saved));
});

test('unrecognized citations cannot export arbitrary strings or raw evidence', () => {
  const args = demo('multi');
  const a = args[1].attempts[0];
  a.answer = 'private-answer | private-detail | private-id';
  a.answerSha256 = hash(a.answer);
  const result = project(...args);
  assert.equal(result.rows[0].citedSourceIds, null);
  assert.doesNotMatch(JSON.stringify(result), /private-|fixture-multi|FY2025/);
  a.trace = 'private-trace';
  assert.throws(() => project(...args), /ATTEMPT_SHAPE/);
});

test('reject changed version, digest, metadata, population and invented attestation', () => {
  const [p, e] = demo('single');
  for (const mutate of [
    x => x.schema += '2', x => x.rows[0].promptSha256 = hash('other'),
    x => x.rows[0].sources[0].span[1]++, x => x.attestation = true,
    x => x.rows[0].extra = 'other'
  ]) {
    const saved = project(p, e);
    mutate(saved);
    assert.throws(() => verify(p, e, saved), /READBACK_MISMATCH/);
  }
  const live = plan({...p.candidate, sourceType:'operator-capture'});
  assert.throws(() => project(live, {...e, planSha256:digest(live), attempts:[]}), /POPULATION/);
});

test('offline CLI reopens the exported projection and detects stale evidence', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pilot-readback-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const [p, e] = demo('single');
  const save = (name, value) => {
    const file = join(dir, name);
    writeFileSync(file, JSON.stringify(value));
    return file;
  };
  const paths = [save('plan', p), save('evidence', e)];
  const cli = (...args) => execFileSync(process.execPath, ['pilot/readback.mjs', ...args],
    {stdio:'pipe', encoding:'utf8'});
  const saved = JSON.parse(cli('export', ...paths));
  paths.push(save('saved', saved));
  assert.deepEqual(JSON.parse(cli('verify', ...paths)), verify(p, e, saved));
  e.attempts[0].latencyMs++;
  save('evidence', e);
  assert.throws(() => cli('verify', ...paths), /READBACK_MISMATCH/);
});

test('public CLI exports the same synthetic inputs and readback without source-only helper commands', t => {
  const dir=mkdtempSync(join(tmpdir(),'pilot-installed-cli-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli=(...args)=>execFileSync(process.execPath,['bin/fundlix-eval.mjs','pilot',...args],{stdio:'pipe',encoding:'utf8'});
  const [p,e]=demo('single');
  const paths=['plan','evidence'].map((name,i)=>{
    const bytes=cli('fixture','single',name);
    assert.deepEqual(JSON.parse(bytes),[p,e][i]);
    const path=join(dir,name+'.json');writeFileSync(path,bytes,{flag:'wx'});return path;
  });
  const saved=cli('readback','export',...paths);
  assert.deepEqual(JSON.parse(saved),project(p,e));
  const file=join(dir,'readback.json');writeFileSync(file,saved,{flag:'wx'});
  assert.deepEqual(JSON.parse(cli('readback','verify',...paths,file)),verify(p,e,JSON.parse(saved)));
  for(const args of [['fixture','live','evidence'],['fixture','single','unexpected'],['readback','verify',...paths]])
    assert.throws(()=>cli(...args),/USAGE/);
});
