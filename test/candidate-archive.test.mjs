import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare } from '../src/prepare-cli-smoke.mjs';
import { fingerprint, grade, inspectEvidence, inspectRun } from '../integrations/candidate.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = (file, value) => writeFileSync(file, JSON.stringify(value)+'\n', {mode:0o600});
const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs', import.meta.url));
const load = name => readFileSync(new URL('../examples/native/'+name, import.meta.url));
function inventory(root, relative = '') {
  const rows = [];
  for(const name of readdirSync(join(root,relative)).sort()) {
    const path = join(relative,name), file = join(root,path), st = lstatSync(file);
    if(st.isDirectory()) rows.push([path,'directory'],...inventory(root,path));
    else rows.push([path,st.mode,st.mtimeMs,hash(readFileSync(file))]);
  }
  return rows;
}

// With an absolute Node executable and an empty PATH, the old checkout/Git
// cannot be used. Explicitly reject any child process, write or fetch from the
// archive reader itself as well. Only the test setup uses a synthetic Git repo.
const readonly='data:text/javascript,'+encodeURIComponent(`
  import fs from 'node:fs';
  import fsp from 'node:fs/promises';
  import child from 'node:child_process';
  import {syncBuiltinESMExports} from 'node:module';
  const deny=()=>{throw Error('ARCHIVE_FIXTURE_SIDE_EFFECT');};
  for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) child[name]=deny;
  for(const name of ['writeFile','writeFileSync','appendFile','appendFileSync','mkdir','mkdirSync','rename','renameSync','unlink','unlinkSync','rm','rmSync','createWriteStream']) fs[name]=deny;
  for(const name of ['writeFile','appendFile','mkdir','rename','unlink','rm']) fsp[name]=deny;
  globalThis.fetch=deny;
  syncBuiltinESMExports();
`);
async function fixture(t,modern=false){
  // Isolated synthetic working directory, no real reports or credentials.
  const parent=join(realpathSync(process.cwd()),'fundlix-results');
  mkdirSync(parent,{recursive:true});
  const root=mkdtempSync(join(parent,'archive-312-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const repo=join(root,'fake-agent'),oldHome=join(root,'old-home'),example=join(root,'old-request');
  for(const path of [repo,oldHome,example])mkdirSync(path,{mode:0o700});
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:oldHome}}).trim();
  git('init','-q');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--allow-empty','-qm','fictional');
  const candidateSha=git('rev-parse','HEAD'),version='9.0.3';
  const request=join(example,'request.json');json(request,{candidateSha,version});
  const run=join(oldHome,'.fundlix-eval',version),batch=join(run,'batch');
  mkdirSync(join(run,'project'),{recursive:true});
  const {tasks}=await prepare(batch,'synthetic-archive',undefined,'2');
  const plan=modern?{schema:'fundlix-release-preflight-plan@3',questionCount:10,minQualified:9,minPassRateBps:9000,cases:tasks}:
    {schema:'fundlix-release-preflight-plan@2',cases:tasks};
  json(join(run,'plan.json'),plan);json(join(run,'project/project.json'),{});
  writeFileSync(join(batch,'release-casebook.json'),load('v1.4-cli-cases-v2.json'));
  const requestSha256=hash(readFileSync(request)),frozenSha256=fingerprint(run);
  json(join(run,'freeze.json'),{candidateSha,request:requestSha256,frozen:frozenSha256});
  const [scored,unknown,unknownReadback]=tasks;
  for(const task of [scored,unknown,unknownReadback])for(const marker of ['reserved','submitted','attempt'])json(join(run,task.caseId+'.'+marker),task.runId);
  const report=JSON.parse(load('lantern.report.json'));
  Object.assign(report,{runId:scored.runId});Object.assign(report.publication.receipt,{runId:scored.runId,rootId:scored.runId});
  json(join(batch,scored.reportFile),report);
  json(join(run,scored.caseId+'.readback'),hash(readFileSync(join(batch,scored.reportFile))));
  json(join(run,scored.caseId+'.sent'),scored.runId);
  assert.equal((await grade(run,0,frozenSha256)).verdict,'pass');
  json(join(batch,unknownReadback.reportFile),{kind:'published-answer',runId:unknownReadback.runId,status:'unknown',code:'REPLY_UNKNOWN'});
  json(join(run,unknownReadback.caseId+'.readback'),hash(readFileSync(join(batch,unknownReadback.reportFile))));
  const expected={candidateSha,requestPath:request};
  const view=await inspectRun(run,expected),evidence=await inspectEvidence(run,expected,scored.caseId);
  assert.deepEqual(view.slots.slice(0,3).map(row=>[row.state,row.verdict]),[['scored','pass'],['send-unknown',null],['no-scored-readback',null]]);
  assert.deepEqual(view.summary,{planned:10,sent:1,retrieved:1,passed:1,...(modern?{minQualified:9,minPassRateBps:9000,blocked:0,unscored:9}:{})});
  const old=mode=>spawnSync(process.execPath,[cli,'candidate',mode,repo,example,...(mode==='evidence'?[scored.caseId]:[])],{env:{PATH:process.env.PATH,HOME:oldHome,USERPROFILE:oldHome},encoding:'utf8'});
  assert.deepEqual(JSON.parse(old('inspect').stdout),view);
  assert.deepEqual(JSON.parse(old('evidence').stdout),evidence);
  const cold=join(root,'offline');mkdirSync(cold);const dir=join(cold,'original-archive'),movedRequest=join(cold,'request.json');
  renameSync(run,dir);renameSync(request,movedRequest);rmSync(repo,{recursive:true});
  const home=join(cold,'home'),path=join(cold,'empty-path');mkdirSync(home);mkdirSync(path);
  const env={PATH:path,HOME:home,USERPROFILE:home,NODE_OPTIONS:'--import='+readonly};
  const original=spawnSync(process.execPath,[cli,'candidate','inspect',repo,example],{env,cwd:cold,encoding:'utf8'});
  assert.equal(original.status,2);assert.equal(original.stdout,'');
  const args=[dir,movedRequest,candidateSha,requestSha256,frozenSha256];
  const read=(mode,overrides=args,tail=[])=>spawnSync(process.execPath,[cli,'candidate',mode,...overrides,...tail],{env,cwd:cold,encoding:'utf8'});
  return {root,cold,dir,movedRequest,args,read,view,evidence,scored,unknown,unknownReadback};
}

