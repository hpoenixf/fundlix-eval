// Portable, read-only version × environment comparison. This does not run
// agents, change scores, prove capture authenticity, or qualify a release.
import { prepareSelection, planFromSelection, selectedCases, selectionJson, assertSelectionMatch } from './selection-plan.mjs';
import { frozenPlan, scorePlan, modelId } from './scored-plan.mjs';

const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const check=(ok,code)=>{if(!ok)throw Error(code);};
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const same=(a,b)=>selectionJson(a)===selectionJson(b);
const utc=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&
  Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const modes={
  'frozen-trace':'Recorded tool trajectory fixed; this does not compare independent search or tool choice.',
  'frozen-world':'Declared source snapshot, cutoff, search index and tool contract fixed per environment; agents may explore differently.',
  'live-paired':'Submitted within a declared common window; live sources and responses are not frozen.'
};
const budgetKeys=['modelRequests','toolCalls','outputTokens','wallMs','costMicrosUsd'];

export async function environmentDigest(text){
  check(typeof text==='string'&&text.isWellFormed(),'INVALID_EVIDENCE_TEXT');
  check(globalThis.crypto?.subtle,'ENVIRONMENT_SHA256_UNAVAILABLE');
  return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),
    b=>b.toString(16).padStart(2,'0')).join('');
}
const hash=x=>environmentDigest(selectionJson(x));
function identity(mode,x){
  if(mode==='frozen-trace')return shape(x,['toolTraceSha256','toolContractSha256'])&&
    digest(x.toolTraceSha256)&&digest(x.toolContractSha256);
  if(mode==='frozen-world')return shape(x,['cutoffUtc','sourceSnapshotSha256','searchIndexSha256','toolContractSha256'])&&
    utc(x.cutoffUtc)&&digest(x.sourceSnapshotSha256)&&digest(x.searchIndexSha256)&&digest(x.toolContractSha256);
  return shape(x,['windowStartUtc','windowEndUtc','toolContractSha256'])&&utc(x.windowStartUtc)&&utc(x.windowEndUtc)&&
    x.windowStartUtc<x.windowEndUtc&&digest(x.toolContractSha256);
}
function validConfig(c){
  check(shape(c,['schema','sourceType','mode','versions','environments','controls','repeats'])&&
    c.schema==='fundlix-eval-environment-config@1'&&['synthetic-fixture','operator-capture'].includes(c.sourceType)&&
    typeof c.mode==='string'&&Object.hasOwn(modes,c.mode)&&Number.isSafeInteger(c.repeats)&&c.repeats>=1&&c.repeats<=20,'INVALID_ENVIRONMENT_CONFIG');
  check(Array.isArray(c.versions)&&c.versions.length===2&&c.versions.every(v=>
    shape(v,['id','artifactSha256'])&&id(v.id)&&digest(v.artifactSha256))&&c.versions[0].id!==c.versions[1].id&&
    c.versions[0].artifactSha256!==c.versions[1].artifactSha256,'INVALID_ENVIRONMENT_VERSIONS');
  check(Array.isArray(c.environments)&&c.environments.length===2&&c.environments.every(e=>
    shape(e,['id','identity'])&&id(e.id)&&identity(c.mode,e.identity))&&c.environments[0].id!==c.environments[1].id&&
    !same(c.environments[0].identity,c.environments[1].identity),'INVALID_ENVIRONMENT_IDENTITIES');
  if(c.mode==='live-paired'){
    const [a,b]=c.environments.map(e=>e.identity);
    check(a.windowEndUtc<=b.windowStartUtc||b.windowEndUtc<=a.windowStartUtc,'OVERLAPPING_ENVIRONMENT_WINDOWS');
  }
  const x=c.controls;
  check(shape(x,['model','modelRevisionSha256','samplingSha256','nonTreatmentConfigSha256','budget'])&&
    modelId(x.model)&&[x.modelRevisionSha256,x.samplingSha256,x.nonTreatmentConfigSha256].every(digest)&&
    shape(x.budget,budgetKeys)&&budgetKeys.every(k=>x.budget[k]===null||(Number.isSafeInteger(x.budget[k])&&x.budget[k]>=0))&&
    budgetKeys.some(k=>x.budget[k]!==null),'INVALID_ENVIRONMENT_CONTROLS');
}

