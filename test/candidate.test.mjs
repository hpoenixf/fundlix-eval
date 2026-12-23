import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { realpathSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { prepare } from '../src/prepare-cli-smoke.mjs';
import { counts, grade, gateExit, candidateRule, fingerprint } from '../integrations/candidate.mjs';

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


function tieredPlan(n, bps=9000) {
  return { schema:'fundlix-release-preflight-plan@3', questionCount:n,
    minPassRateBps:bps, minQualified:Math.ceil(n*bps/10000), cases:Array.from({length:n},()=>({})) };
}
for (const n of [10,20,30]) test(`tiered frozen policy ${n}: full evidence and frozen minimum`, () => {
  const rule=candidateRule(tieredPlan(n));
  const rows=Array.from({length:n},(_,i)=>({sent:true,score:{verdict:i<rule.minQualified?'pass':'fail'}}));
  assert.equal(counts(rows.slice(0,1),rule).planned,n);
  assert.equal(gateExit(counts(rows,rule),true,rule),0);
  rows[0].score={verdict:'fail'};
  assert.equal(gateExit(counts(rows,rule),true,rule),1);
  rows[0].score={verdict:'pass'};
  for(const score of [null,{verdict:'unscored'},{verdict:'blocked'}]) {
    rows[n-1].score=score;
    assert.equal(gateExit(counts(rows,rule),true,rule),1);
  }
  rows[n-1].score={verdict:'fail'};
  rows[n-1].sent=false;
  assert.equal(gateExit(counts(rows,rule),true,rule),1);
  assert.equal(gateExit(counts(rows,rule),false,rule),0);
});
test('plan threshold is frozen, not rounded down or replaced by CLI defaults',()=>{
  const rule=candidateRule(tieredPlan(20,9501));
  assert.equal(rule.minQualified,20);
  const rows=Array.from({length:20},(_,i)=>({sent:true,score:{verdict:i<19?'pass':'fail'}}));
  assert.equal(gateExit(counts(rows,rule),true,rule),1);
  for(const change of [{questionCount:11},{minPassRateBps:8500},{minQualified:18},{cases:[]},{schema:'unknown'}])
    assert.throws(()=>candidateRule({...tieredPlan(20,9501),...change}),/INVALID_BATCH_POLICY/);
  const legacy={schema:'fundlix-release-preflight-plan@2',cases:Array.from({length:10},()=>({}))};
  assert.deepEqual(candidateRule(legacy),{planned:10,minQualified:10});
  assert.throws(()=>candidateRule({...legacy,questionCount:20}),/INVALID_BATCH_POLICY/);
});


test('candidate status reads a frozen 20-slot plan and does not dispatch a model', t=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'eval-tier-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'repo'), example=join(dir,'request'), home=join(dir,'home');
  for(const path of [repo,example,home]) mkdirSync(path);
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',env:{...process.env,HOME:home}}).trim();
  git('init','-q'); git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--allow-empty','-qm','fixture');
  const candidateSha=git('rev-parse','HEAD'), version='9.0.1';
  const request=JSON.stringify({candidateSha,version});
  writeFileSync(join(example,'request.json'),request);
  const run=join(home,'.fundlix-eval',version), batch=join(run,'batch');
  mkdirSync(join(batch,'questions'),{recursive:true}); mkdirSync(join(run,'project'));
  const cases=Array.from({length:20},(_,i)=>({caseId:'slot-'+i,questionFile:'questions/slot-'+i+'.txt',reportFile:'reports/slot-'+i+'.json',runId:'fixture-slot-'+i}));
  writeFileSync(join(run,'plan.json'),JSON.stringify({...tieredPlan(20),cases}));
  writeFileSync(join(run,'project/project.json'),'{}');
  writeFileSync(join(batch,'manifest.json'),'{}'); writeFileSync(join(batch,'release-casebook.json'),'{}');
  writeFileSync(join(batch,'tasks.json'),JSON.stringify({tasks:cases}));
  for(const c of cases) writeFileSync(join(batch,c.questionFile),'fictional question');
  writeFileSync(join(run,'freeze.json'),JSON.stringify({candidateSha,request:hash(request),frozen:fingerprint(run)}));
  const cli=fileURLToPath(new URL('../integrations/candidate.mjs',import.meta.url));
  const args=[cli,'status',repo,example];
  const env={PATH:process.env.PATH,HOME:home};
  const result=spawnSync(process.execPath,args,{encoding:'utf8',env});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{planned:20,sent:0,retrieved:0,passed:0,minQualified:18,minPassRateBps:9000,blocked:0,unscored:0});
  assert.equal(spawnSync(process.execPath,[...args,'--gate'],{encoding:'utf8',env}).status,1);
});


for (const [name,rule] of [['legacy',candidateRule({schema:'fundlix-release-preflight-plan@2',cases:Array.from({length:10},()=>({}))})],['modern',candidateRule(tieredPlan(20))]]) test(`${name} gate refuses missing or non-integer pass count`,()=>{
  const rows=Array.from({length:rule.planned},()=>({sent:true,score:{verdict:'pass'}}));
  const valid=counts(rows,rule);
  const {passed,...missing}=valid;
  for(const summary of [undefined,null,missing,...[NaN,'20',null,18.5,Infinity].map(passed=>({...valid,passed}))]) {
    assert.equal(gateExit(summary,true,rule),1);
    assert.equal(gateExit(summary,false,rule),0);
  }
  assert.equal(gateExit(valid,true,rule),0);
});