for(const modern of [false,true])test(`archived candidate ${modern?'modern':'legacy'} reads the same frozen original and preserves unknown without Git, Agent or writes`, async t=>{
  const f=await fixture(t,modern),before=inventory(f.cold);
  const read=f.read('archive-inspect');assert.equal(read.status,0,read.stderr);
  assert.deepEqual(JSON.parse(read.stdout),f.view);
  assert.doesNotMatch(read.stdout,/Remaining: 285 tokens|"question"|"answer"/);
  assert.deepEqual(JSON.parse(f.read('archive-evidence',f.args,[f.scored.caseId]).stdout),f.evidence);
  for(const task of [f.unknown,f.unknownReadback]) {
    const denied=f.read('archive-evidence',f.args,[task.caseId]);assert.equal(denied.status,2);assert.equal(denied.stdout,'');
  }
  assert.deepEqual(inventory(f.cold),before,'archive view never modifies any file, marker or HOME');
});

test('archive refuses wrong independently registered digests, missing input and explicit evidence for corrupt capture', async t=>{
  const f=await fixture(t);
  const refusal=result=>{assert.equal(result.status,2,result.stderr);assert.equal(result.stdout,'');};
  await assert.rejects(inspectRun(f.dir,{candidateSha:f.args[2],requestPath:f.movedRequest,boundedArchive:true}),/INVALID_ARCHIVE_REGISTRATION/);
  await assert.rejects(grade(f.dir,0,f.args[4],{boundedArchive:true}),/ARCHIVE_READ_ONLY/);
  for(const [i,len] of [[2,40],[3,64],[4,64]]) {
    const args=[...f.args];args[i]='0'.repeat(len);
    refusal(f.read('archive-inspect',args));refusal(f.read('archive-evidence',args,[f.scored.caseId]));
  }
  refusal(f.read('archive-inspect',f.args.slice(0,-1)));
  refusal(f.read('archive-inspect',f.args,['--gate']));
  const wrong=join(f.cold,'wrong-request.json');cpSync(f.movedRequest,wrong);
  writeFileSync(wrong,readFileSync(wrong,'utf8')+' ');
  refusal(f.read('archive-inspect',[f.dir,wrong,...f.args.slice(2)]));
  const frozenInput=join(f.dir,'batch',f.scored.questionFile),bytes=readFileSync(frozenInput);
  rmSync(frozenInput);refusal(f.read('archive-inspect'));writeFileSync(frozenInput,bytes);
  // A self-consistent replacement archive cannot use its own changed freeze
  // digest as authority: the independently recorded original remains binding.
  const pinFile=join(f.dir,'freeze.json'),pin=JSON.parse(readFileSync(pinFile));
  writeFileSync(frozenInput,'changed fictional question');
  json(pinFile,{...pin,frozen:fingerprint(f.dir)});
  refusal(f.read('archive-inspect'));refusal(f.read('archive-evidence',f.args,[f.scored.caseId]));
  writeFileSync(frozenInput,bytes);json(pinFile,pin);
  if(process.platform!=='win32') {
    const outside=join(f.cold,'outside-frozen-question.txt');writeFileSync(outside,bytes);
    rmSync(frozenInput);symlinkSync(outside,frozenInput);
    refusal(f.read('archive-inspect'));rmSync(frozenInput);writeFileSync(frozenInput,bytes);
    const marker=join(f.dir,f.unknown.caseId+'.attempt'),outsideMarker=join(f.cold,'outside-marker.json');
    const originalMarker=readFileSync(marker);writeFileSync(outsideMarker,originalMarker);
    rmSync(marker);symlinkSync(outsideMarker,marker);
    refusal(f.read('archive-inspect'));rmSync(marker);writeFileSync(marker,originalMarker);
  }

  const original=join(f.dir,'batch',f.scored.reportFile),report=readFileSync(original);
  rmSync(original);
  const before=inventory(f.cold),view=JSON.parse(f.read('archive-inspect').stdout);
  assert.equal(view.slots[0].verdict,null);assert.equal(view.summary.passed,0);
  refusal(f.read('archive-evidence',f.args,[f.scored.caseId]));assert.deepEqual(inventory(f.cold),before);
  writeFileSync(original,report);writeFileSync(original,readFileSync(original,'utf8')+' ');
  const corrupted=JSON.parse(f.read('archive-inspect').stdout);
  assert.equal(corrupted.slots[0].state,'unverified-capture');assert.equal(corrupted.slots[0].verdict,null);
  refusal(f.read('archive-evidence',f.args,[f.scored.caseId]));
});