// Use the existing frozen selection and rule scorer in both CLI and browser.
// The new layer records only the extra experimental factors and saved-run bindings.
export async function buildEnvironmentPlan(book,selection,config){
  ({book,selection,config}=structuredClone({book,selection,config}));
  validConfig(config);
  const {inputs,finish}=prepareSelection(book,planFromSelection(selection),selection.seed);
  assertSelectionMatch(same(finish(await Promise.all(inputs.map(environmentDigest))),selection));
  const selected=selectedCases(book,selection),selectionSha256=await hash(selection);
  const cases=await Promise.all(selected.map(async c=>({caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,
    promptSha256:await environmentDigest(c.prompt),rubricSha256:await hash(c.rubric),reviewMode:c.rubric.review?.mode??'offline'})));
  const plan={...config,schema:'fundlix-eval-environment-plan@1',
    selectionSha256,casebookSha256:selection.casebookSha256,cases,plannedQuartets:cases.length*config.repeats,
    plannedResultSlots:4*cases.length*config.repeats,releaseEligible:false};
  const cells=plan.environments.flatMap(e=>plan.versions.map(v=>({versionId:v.id,environmentId:e.id,
    observed:structuredClone({artifactSha256:v.artifactSha256,environmentIdentity:e.identity,controls:plan.controls,selectionSha256})})));
  return {plan,planSha256:await hash(plan),cells,scoreScope:frozenPlan(book,selection,selected,selectionSha256)};
}

export async function sealEnvironmentCapture(record){
  check(record?.schema==='fundlix-eval-environment-capture@1'&&!Object.hasOwn(record,'captureSha256'),'INVALID_ENVIRONMENT_CAPTURE');
  const original=structuredClone(record);
  return {...original,captureSha256:await hash(original)};
}
const cellKey=(v,e,r)=>JSON.stringify([v,e,r]);
const absent=(reason,extra={})=>({comparison:'incomplete',reason,execution:null,verdict:null,originalPoints:null,maximum:null,score:null,...extra});
function savedJson(text){
  if(text===null)return null;
  check(typeof text==='string'&&text.isWellFormed(),'INVALID_EVIDENCE_TEXT');
  try{const value=JSON.parse(text);check(object(value),'INVALID_ENVIRONMENT_EVIDENCE_JSON');return value;}catch{throw Error('INVALID_ENVIRONMENT_EVIDENCE_JSON');}
}
function observedRun(plan,run,c,env,originalAnswerSha256){
  if(!run||run.promptSha256!==c.promptSha256||run.rubricSha256!==c.rubricSha256||
    !digest(originalAnswerSha256)||run.answerSha256!==originalAnswerSha256)return false;
  if(plan.mode!=='live-paired')return true;
  return utc(run.submittedAt)&&env.windowStartUtc<=run.submittedAt&&run.submittedAt<env.windowEndUtc;
}
const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;

