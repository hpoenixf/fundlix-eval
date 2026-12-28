// Score snapshots from existing public CLI reports, or run the bundled offline demonstration.
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';
import { promisify } from 'node:util';
import { collect, prepare } from './prepare-cli-smoke.mjs';
import { scoreFundlix } from './score-fundlix.mjs';
import { freezeSelection, pairFrozen, selectionJson } from './frozen-selection.mjs';
import { matrixMarkdown, planMatrix } from './comparison-matrix.mjs';
import { readJson } from './native-report-adapter.mjs';
import { validateResult } from './report-ci.mjs';
import { terminalZhPeriodMode } from './evaluate.mjs';

const path = name => fileURLToPath(new URL(name, import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const runChild = promisify(execFile);
const writeNew = (file,data) => writeFile(file,data,{ flag:'wx',mode:0o600 });

async function exists(file) {
  try { await stat(file); return true; }
  catch (e) { if (e?.code === 'ENOENT') return false; throw e; }
}

async function exactFile(file, data) {
  const temp = file + '.' + randomUUID() + '.pending';
  await writeNew(temp,data);
  try {
    // Link the completed bytes without replacing a previous immutable snapshot.
    try { await link(temp,file); }
    catch(e) {
      if (e?.code !== 'EEXIST') throw e;
      if (!(await readFile(file)).equals(Buffer.from(data))) throw Error('SNAPSHOT_CONFLICT');
    }
  } finally { await unlink(temp); }
}

async function persistReports(directory, files) {
  if (!await exists(directory)) {
    const temp = await mkdtemp(directory + '.pending-');
    try {
      for (const [name,bytes] of files) await writeNew(join(temp,name),bytes);
      try { await rename(temp,directory); }
      catch(e) { if (!['EEXIST','ENOTEMPTY'].includes(e?.code)) throw e; }
    } finally { await rm(temp,{recursive:true,force:true}); }
  }
  for (const [name,bytes] of files) {
    if (!(await readFile(join(directory,name))).equals(Buffer.from(bytes))) throw Error('SNAPSHOT_CONFLICT');
  }
}

async function score(directory) {
  const { manifest, reportHashes, casebookSha256, version, selectionFile } = await collect(directory);
  const nativeBook = '../examples/native/v1.4-cli-cases' + (version==='2'?'-v2':'') + '.json';
  const selection = selectionFile===undefined?undefined:(await readJson(selectionFile,{rejectDuplicateKeys:true})).sha256;
  const fingerprint = hash(json({manifest,casebookSha256,reportHashes,...(selection?{selection}:{})}));
  const manifestFile = join(directory,'manifest.'+fingerprint.slice(0,40)+'.json');
  await exactFile(manifestFile,json(manifest));
  const result = await scoreFundlix(path(nativeBook),manifestFile,undefined,selectionFile);
  const p = JSON.parse(result.provenanceJson);
  if (p.casebookSha256 !== casebookSha256 || p.manifestSha256 !== hash(json(manifest)) ||
    p.selection?.sha256!==selection || p.records.some((r,i)=>r.reportSha256!==reportHashes[i])) throw Error('REPORT_CHANGED_DURING_SCORING');
  return save(directory,result,p,fingerprint,version,'score');
}

async function regrade(directory, filename='manifest.ready.json') {
  if (!/^manifest(?:\.[a-z0-9][a-z0-9-]{0,59})?\.json$/.test(filename)) throw Error('INVALID_MANIFEST_NAME');
  // Use the original sealed bytes, not a reconstructed or re-versioned manifest.
  const selection = join(directory,'selection.json');
  const result = await scoreFundlix(path('../examples/native/v1.4-cli-cases.json'),join(directory,filename),
    path('../examples/native/v1.4-cli-cases-v2.json'),await exists(selection)?selection:undefined);
  const p = JSON.parse(result.provenanceJson);
  if (!p.selection && p.records.length!==10) throw Error('BATCH_MUST_CONTAIN_TEN_CASES');
  const fingerprint = hash(json({operation:'regrade',manifestSha256:p.manifestSha256,
    originals:p.records.map(r=>r.reportSha256),originalCasebookSha256:p.regrade.originalCasebookSha256,
    appliedCasebookSha256:p.casebookSha256,...(p.selection?{selection:p.selection.sha256}:{})}));
  return save(directory,result,p,fingerprint,'2','regrade');
}

async function save(directory,result,p,fingerprint,version,operation) {
  const {summary:scores,results} = JSON.parse(result.resultJson);
  const total = scores.total, captures = p.records.filter(r=>r.reportSha256!==null).length;
  const states = Object.fromEntries(['completed','pending','failed','missing'].map(
    status=>[status,results.filter(r=>r.status===status).length]));
  const synthetic = p.sourceType==='synthetic-fixture';
  const summary = { schema:'fundlix-cli-batch-summary@1', snapshotSha256:fingerprint, sourceType:p.sourceType,operation,
    rubricVersion:version, capturedReports:captures, total, execution:states, scoring:scores,
    provider:{ realRequests:synthetic?0:null, usage:synthetic?'not-applicable':'unknown',
      detail:synthetic?'Offline CLI demonstration. No external model was called.':'Saved native reports only. Requests and usage are not attested by this scorer.' } };
  const out = join(directory,'scores.'+fingerprint);
  await persistReports(out,[['result.json',result.resultJson],['result.md',result.markdown],
    ['provenance.json',result.provenanceJson],['summary.json',json(summary)]]);
  return {...summary, outputDirectory:out};
}

async function demo(directory) {
  try { await prepare(directory,'offline-demo',undefined,'2','synthetic-fixture'); }
  catch (e) { if (e?.code !== 'EEXIST') throw e; }
  const {manifest,version} = await collect(directory);
  if (manifest.sourceType!=='synthetic-fixture' || version!=='2' ||
    manifest.cases.some(c=>c.runId!=='offline-demo-'+c.caseId)) throw Error('DEMO_REQUIRES_SYNTHETIC_BATCH');
  const state = join(directory,'demo-state');
  await mkdir(state,{recursive:true,mode:0o700});
  for (const c of manifest.cases) {
    if (c.report !== null) continue;
    const run = async (op,args=[]) => runChild(process.execPath, [path('./demo-fundlix-cli.mjs'),'run',op,
      '--project',state,'--run',c.runId,...args],{env:{},timeout:10_000,maxBuffer:2*1024*1024});
    const claimed = join(state,c.runId+'.attempt');
    let own = false;
    try { await writeNew(claimed,'Synthetic attempt started. Do not replay submit or work.\n'); own=true; }
    catch(e) { if (e?.code !== 'EEXIST') throw e; }
    // An interrupted / failed attempt can only be read back; it is not a reason to submit again.
    if (own) {
      try {
        await run('submit',['--question',join(directory,'questions',c.caseId+'.txt')]);
        await run('work');
      } catch { /* Keep it unscored unless report below yields the original result. */ }
    }
    let got;
    try { got=await run('report'); }
    catch { continue; } // No saved report: keep the original denominator.
    // A concurrent read can see active just before work finishes. Do not freeze
    // that transient demo state over a completed report another invocation will write.
    if (JSON.parse(got.stdout).status==='active') continue;
    await exactFile(join(directory,'reports',c.caseId+'.report.json'),got.stdout);
  }
  return score(directory);
}

// The original report adapter binds each declared Run and its original
// question/capture to one result row. A matching result digest alone cannot
// make an unrelated or absent capture into evidence for a completed answer.
function nativeRunBindings({ result, provenance }) {
  const expected = new Map(result.results.map(row => [row.caseId, row]));
  const runs = new Set(), prompts = new Map();
  const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const regrade = provenance.regrade;
  if (provenance.schema !== 'fundlix-eval-native-provenance@1' ||
      !Array.isArray(provenance.records) || provenance.records.length !== expected.size ||
      (regrade !== undefined && (regrade?.mode !== terminalZhPeriodMode ||
        regrade.originalRubricVersion !== '1' || regrade.appliedRubricVersion !== '2')))
    throw Error('PAIR_RUN_BINDING_INVALID');
  for (const record of provenance.records) {
    const row = expected.get(record?.caseId);
    if (!row || typeof record.runId !== 'string' ||
        !/^[a-z0-9][a-z0-9._:-]{0,127}$/.test(record.runId) || runs.has(record.runId) ||
        !sha(record.promptSha256) || record.caseVersion !== row.caseVersion ||
        record.rubricVersion !== (regrade?.originalRubricVersion ?? row.rubricVersion) ||
        (regrade !== undefined && regrade.appliedRubricVersion !== row.rubricVersion))
      throw Error('PAIR_RUN_BINDING_INVALID');
    const state = record.state;
    const status = state === 'verified-original-text' ? 'completed'
      : state === 'no-report' || state === 'unresolved' ? 'pending'
      : state === 'failed' || state === 'cancelled' ? 'failed' : null;
    if (status !== row.status ||
        (state === 'no-report' ? record.reportSha256 !== null : !sha(record.reportSha256)) ||
        (state === 'verified-original-text' ? !sha(record.answerSha256) : record.answerSha256 !== null))
      throw Error('PAIR_RUN_BINDING_INVALID');
    expected.delete(record.caseId);
    runs.add(record.runId);
    prompts.set(record.caseId, record.promptSha256);
  }
  return { runs, prompts };
}

async function main(args) {
  const [mode,base,manifestName,seed] = args;
  if(mode==='environment'&&args.length===2){
    const packet=base==='--example'||base==='--example-packet'
      ?await (await import('../examples/environment-comparison.mjs')).environmentExample():(await readJson(base)).doc;
    const output=base==='--example-packet'?packet:await (await import('./environment-comparison.mjs')).compareEnvironments(packet);
    process.stdout.write(selectionJson(output));
    return;
  }
  if (mode==='matrix' && (args.length===4 || args.length===5 && args[4]==='--markdown')) {
    const [book,selection,config] = await Promise.all([readJson(base,{rejectDuplicateKeys:true}),readJson(manifestName,{rejectDuplicateKeys:true}),readJson(seed,{rejectDuplicateKeys:true})]);
    const plan = planMatrix(book.doc,selection.doc,config.doc);
    process.stdout.write(args[4]==='--markdown' ? matrixMarkdown(plan) : json(plan));
    return;
  }
  if (mode==='freeze' && args.length===4) {
    const [book,plan] = await Promise.all([readJson(base,{rejectDuplicateKeys:true}),readJson(manifestName,{rejectDuplicateKeys:true})]);
    process.stdout.write(selectionJson(freezeSelection(book.doc,plan.doc,seed)));
    return;
  }
  if (mode==='pair' && args.length===3) {
    const readScore=async dir=>{
      const [{doc:result,sha256:resultSha256},{doc:provenance}]=await Promise.all(
        ['result.json','provenance.json'].map(name=>readJson(join(dir,name))));
      try { validateResult(result); }
      catch { throw Error('INVALID_OR_UNBOUND_SCORE'); }
      return {result,resultSha256,provenance};
    };
    const [left,right] = await Promise.all([readScore(base),readScore(manifestName)]);
    const paired = pairFrozen(left,right,{includeOutcomeBreakdown:true});
    // Compare declared Run slots, including unscored ones. Independent runs
    // can have identical answer text or scores.
    const leftNative = nativeRunBindings(left), rightNative = nativeRunBindings(right);
    if ([...rightNative.runs].some(id => leftNative.runs.has(id))) throw Error('PAIR_RUN_REUSED');
    if ([...leftNative.prompts].some(([id, prompt]) => rightNative.prompts.get(id) !== prompt))
      throw Error('PAIR_PROMPT_MISMATCH');
    process.stdout.write(json(paired));
    return;
  }
  if (!base || !(['demo','score'].includes(mode) && args.length===2 ||
    mode==='regrade' && [2,3].includes(args.length))) throw Error('USAGE');
  const dir = resolve(base);
  const summary = await (mode==='demo'?demo(dir):mode==='score'?score(dir):regrade(dir,manifestName));
  process.stdout.write(json(summary));
}

if (isMain(import.meta)) {
  main(process.argv.slice(2)).catch(error=>{
    const code=/^[A-Z_]+$/.test(error?.message)?error.message:'INVALID_BATCH_OR_FILES';
    process.stderr.write('Fundlix CLI batch: '+code+(code==='USAGE'
      ? '\n  node src/cli-batch.mjs demo NEW_PRIVATE_DIR\n  node src/cli-batch.mjs score EXISTING_PRIVATE_BATCH'
        + '\n  node src/cli-batch.mjs regrade EXISTING_V1_BATCH [ORIGINAL_MANIFEST.json]'
        + '\n  node src/cli-batch.mjs freeze CASEBOOK.json STRATA.json SEED'
        + '\n  node src/cli-batch.mjs matrix CASEBOOK.json SELECTION.json MATRIX.json [--markdown]'
        + '\n  node src/cli-batch.mjs pair LEFT_SCORE_DIR RIGHT_SCORE_DIR'
        + '\n  node src/cli-batch.mjs environment --example|--example-packet|PACKET.json' : '')+'\n');
    process.exitCode=1;
  });
}
