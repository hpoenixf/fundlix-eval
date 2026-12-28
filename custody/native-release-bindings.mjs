// Read-only, synthetic native evidence adapter. Rebuild receipt inputs from
// the independently frozen native artifacts, never from a signed receipt.
import {createHash} from 'node:crypto';
import {existsSync,realpathSync,lstatSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {candidateRule,fingerprint,grade} from '../integrations/candidate.mjs';
import {readBoundedNativeBytes,readBoundedNativeJson,validRunId} from '../src/native-report-adapter.mjs';
import {verifySelection,selectionJson} from '../src/frozen-selection.mjs';
import {releaseRowsDigest} from './release-receipt.mjs';

const check=(ok,code)=>{if(!ok)throw Error(code);};
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>hash(selectionJson(x));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,ks)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const nativeOrigin='synthetic-fixture';

async function file(dir,name,optional=false){
  const path=join(dir,name);
  check(realpathSync(dirname(path))===dirname(path),'NATIVE_RECEIPT_INPUT_MOVED');
  let info;
  try{info=lstatSync(path);}catch(e){if(optional&&e?.code==='ENOENT')return null;throw e;}
  check(info.isFile()&&!info.isSymbolicLink()&&realpathSync(path)===path,'NATIVE_RECEIPT_INPUT_MOVED');
  return readBoundedNativeJson(path);
}

function sameTask(t,p,c,m){
  return exact(t,['caseId','runId','promptSha256','questionFile','reportFile','action'])&&
    /^[a-z][a-z0-9-]{0,63}$/.test(t.caseId)&&t.caseId===p.caseId&&c.id===p.caseId&&
    c.version===p.caseVersion&&c.rubric.version===p.rubricVersion&&
    hash(c.prompt)===p.promptSha256&&digest(c.rubric)===p.rubricSha256&&
    t.promptSha256===p.promptSha256&&validRunId(t.runId)&&t.action==='submit'&&
    t.questionFile==='questions/'+p.caseId+'.txt'&&t.reportFile==='reports/'+p.caseId+'.report.json'&&
    isDeepStrictEqual(m,{caseId:p.caseId,caseVersion:p.caseVersion,rubricVersion:p.rubricVersion,promptSha256:p.promptSha256,runId:t.runId,report:null});
}

async function markers(dir,t){
  const out={};
  for(const name of ['reserved','submitted','attempt','sent','readback']){
    const a=await file(dir,t.caseId+'.'+name,true);
    if(a)check(name==='readback'?hex(a.doc):a.doc===t.runId,'NATIVE_RECEIPT_MARKER_MISMATCH');
    out[name]=a;
  }
  check((!out.submitted||out.reserved)&&(!out.attempt||out.submitted)&&(!(out.sent||out.readback)||out.attempt),'NATIVE_RECEIPT_MARKER_ORDER');
  return out;
}
const markerDigests=m=>Object.fromEntries(Object.entries(m).map(([key,value])=>[key,value?.sha256??null]));

