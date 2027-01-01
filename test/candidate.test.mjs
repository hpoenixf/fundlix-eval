import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { realpathSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { prepare } from '../src/prepare-cli-smoke.mjs';
import { counts, grade, gateExit, candidateRule, fingerprint, inspectRun } from '../integrations/candidate.mjs';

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
  return { dir,batch, tasks, arrive, score: (opts) => grade(dir, 0, frozen, opts) };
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
test('reading original evidence computes the identical grade without writing capture/score sidecars', async t=>{
  const {dir,batch,tasks,arrive,score}=await fixture(t);
  arrive('Remaining: 285 tokens。');
  const id=tasks[0].caseId, sidecars=[join(batch,id+'.capture.json'),join(dir,id+'.score.json')];
  const peek=await score({persist:false});
  assert.equal(peek.verdict,'pass');
  assert.ok(sidecars.every(path=>!existsSync(path)),'pure view must not materialize operator files');
  assert.deepEqual(await score(),peek);
  assert.deepEqual(await score({persist:false}),peek);
  assert.ok(sidecars.every(path=>existsSync(path)),'normal operator flow retains the original evidence');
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
  assert.equal(counts(rows.slice(0,1),rule).unscored,n-1);
  assert.equal(counts(rows,rule).unscored,0);
  assert.equal(gateExit(counts(rows,rule),true,rule),0);
  rows[0].score={verdict:'fail'};
  assert.equal(gateExit(counts(rows,rule),true,rule),1);
  rows[0].score={verdict:'pass'};
  for(const score of [null,{verdict:'unscored'},{verdict:'blocked'}]) {
    rows[n-1].score=score;
    assert.equal(counts(rows,rule).unscored,score?.verdict === 'blocked' ? 0 : 1);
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
  const env={PATH:process.env.PATH,HOME:home,USERPROFILE:home};
  const result=spawnSync(process.execPath,args,{encoding:'utf8',env});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{planned:20,sent:0,retrieved:0,passed:0,minQualified:18,minPassRateBps:9000,blocked:0,unscored:20});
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


test('interrupt candidate work: stop local child, preserve consumed slot, only read back later',
  {skip:process.platform==='win32',timeout:15000},async t=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'eval-cancel-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const repo=join(dir,'repo'),example=join(dir,'request'),home=join(dir,'home');
  for(const path of [repo,example,home]) mkdirSync(path);
  mkdirSync(join(repo,'src'));
  // Entire native CLI is a fictional local fixture: no network or provider package.
  writeFileSync(join(repo,'src/research-cli.mjs'),`
    import { appendFileSync } from 'node:fs';import { join } from 'node:path';
    const args=process.argv.slice(2), op=args[1], arg=name=>args[args.indexOf(name)+1];
    const project=arg('--project'),runId=arg('--run');
    if(op==='submit') console.log(JSON.stringify({runId}));
    else if(op==='work'){appendFileSync(join(project,'work-count'),runId+'\\n');setTimeout(()=>{},30000);}
    else if(op==='report'){appendFileSync(join(project,'report-count'),runId+'\\n');process.exitCode=1;}
    else process.exitCode=2;
  `);
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:home}}).trim();
  git('init','-q');git('add','src/research-cli.mjs');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture');
  const candidateSha=git('rev-parse','HEAD'),version='9.0.2',request=JSON.stringify({candidateSha,version});
  writeFileSync(join(example,'request.json'),request);
  const run=join(home,'.fundlix-eval',version),batch=join(run,'batch'),project=join(run,'project');
  mkdirSync(run,{recursive:true});mkdirSync(project);
  const {tasks}=await prepare(batch,'fixture');
  writeFileSync(join(run,'plan.json'),JSON.stringify({schema:'fundlix-release-preflight-plan@2',cases:tasks}));
  writeFileSync(join(batch,'release-casebook.json'),load('v1.4-cli-cases-v2.json'));
  writeFileSync(join(project,'project.json'),'{}');
  writeFileSync(join(run,'freeze.json'),JSON.stringify({candidateSha,request:hash(request),frozen:fingerprint(run)}));
  const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const args=[cli,'candidate','first',repo,example];
  const env={PATH:process.env.PATH,HOME:home,ETF_OPENAI_API_KEY:'fictional-test-only'};
  const child=spawn(process.execPath,args,{env,stdio:['ignore','pipe','pipe'],detached:true});
  const exited=once(child,'exit');
  t.after(()=>{try{process.kill(-child.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}});
  for(let i=0;i<200&&!existsSync(join(project,'work-count'));i++)await delay(25);
  assert.ok(existsSync(join(project,'work-count')),'local fixture work entered');
  assert.ok(child.kill('SIGTERM'));
  const [code,signal]=await exited;
  // Project only contains the original consumed slot. The command owns local subprocesses.
  assert.throws(()=>process.kill(-child.pid,0),{code:'ESRCH'});
  assert.deepEqual([code,signal],[143,null]);
  const first=tasks[0];
  assert.equal(JSON.parse(readFileSync(join(run,first.caseId+'.attempt'))),first.runId);
  assert.equal(existsSync(join(run,tasks[1].caseId+'.attempt')),false);
  assert.equal(existsSync(join(run,first.caseId+'.readback')),false);
  const before=readFileSync(join(project,'work-count'),'utf8');
  const beforeReport=existsSync(join(project,'report-count'));
  const expected={candidateSha,requestPath:join(example,'request.json')};
  const view=await inspectRun(run,expected);
  const printed=spawnSync(process.execPath,[cli,'candidate','inspect',repo,example],{env:{PATH:process.env.PATH,HOME:home},encoding:'utf8'});
  assert.equal(printed.status,0,printed.stderr);
  assert.deepEqual(JSON.parse(printed.stdout),view);
  assert.deepEqual(view.slots[0],{caseId:first.caseId,runId:first.runId,state:'send-unknown',verdict:null});
  assert.equal(view.slots.length,tasks.length);
  assert.ok(view.slots.slice(1).every(row=>row.state==='not-started'));
  assert.equal(view.summary.sent,0);
  assert.equal(view.summary.retrieved,0);
  assert.equal(readFileSync(join(project,'work-count'),'utf8'),before);
  assert.equal(existsSync(join(project,'report-count')),beforeReport,'inspection does not ask a provider to recover');
  assert.ok(!printed.stdout.includes('fictional-test-only'));
  await assert.rejects(inspectRun(run,{...expected,candidateSha:'0'.repeat(40)}),/FROZEN_INPUT_CHANGED/);
  const recovered=spawnSync(process.execPath,args,{env:{PATH:process.env.PATH,HOME:home},encoding:'utf8'});
  assert.equal(recovered.status,0,recovered.stderr);
  assert.equal(JSON.parse(recovered.stdout).retrieved,0);
  assert.equal(readFileSync(join(project,'work-count'),'utf8'),before);
  assert.ok(existsSync(join(project,'report-count')),'same Run readback attempted');
});
