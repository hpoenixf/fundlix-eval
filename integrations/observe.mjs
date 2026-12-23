// Opt-in local adapter. A durable report arriving, not a provider usage record, is the event.
import { createHash, randomUUID } from 'node:crypto';
import { watch } from 'node:fs';
import { link, lstat, mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMain } from '../src/is-main.mjs';
import { readJson, project } from '../src/native-report-adapter.mjs';
import { evaluate, terminalZhPeriodMode } from '../src/evaluate.mjs';
const evaluator = 'published-rules@1';
const defaultCasebook = new URL('../examples/native/v1.4-cli-cases-v2.json',import.meta.url);
const digest = value => createHash('sha256').update(value).digest('hex');
const check = (v, code) => { if (!v) throw Error(code); };
const empty = {schema:'fundlix-eval-answers@1', answers:[]};
import { isDeepStrictEqual } from 'node:util';
const errorCode = e => /^[A-Z0-9_]+$/.test(e.message) ? e.message : 'REPORT_UNAVAILABLE';
async function commit(file, data) {
  const tmp = file + '.' + randomUUID() + '.partial';
  await writeFile(tmp, JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});
  try { await link(tmp,file); }
  catch (e) { if (e.code!=='EEXIST') throw e; }
  finally { await unlink(tmp); }
}
async function regularDir(path) {
  check((await lstat(path)).isDirectory() && await realpath(path)===path,'INVALID_BATCH_DIRECTORY');
  return path;
}
async function batchCasebook(root, file) {
  if (file===undefined) return readJson(defaultCasebook);
  // Require an explicit, portable basename inside the private batch directory.
  check(typeof file==='string' && file.endsWith('.json') &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\.json$/.test(file),'INVALID_CASEBOOK_PATH');
  const target=join(root,file);
  check(await realpath(target)===target,'INVALID_CASEBOOK_PATH');
  return readJson(target);
}
// The bundled v2 smoke is ten cases. An explicit release casebook uses the
// frozen task count; release qualification and thresholds belong to the host.
// This integration only observes pre-bound individual reports. It never
// rebinds old captures, submits prompts, runs a judge, or changes prior snapshots.
async function loadBatch(directory, {casebookFile}={}) {
  const root=await realpath(directory), reports=await regularDir(join(root,'reports'));
  const {doc:m}=await readJson(join(root,'manifest.json'));
  const {doc:tasks}=await readJson(join(root,'tasks.json'));
  const {doc:book,sha256:bookHash}=await batchCasebook(root,casebookFile);
  const count=Array.isArray(tasks?.tasks) ? tasks.tasks.length : 0;
  check(m?.schema==='fundlix-cli-report-manifest@1' && ['operator-capture','synthetic-fixture'].includes(m.sourceType) &&
    (casebookFile===undefined ? count===10 : [10,20,30].includes(count)) &&
    Array.isArray(m.cases) && m.cases.length===count && Array.isArray(book?.cases) && book.cases.length===count &&
    tasks.casebookSha256===bookHash,
    'INVALID_V2_BINDINGS');
  // Validate every case first, including those with no reports. In particular,
  // unsafe or duplicate case IDs cannot be used to construct paths.
  try { evaluate(book,empty); }
  catch { throw Error('INVALID_V2_BINDINGS'); }
  check(book.cases.every(c=>c.version.length<=40 && c.prompt.isWellFormed() && !c.prompt.includes('\0') &&
    c.rubric.version==='2' && c.rubric.lineMatch===terminalZhPeriodMode),'INVALID_V2_BINDINGS');
  await regularDir(join(root,'questions'));
  const ids=new Set();
  for (const [i,b] of m.cases.entries()) {
    const c=book.cases[i], t=tasks.tasks[i];
    check(b?.caseId===c.id && b.caseVersion===c.version && b.rubricVersion===c.rubric.version &&
      b.report===null && b.promptSha256===digest(c.prompt) && typeof b.runId==='string' &&
      /^[a-z0-9][a-z0-9._:-]{0,127}$/.test(b.runId) && !ids.has(b.runId) && t?.runId===b.runId &&
      t.caseId===c.id && t.action==='submit' && t.promptSha256===b.promptSha256 &&
      t.reportFile==='reports/'+c.id+'.report.json' && t.questionFile==='questions/'+c.id+'.txt','INVALID_V2_BINDINGS');
    ids.add(b.runId);
    const q=join(root,t.questionFile);check(await realpath(q)===q && (await readFile(q)).equals(Buffer.from(c.prompt,'utf8')),'QUESTION_CHANGED');
  }
  const scores=join(root,'live-scores'); await mkdir(scores,{recursive:true,mode:0o700}); await regularDir(scores);
  async function handle(i) {
    const b=m.cases[i], c=book.cases[i], id={caseId:c.id,runId:b.runId};
    let report;
    try { report=await readJson(join(reports,c.id+'.report.json')); }
    catch (e) { if(e.code==='ENOENT')return {...id,state:'pending'}; throw e; }
    const binding={sourceType:m.sourceType,...id,caseVersion:c.version,rubricVersion:c.rubric.version,
      questionSha256:b.promptSha256,casebookSha256:bookHash,reportSha256:report.sha256,evaluator};
    const key=digest(JSON.stringify(binding)), file=join(scores,key+'.json');
    const {row,source}=project(b,report.doc,report.sha256);
    if(row.status==='pending')return {...id,state:'pending'};
    const result=evaluate({schema:book.schema,cases:[c]},{...empty,answers:[row]}).results[0];
    const expected={schema:'fundlix-observed-score@1',key,binding,answerSha256:source.answerSha256,
      verdict:result.verdict,points:result.points,maximum:result.maximum};
    let saved;
    try { saved=await readJson(file); }
    catch(e) {
      if(e.code!=='ENOENT')throw e;
      await commit(file,expected);
      saved=await readJson(file);
    }
    check(isDeepStrictEqual(saved.doc,expected),'INVALID_SAVED_SCORE');
    return {...id,state:result.verdict,points:result.points,key};
  }
  return {reports,handle,manifest:m,tasks,bookHash};
}