async function inspectSlot(dir,t,index,frozen,slot){
  const first=await markers(dir,t),dispatched=first.sent?'sent':first.attempt?'unknown':'not_sent';
  const report=await file(dir,'batch/'+t.reportFile,true);
  // A report without the original durable readback is not accepted by the
  // existing candidate observer. Never use a guessed report or invent a send.
  check(!first.readback||!report||first.readback.doc===report.sha256,'NATIVE_RECEIPT_READBACK_CHANGED');
  let score=null;
  if(first.readback&&report){
    // Same candidate grader as the operator, source type explicitly synthetic
    // and persist=false. It checks original publication and saved score bytes.
    score=await grade(dir,index,frozen,{persist:false,sourceType:nativeOrigin});
  }
  // Native scoring can recover an original despite lost work acknowledgement,
  // but only an explicit sent marker is a sent slot in this receipt contract.
  // Preserve unknown attempt exposure; don't attach a scored receipt to it.
  const complete=dispatched==='sent'&&score?.source?.state==='verified-original-text';
  check(!complete||score.source.reportSha256===report.sha256,'NATIVE_RECEIPT_CAPTURE_CHANGED');
  const evidence=complete?score:null;
  const row={caseId:t.caseId,runId:t.runId,rubricSha256:slot.rubricSha256,dispatch:dispatched,
    attemptSha256:first.attempt?.sha256??null,captureSha256:evidence?.source.reportSha256??null,
    answerSha256:evidence?.source.answerSha256??null,evidenceSha256:evidence?digest(evidence):null,
    score:evidence&&['pass','fail','blocked'].includes(evidence.verdict)?{verdict:evidence.verdict,points:evidence.points}:null,
    usage:null, // native report contract explicitly does not attest provider usage
    runtimeHealthy:false, // an original text answer is not independent behavior evidence
    flowHealthy:complete};
  const state={caseId:t.caseId,runId:t.runId,markerSha256s:markerDigests(first),reportSha256:report?.sha256??null,
    scoreSha256:score?digest(score):null};
  check(isDeepStrictEqual(first,await markers(dir,t))&&
    (await file(dir,'batch/'+t.reportFile,true))?.sha256===report?.sha256,'NATIVE_RECEIPT_SNAPSHOT_CHANGED');
  return {row,state};
}