export async function compareEnvironments(packet){
  check(shape(packet,['schema','book','selection','config','captures'])&&packet.schema==='fundlix-eval-environment-packet@1'&&
    Array.isArray(packet.captures),'INVALID_ENVIRONMENT_PACKET');
  // Freeze an untouched copy before any asynchronous hashing.
  const {book,selection,config,captures}=structuredClone(packet);
  const {plan,planSha256,cells,scoreScope}=await buildEnvironmentPlan(book,selection,config);
  check(captures.length<=4*plan.repeats,'TOO_MANY_ENVIRONMENT_CAPTURES');
  const captured=new Map(),usedRuns=new Set(),caseMap=new Map(plan.cases.map(c=>[c.caseId,c]));
  for(const record of captures){
    check(shape(record,['schema','planSha256','versionId','environmentId','repeat','sourceType','observed','runs','answersJson','resultJson','captureSha256'])&&
      record.schema==='fundlix-eval-environment-capture@1'&&record.planSha256===planSha256&&
      ['synthetic-fixture','operator-capture'].includes(record.sourceType)&&Number.isSafeInteger(record.repeat)&&record.repeat>=1&&record.repeat<=plan.repeats&&
      Array.isArray(record.runs)&&record.runs.length<=caseMap.size,'INVALID_ENVIRONMENT_CAPTURE');
    const cell=cells.find(x=>x.versionId===record.versionId&&x.environmentId===record.environmentId);
    const key=cellKey(record.versionId,record.environmentId,record.repeat),{captureSha256,...unsigned}=record;
    check(cell&&!captured.has(key),'UNKNOWN_OR_DUPLICATE_ENVIRONMENT_SLOT');
    check(digest(captureSha256)&&await hash(unsigned)===captureSha256,'ENVIRONMENT_CAPTURE_CHANGED');
    const runs=new Map();
    for(const run of record.runs){
      check(shape(run,['caseId','runId','promptSha256','rubricSha256','answerSha256',...(plan.mode==='live-paired'?['submittedAt']:[])])&&
        caseMap.has(run.caseId)&&typeof run.runId==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(run.runId)&&
        !runs.has(run.caseId)&&!usedRuns.has(run.runId),'ENVIRONMENT_RUN_INVALID_OR_REUSED');
      runs.set(run.caseId,run);usedRuns.add(run.runId);
    }
    const rawAnswers=savedJson(record.answersJson),rawResult=savedJson(record.resultJson);
    const answersSha256=record.answersJson===null?null:await environmentDigest(record.answersJson);
    const resultSha256=record.resultJson===null?null:await environmentDigest(record.resultJson);
    const evidence={captureSha256,answersSha256,resultSha256};
    let score=null,resultMismatch=false;
    if(rawAnswers!==null){
      // Re-read the existing deterministic scoring contract; never replace
      // the saved report, and never manufacture a missing saved result.
      const original=scorePlan(scoreScope,rawAnswers);
      if(rawResult!==null){
        const expected=rawResult?.schema==='fundlix-eval-frozen-result@1'?original.receipt:original.report;
        if(same(rawResult,expected))score=original.report;
        else resultMismatch=true;
      }
    }
    const expectedEnvironment=cell.observed.environmentIdentity;
    const controlReason=record.sourceType!==plan.sourceType?'SOURCE_TYPE_MISMATCH':
      !same(record.observed,cell.observed)?'OBSERVED_CONTROLS_MISMATCH':null;
    const rows=new Map();
    for(const c of plan.cases){
      const row=score?.results.find(r=>r.caseId===c.caseId),run=runs.get(c.caseId);
      const original=row?{execution:row.status,verdict:row.verdict,originalPoints:row.points,maximum:row.maximum}:{};
      const answer=rawAnswers?.answers?.find?.(a=>a.caseId===c.caseId);
      const originalAnswerSha256=answer?.status==='completed'?await environmentDigest(answer.answer):null;
      const extra={...original,runId:run?.runId??null,originalAnswerSha256,...evidence};
      const issue=controlReason??(resultMismatch?'SAVED_RESULT_MISMATCH':null)??
        (rawResult!==null&&rawAnswers===null?'ORIGINAL_BYTES_MISSING':null);
      if(issue){rows.set(c.caseId,{...absent(issue,extra),comparison:'unqualified'});continue;}
      if(!rawAnswers||!rawResult){rows.set(c.caseId,absent(rawAnswers?'NO_SAVED_RESULT':'NO_ORIGINAL_ANSWERS',extra));continue;}
      if(!row||row.status!=='completed'||row.verdict==='unscored'||row.points===null){
        rows.set(c.caseId,absent('UNSCORED_OR_INCOMPLETE',extra));continue;
      }
      if(c.reviewMode!=='offline'||row.maximum<=0){
        rows.set(c.caseId,absent('SEMANTIC_SCORING_NOT_SUPPORTED',extra));continue;
      }
      if(!observedRun(plan,run,c,expectedEnvironment,originalAnswerSha256)){
        rows.set(c.caseId,{...absent('RUN_OR_WINDOW_MISMATCH',extra),comparison:'unqualified'});continue;
      }
      // Keep the exact original verdict (including a red-line block) separate
      // from descriptive points. This metric never qualifies a deployment.
      rows.set(c.caseId,{...extra,comparison:'qualified',reason:null,score:100*row.points/row.maximum});
    }
    captured.set(key,rows);
  }
  const quartets=[];
  for(const c of plan.cases)for(let repeat=1;repeat<=plan.repeats;repeat++){
    const readings=cells.map(({versionId,environmentId})=>({versionId,environmentId,
      ...(captured.get(cellKey(versionId,environmentId,repeat))?.get(c.caseId)??absent('NO_CAPTURE',{runId:null,originalAnswerSha256:null,captureSha256:null,answersSha256:null,resultSha256:null}))}));
    const comparison=readings.some(r=>r.comparison==='unqualified')?'unqualified':
      readings.every(r=>r.comparison==='qualified')?'complete':'incomplete';
    quartets.push({caseId:c.caseId,repeat,comparison,readings});
  }
  const means=cells.map(({versionId,environmentId},i)=>{
    const rows=quartets.map(q=>q.readings[i]),qualified=rows.filter(r=>r.comparison==='qualified');
    return {versionId,environmentId,planned:rows.length,qualified:qualified.length,
      unqualified:rows.filter(r=>r.comparison==='unqualified').length,
      incomplete:rows.filter(r=>r.comparison==='incomplete').length,
      originalBlocked:rows.filter(r=>r.verdict==='blocked').length,
      meanScore:qualified.length===rows.length?mean(qualified.map(r=>r.score)):null};
  });
  const completeQuartets=quartets.filter(q=>q.comparison==='complete').length;
  const [a1,b1,a2,b2]=means.map(m=>m.meanScore);
  const effects=completeQuartets===plan.plannedQuartets?{
    versionInFirstEnvironment:b1-a1,versionInSecondEnvironment:b2-a2,
    environmentForFirstVersion:a2-a1,environmentForSecondVersion:b2-b1,
    interaction:(b2-a2)-(b1-a1)}:null;
  return {schema:'fundlix-eval-environment-comparison@1',plan,planSha256,
    evidenceIdentity:plan.sourceType==='synthetic-fixture'?'synthetic-fixture':'declared-observations-not-authenticated',
    limitation:modes[plan.mode],metric:'equal-weight offline rubric points on a 0–100 scale; not final verdicts',
    plannedQuartets:plan.plannedQuartets,completeQuartets,
    incompleteQuartets:quartets.filter(q=>q.comparison==='incomplete').length,
    unqualifiedQuartets:quartets.filter(q=>q.comparison==='unqualified').length,
    means,effects,quartets,releaseEligible:false};
}