export async function observe(directory, options={}) {
  const initial=await loadBatch(directory,options);
  const {reports,manifest,tasks,bookHash}=initial;
  const invalid=(b,e)=>({caseId:b.caseId,runId:b.runId,state:'unscored',points:null,reason:errorCode(e)});
  return {reports,async reconcile() {
    // Check every frozen input again, even on timer-only scans. A new valid
    // batch belongs to a new observer, never to this watch session.
    let current;
    try {
      current=await loadBatch(directory,options);
      check(current.reports===reports && current.bookHash===bookHash &&
        isDeepStrictEqual(current.manifest,manifest) && isDeepStrictEqual(current.tasks,tasks),
        'BATCH_CHANGED');
    } catch(e) { return manifest.cases.map(b=>invalid(b,e)); }
    return Promise.all(manifest.cases.map(async (b,i)=>{
      try {return await current.handle(i);}
      catch(e){return invalid(b,e);}
    }));
  }};
}
// Timed reconciliation handles missed local filesystem notifications and persisted
// reports after restart. Never watches its own result directory or runs in the publisher.
export async function start(directory, emit, {intervalMs=5000,casebookFile}={}) {
  const observer=await observe(directory,{casebookFile});
  let last='', active, dirty=false, closed=false;
  function kick() {
    dirty=true;
    if(!active)active=(async()=>{try{while(dirty&&!closed){dirty=false;
      const rows=await observer.reconcile(), bytes=JSON.stringify(rows);
      if(bytes!==last){last=bytes;emit(rows);}
    }}finally{active=undefined;}})();
    return active;
  }
  let watcher;
  try { watcher=watch(observer.reports,()=>void kick()); }
  catch(e) {
    // File reads still work when native notifications are unsupported or their OS quota is full.
    if (!['ENOSYS','ENOTSUP','ENOSPC','ERR_FEATURE_UNAVAILABLE_ON_PLATFORM'].includes(e.code)) throw e;
  }
  watcher?.on('error',()=>watcher.close());
  const timer=setInterval(()=>void kick(),intervalMs);
  const close=async()=>{closed=true;clearInterval(timer);watcher?.close();await active;};
  try { await kick(); } catch(e) { await close(); throw e; }
  return close;
}
export async function observeCli(args) {
  const [mode,batch,...extra]=args;
  try {
    check(batch && (extra.length===0 || (extra.length===2 && extra[0]==='--casebook')) &&
      ['once','watch'].includes(mode),'USAGE');
    const options={casebookFile:extra[1]};
    const emit=rows=>console.log(JSON.stringify({schema:'fundlix-observed-status@1',rows}));
    if(mode==='once')emit(await (await observe(batch,options)).reconcile());
    else {
      // Install handlers before start() can emit its first ready status. A
      // supervisor may signal immediately after it reads that line, even
      // while the startup Promise has not yet returned the stop callback.
      let stop, stopping, requested=false;
      const shutdown=()=>{
        requested=true;
        if(stop&&!stopping)stopping=stop().catch(()=>{process.exitCode=1;});
        return stopping;
      };
      process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
      try {
        stop=await start(batch,rows=>{if(!requested)emit(rows);},options);
        if(requested)await shutdown();
      } catch(e) {
        process.removeListener('SIGINT',shutdown);process.removeListener('SIGTERM',shutdown);
        throw e;
      }
    }
  }catch(e){console.error(errorCode(e));process.exitCode=1;}
}

if (isMain(import.meta)) await observeCli(process.argv.slice(2));