// The caller independently supplies the reviewed #283 plan plus original
// native freeze/request and terminal evidence custody. Nothing is copied from
// an envelope. Only synthetic native fixtures are admitted in this slice.
export async function rebuildNativeReceiptBindings(directory,context){
  check(exact(context,['plan','nativeFrozenSha256','requestSha256'])&&hex(context.nativeFrozenSha256)&&hex(context.requestSha256)&&
    context.plan?.namespace===nativeOrigin,'NATIVE_RECEIPT_CONTEXT');
  const {plan,nativeFrozenSha256:frozen,requestSha256}=structuredClone(context);
  const dir=resolve(directory),writer=dir+'.writer';
  check(realpathSync(dir)===dir&&!existsSync(writer),'NATIVE_RECEIPT_WRITER_OR_PATH');
  // Refuse operator-capture directories before opening their bank, project,
  // question or report files, even if handed a synthetic context by mistake.
  const manifest=await file(dir,'batch/manifest.json');
  check(manifest.doc?.sourceType===nativeOrigin,'NATIVE_RECEIPT_SOURCE_TYPE');
  const pin=await file(dir,'freeze.json'),native=await file(dir,'plan.json'),bank=await file(dir,'bank.json'),
    projected=await file(dir,'batch/release-casebook.json'),tasks=await file(dir,'batch/tasks.json');
  check(exact(pin.doc,['candidateSha','request','frozen'])&&pin.doc.candidateSha===plan.candidate?.commit&&pin.doc.request===requestSha256&&pin.doc.frozen===frozen&&
    fingerprint(dir,{bounded:true})===frozen,'NATIVE_RECEIPT_FROZEN_CHANGED');
  const p=native.doc,policy=candidateRule(p);
  check(p.schema==='fundlix-release-preflight-plan@3'&&p.version===plan.version&&p.candidateSha===plan.candidate.commit&&p.candidateTree===plan.candidate.tree&&
    p.profile?.model===plan.modelRevision&&p.profile.maxRequestsPerCase===1&&p.profile.maxRequestsPerVersion===plan.policy?.maxRequestsPerVersion&&
    policy.planned===plan.policy.questionCount&&policy.minQualified===plan.policy.minimumQualified&&
    p.eval?.sourceCommit===plan.evalRevision&&bank.sha256===p.eval.casebookSha256&&bank.sha256===plan.casebookSha256&&
    p.eval.selectionSha256===plan.selectionSha256&&digest(p.selection)===plan.selectionSha256&&tasks.sha256===plan.tasksSha256,'NATIVE_RECEIPT_PLAN_MISMATCH');
  const chosen=verifySelection(p.selection,bank.doc),byId=new Map(chosen.map(c=>[c.id,c]));
  const nativeTasks=tasks.doc.tasks,book=projected.doc,items=manifest.doc.cases;
  check(exact(tasks.doc,['casebookSha256','tasks'])&&tasks.doc.casebookSha256===projected.sha256&&
    exact(manifest.doc,['schema','sourceType','cases'])&&manifest.doc.schema==='fundlix-cli-report-manifest@1'&&manifest.doc.sourceType===nativeOrigin&&
    exact(book,['schema','cases'])&&book.schema===bank.doc.schema&&Array.isArray(book.cases)&&Array.isArray(nativeTasks)&&Array.isArray(items)&&
    Array.isArray(plan.slots)&&[chosen,book.cases,nativeTasks,items,plan.slots].every(x=>x.length===policy.planned),'NATIVE_RECEIPT_BATCH_SHAPE');
  const used=new Set(),runs=new Set();
  for(const [i,n] of p.cases.entries()){
    const c=book.cases[i],t=nativeTasks[i],slot=plan.slots[i];
    check(c&&t&&slot&&byId.has(n.caseId)&&!used.has(n.caseId)&&!runs.has(t.runId)&&isDeepStrictEqual(c,byId.get(n.caseId))&&
      sameTask(t,n,c,items[i])&&slot.caseId===t.caseId&&slot.runId===t.runId&&slot.rubricSha256===n.rubricSha256&&
      slot.passPoints===c.rubric.passPoints&&slot.maximum===c.rubric.criteria.reduce((total,x)=>total+x.points,0)&&
      hash(readBoundedNativeBytes(join(dir,'batch',t.questionFile)))===n.promptSha256,'NATIVE_RECEIPT_SLOT_BINDING');
    used.add(n.caseId);runs.add(t.runId);
  }
  const result=[];
  for(const [i,t] of nativeTasks.entries())result.push(await inspectSlot(dir,t,i,frozen,plan.slots[i]));
  // Candidate's writer is not acquired by this reader (no side effect). A
  // second bounded projection and exact fingerprint reject observed drift.
  check(!existsSync(writer)&&fingerprint(dir,{bounded:true})===frozen,'NATIVE_RECEIPT_SNAPSHOT_CHANGED');
  for(const [i,t] of nativeTasks.entries())
    check(isDeepStrictEqual(result[i],await inspectSlot(dir,t,i,frozen,plan.slots[i])),'NATIVE_RECEIPT_SNAPSHOT_CHANGED');
  check(!existsSync(writer)&&fingerprint(dir,{bounded:true})===frozen&&
    (await file(dir,'freeze.json')).sha256===pin.sha256&&(await file(dir,'bank.json')).sha256===bank.sha256,'NATIVE_RECEIPT_SNAPSHOT_CHANGED');
  const rows=result.map(x=>x.row),rowsSha256=releaseRowsDigest(plan,rows);
  const sent=plan.ledgerBefore.sent+rows.filter(r=>r.dispatch==='sent').length,
    unknown=plan.ledgerBefore.unknown+rows.filter(r=>r.dispatch==='unknown').length;
  const terminal={schema:'fundlix-eval-synthetic-native-marker-projection@1',nativeFrozenSha256:frozen,planSha256:digest(plan),
    ledgerBeforeSha256:plan.ledgerBefore.sha256,sent,unknown,slots:result.map(x=>x.state)};
  const ledgerAfter={sha256:digest(terminal),sent,unknown};
  return {schema:'fundlix-eval-native-release-bindings@1',namespace:nativeOrigin,nativeFrozenSha256:frozen,planSha256:digest(plan),
    rows,rowsSha256,ledgerAfter,ledgerAfterSha256:ledgerAfter.sha256,ledgerScope:'synthetic-native-marker-projection',
    historicalLedgerVerified:false,providerExecution:'unverified',usageVerified:false,runtimeHealthVerified:false,
    flowEvidence:'local-marker-continuity-only',externalArtifactActivationVerified:false,releaseEligible:false};
}
