import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { prepare } from '../src/prepare-cli-smoke.mjs';
import { observe, start } from '../integrations/observe.mjs';
const testDir=dirname(fileURLToPath(import.meta.url));
const template=JSON.parse(await readFile(new URL('../examples/native/lantern.report.json',import.meta.url)));
const releaseBook=JSON.parse(await readFile(new URL('../examples/native/v1.4-cli-cases-v2.json',import.meta.url)));
const casebookFile='release-casebook.json';
const observerPath=fileURLToPath(new URL('../integrations/observe.mjs',import.meta.url));
const hash=s=>createHash('sha256').update(s).digest('hex');
async function prepareAlternate(batch, count=10) {
  // Synthetic fixture with the required release-plan shape, not a product release casebook.
  const groups=['fixed','fixed','fixed','seeded','seeded','seeded','change','change','change','change'];
  const book=structuredClone(releaseBook);
  book.cases=Array.from({length:count},(_,i)=>structuredClone(releaseBook.cases[i%releaseBook.cases.length]));
  for(const [i,c] of book.cases.entries()){
    if(i<3)continue;
    c.id=(groups[i]??'change')+'-'+(i+1);c.prompt='Synthetic alternate question '+(i+1)+'?';
    c.version='3';
    c.rubric.criteria[0].acceptedLines=['Synthetic answer '+(i+1)];
    c.rubric.passPoints=c.rubric.criteria.reduce((sum,criterion)=>sum+criterion.points,0);
  }
  const cases=book.cases.map(c=>({caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,
    promptSha256:hash(c.prompt),runId:'fixture-'+c.id,report:null}));
  const tasks=cases.map(({caseId,runId,promptSha256})=>({caseId,runId,promptSha256,action:'submit',
    questionFile:'questions/'+caseId+'.txt',reportFile:'reports/'+caseId+'.report.json'}));
  const bytes=JSON.stringify(book)+'\n';
  for(const path of [batch,join(batch,'questions'),join(batch,'reports')])await mkdir(path);
  await Promise.all([
    writeFile(join(batch,casebookFile),bytes),
    writeFile(join(batch,'manifest.json'),JSON.stringify({schema:'fundlix-cli-report-manifest@1',sourceType:'synthetic-fixture',cases})),
    writeFile(join(batch,'tasks.json'),JSON.stringify({casebookSha256:hash(bytes),tasks})),
    ...tasks.map((task,i)=>writeFile(join(batch,task.questionFile),book.cases[i].prompt)),
  ]);
  return {tasks,book};
}
async function context(t, alternate=false, count=10) {
  const dir=await mkdtemp(join(testDir,'.observe-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  const batch=join(dir,'batch');
  const {tasks,book}=alternate?await prepareAlternate(batch,count):await prepare(batch,'fixture',undefined,'2','synthetic-fixture');
  async function capture(i, text, mutate=()=>{}) {
    const task=tasks[i], r=structuredClone(template);
    r.runId=task.runId; Object.assign(r.publication.receipt,{runId:r.runId,rootId:r.runId});
    Object.assign(r.answer,{text,sha256:hash(text),bytes:Buffer.byteLength(text)});
    r.publication.content.text=text;mutate(r);
    const dst=join(batch,task.reportFile);await writeFile(dst+'.part', JSON.stringify(r));await rename(dst+'.part',dst);
    return dst;
  }
  return {batch,tasks,capture,book};
}
test('report-arrival changes pending to pass; duplicate notifications and restarts reuse one immutable score',async t=>{
  const {batch,capture}=await context(t), events=[];
  const stop=await start(batch,rows=>events.push(rows),{intervalMs:50});
  try{
    assert.equal(events[0].length,10);assert.ok(events[0].every(r=>r.state==='pending'));
    await capture(0,'Remaining: 285 tokens。');
    for(let i=0;i<100 && events.at(-1)[0].state!=='pass';i++)await delay(20);
    assert.equal(events.at(-1)[0].state,'pass');
  }finally{await stop();}
  const status=events.at(-1), files=await readdir(join(batch,'live-scores'));assert.equal(files.length,1);
  const fp=join(batch,'live-scores',files[0]), before=await readFile(fp);
  await capture(0,'Remaining: 285 tokens。');
  const a=await observe(batch), b=await observe(batch);
  assert.deepEqual(await Promise.all([a.reconcile(),b.reconcile()]),[status,status]);
  assert.deepEqual(await readdir(join(batch,'live-scores')),files);
  assert.deepEqual(await readFile(fp),before);assert.ok(!before.includes('Remaining:'));
});
// Replace only fs.watch registration, not report reads, writes, timers or grading.
async function withWatchError(t, code, callback) {
  const stub=t.mock.method(fs, 'watch', () => { throw Object.assign(Error(code),{code}); });
  syncBuiltinESMExports();
  try { await callback(); assert.equal(stub.mock.callCount(),1); }
  finally { stub.mock.restore(); syncBuiltinESMExports(); }
}

test('timer-only watch recovers from unsupported notifications or exhausted watcher quota',async t=>{
  for(const code of ['ENOSYS','ENOTSUP','ENOSPC','ERR_FEATURE_UNAVAILABLE_ON_PLATFORM']){
    const {batch,capture}=await context(t), events=[];
    await withWatchError(t,code,async()=>{
      const stop=await start(batch,rows=>events.push(rows),{intervalMs:25});
      try{
        assert.ok(events[0].every(row=>row.state==='pending'));
        await capture(0,'Remaining: 285 tokens。');
        for(let i=0;i<100 && events.at(-1)[0].state!=='pass';i++)await delay(20);
        assert.equal(events.at(-1)[0].state,'pass');
        assert.equal((await readdir(join(batch,'live-scores'))).length,1);
      }finally{await stop();}
      const delivered=events.length;
      await capture(1,'not a valid answer');await delay(70);
      assert.equal(events.length,delivered);
      assert.equal((await readdir(join(batch,'live-scores'))).length,1);
    });
  }
});

test('timer fallback does not hide path and permission errors during watch registration',async t=>{
  for(const code of ['ENOENT','EACCES']){
    const {batch}=await context(t);
    await withWatchError(t,code,async()=>{
      await assert.rejects(start(batch,()=>assert.fail('unexpected ready status')),{code});
    });
  }
});

test('a bad original cannot poison another case; a published wrong answer is fail, not pending',async t=>{
  const {batch,capture}=await context(t);
  await capture(0,'Remaining: 285 tokens。',r=>{r.publication.receipt.runId='other-run';});
  await capture(1,'fictional incorrect answer');
  const rows=await (await observe(batch)).reconcile();
  assert.deepEqual([rows[0].state,rows[0].points,rows[0].reason],['unscored',null,'REPORT_PUBLICATION_BINDING']);
  assert.equal(rows[1].state,'fail');assert.equal(rows[1].points,0);
  assert.ok(rows.slice(2).every(r=>r.state==='pending'));
});
test('missing receipts for model usage do not matter; pending native runs do not become passes',async t=>{
  const {batch,capture}=await context(t);
  await capture(0,'Remaining: 285 tokens',r=>{r.status='active';});
  const rows=await (await observe(batch)).reconcile();assert.equal(rows[0].state,'pending');
  assert.deepEqual(await readdir(join(batch,'live-scores')),[]);
});
test('historical v1 is not silently rebound by a live observer',async t=>{
  const dir=await mkdtemp(join(testDir,'.observe-v1-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const batch=join(dir,'old');await prepare(batch,'fixture',undefined,'1','synthetic-fixture');
  await assert.rejects(observe(batch),/INVALID_V2_BINDINGS/);
});

test('explicit alternate v2 ten-case book scores a release-specific original and restarts without duplicating',async t=>{
  const {batch,book,capture}=await context(t,true), events=[];
  await assert.rejects(observe(batch),/INVALID_V2_BINDINGS/);
  const stop=await start(batch,rows=>events.push(rows),{casebookFile,intervalMs:50});
  const changed=book.cases.at(-1);
  const answer=changed.rubric.criteria.map(c=>c.acceptedLines[0]).join(' ');
  // Update exactly one release-specific report using its single bare reference line.
  try{
    assert.ok(events[0].every(r=>r.state==='pending'));
    assert.equal(changed.rubric.criteria.length,1);
    await capture(9,answer+'。');
    for(let i=0;i<100 && events.at(-1)[9].state!=='pass';i++)await delay(20);
    const rows=events.at(-1);
    assert.deepEqual(rows.map(r=>r.caseId),book.cases.map(c=>c.id));
    assert.deepEqual(rows.map(r=>r.state),[...Array(9).fill('pending'),'pass']);
  }finally{await stop();}
  const scoreDir=join(batch,'live-scores'), files=await readdir(scoreDir);
  assert.equal(files.length,1);
  const scoreFile=join(scoreDir,files[0]), before=await readFile(scoreFile,'utf8');
  const captured=JSON.parse(before);
  assert.equal(captured.binding.casebookSha256,hash(await readFile(join(batch,casebookFile))));
  assert.equal(captured.binding.sourceType,'synthetic-fixture');
  assert.equal(captured.answerSha256,hash(answer+'。'));
  assert.equal(captured.binding.caseId,changed.id);
  const scan=JSON.parse(execFileSync(process.execPath,[observerPath,'once',batch,'--casebook',casebookFile],{encoding:'utf8'}));
  assert.deepEqual(scan.rows,events.at(-1));
  assert.deepEqual(await readdir(scoreDir),files);
  assert.equal(await readFile(scoreFile,'utf8'),before);
});
for(const count of [10,20,30])test('explicit frozen release book: '+count+' ordered originals, no implicit pass',async t=>{
  const {batch,book,tasks,capture}=await context(t,true,count);
  const scan=()=>JSON.parse(execFileSync(process.execPath,[observerPath,'once',batch,'--casebook',casebookFile],{encoding:'utf8'}));
  const before=scan();
  assert.equal(before.schema,'fundlix-observed-status@1');
  assert.deepEqual(before.rows,tasks.map(({caseId,runId})=>({caseId,runId,state:'pending'})));
  const i=count-1;
  await capture(i,book.cases[i].rubric.criteria.map(c=>c.acceptedLines[0]).join(' '));
  const after=scan();
  assert.deepEqual(after.rows.slice(0,i),before.rows.slice(0,i));
  assert.deepEqual([after.rows[i].caseId,after.rows[i].runId,after.rows[i].state],[tasks[i].caseId,tasks[i].runId,'pass']);
  assert.deepEqual(scan(),after);
});
test('reject unsupported coherent sizes and inconsistent frozen inventories',async t=>{
  for(const n of [9,11,19,21,29,31]){
    const {batch}=await context(t,true,n);
    await assert.rejects(observe(batch,{casebookFile}),/INVALID_V2_BINDINGS/);
  }
  const {batch}=await context(t,true,20);
  await assert.rejects(observe(batch),/INVALID_V2_BINDINGS/);
  for(const [name,key] of [['manifest.json','cases'],['tasks.json','tasks']]){
    const f=join(batch,name),original=await readFile(f);
    const doc=JSON.parse(original);doc[key].pop();await writeFile(f,JSON.stringify(doc));
    await assert.rejects(observe(batch,{casebookFile}),/INVALID_V2_BINDINGS/);
    await writeFile(f,original);
  }
});
test('rejects changed bytes, wrong order, short batch, duplicate IDs, old rubrics and external paths before scoring',async t=>{
  const {batch,book}=await context(t,true);
  const file=join(batch,casebookFile), tf=join(batch,'tasks.json');
  const tasks=JSON.parse(await readFile(tf,'utf8'));
  const original=await readFile(file,'utf8');
  await writeFile(file,original+' ');
  await assert.rejects(observe(batch,{casebookFile}),/INVALID_V2_BINDINGS/);
  for(const alter of [
    b=>b.cases.reverse(),
    b=>b.cases.pop(),
    b=>{b.cases[1].id=b.cases[0].id;},
    b=>{b.cases[0].id='../outside';},
    b=>{b.cases[0].rubric.version='1';delete b.cases[0].rubric.lineMatch;},
  ]){
    const modified=structuredClone(book);alter(modified);
    const bytes=JSON.stringify(modified)+'\n';
    await writeFile(file,bytes);
    await writeFile(tf,JSON.stringify({...tasks,casebookSha256:hash(bytes)}));
    await assert.rejects(observe(batch,{casebookFile}),/INVALID_V2_BINDINGS/);
  }
  for(const path of ['../release-casebook.json',file,'https://example.invalid/cases.json']){
    await assert.rejects(observe(batch,{casebookFile:path}),/INVALID_CASEBOOK_PATH/);
  }
  await symlink(file,join(batch,'linked.json'));
  await assert.rejects(observe(batch,{casebookFile:'linked.json'}),/INVALID_CASEBOOK_PATH/);
  assert.ok(!(await readdir(batch)).includes('live-scores'));
});

test('running watch detects stale and coherently replaced rubrics without publishing stale scores',async t=>{
  const {batch,book,tasks,capture}=await context(t,true), events=[];
  const stop=await start(batch,rows=>events.push(rows),{intervalMs:50,casebookFile});
  try{
    const waitFor=async reason=>{
      for(let i=0;i<100 && events.at(-1)[0].reason!==reason;i++)await delay(20);
      assert.equal(events.at(-1)[0].reason,reason);
    };
    book.cases[0].rubric.criteria[0].acceptedLines=['new standard'];
    const bytes=JSON.stringify(book)+'\n';
    await writeFile(join(batch,casebookFile),bytes);
    await waitFor('INVALID_V2_BINDINGS');
    await writeFile(join(batch,'tasks.json'),JSON.stringify({casebookSha256:hash(bytes),tasks}));
    await capture(0,'Remaining: 285 tokens。');
    await waitFor('BATCH_CHANGED');
    assert.deepEqual(await readdir(join(batch,'live-scores')),[]);
    assert.equal((await (await observe(batch,{casebookFile})).reconcile())[0].state,'fail');
  }finally{await stop();}
});

test('recompute saved verdicts and refuse modified question bytes and Run bindings',async t=>{
  const {batch,tasks,capture}=await context(t,true);
  const observer=await observe(batch,{casebookFile});
  await capture(0,'wrong');
  const [first]=await observer.reconcile();
  assert.equal(first.state,'fail');
  const score=join(batch,'live-scores',first.key+'.json');
  const doc=JSON.parse(await readFile(score));
  await writeFile(score,JSON.stringify({...doc,verdict:'pass',points:doc.maximum}));
  assert.equal((await observer.reconcile())[0].reason,'INVALID_SAVED_SCORE');
  for(const file of ['tasks.json','manifest.json',tasks[0].questionFile]){
    const path=join(batch,file),before=await readFile(path);
    await writeFile(path,before.toString().replace(tasks[0].runId,'changed')+(file.endsWith('.txt')?'!':''));
    const [row]=await observer.reconcile();
    assert.equal(row.reason,file.endsWith('.txt')?'QUESTION_CHANGED':'INVALID_V2_BINDINGS');
    await writeFile(path,before);
  }
});


for (const signal of ['SIGTERM','SIGINT']) test('installed-style CLI watch handles '+signal+' without orphaning a child',
  {skip:process.platform==='win32',timeout:10000},async t=>{
  const {batch}=await context(t);
  const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  // Keep the first status emit on the stack long enough to signal before
  // start() returns; this reproduces the startup readiness race deterministically.
  const pauseAfterEmit='data:text/javascript,'+encodeURIComponent(`const log=console.log;console.log=(...args)=>{log(...args);Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,250);};`);
  const child=spawn(process.execPath,['--import',pauseAfterEmit,cli,'observe','watch',batch],{stdio:['ignore','pipe','pipe'],detached:true});
  const closed=once(child,'close');
  const lines=createInterface({input:child.stdout});
  t.after(()=>{lines.close();try{process.kill(-child.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}});
  const [line]=await Promise.race([once(lines,'line'),closed.then(()=>{throw Error('OBSERVER_EXITED_BEFORE_READY');})]);
  assert.equal(JSON.parse(line).rows.length,10);
  assert.ok(child.kill(signal)); // signal only the command, not its process group
  const [code,killedBy]=await closed;
  assert.deepEqual([code,killedBy],[0,null]);
  // No descendants can remain in the process group after successful shutdown.
  assert.throws(()=>process.kill(-child.pid,0),{code:'ESRCH'});
});
