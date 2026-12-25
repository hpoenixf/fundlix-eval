// Prepare and inspect distinct primary/failed-case review phases over the same
// frozen originals, using the existing advisory executor for each. No calls here.
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,realpathSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {readJson} from '../src/native-report-adapter.mjs';
import {selectionJson} from '../src/selection-plan.mjs';
import {evaluate,reviewRequirements} from '../src/evaluate.mjs';
import {liveRoute} from '../src/agents-providers.mjs';
import {judgePromptSha256,inspectJudge,previewJudge,runJudgeOne,ordinaryJudgeExposure} from './judge-execute.mjs';
import {acquireWriter} from '../src/native-operator.mjs';
import {bindInputs} from './judge-reconcile.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const bytes=x=>JSON.stringify(x,null,2)+'\n';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const require=(ok,code)=>{if(!ok)throw Error(code);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(x);
const phaseNames=['initial','failureReview'];
const failureKinds=['RULE_RED_LINE','OFFLINE_FAILED','LLM_CONTRADICTED','LLM_UNSUPPORTED'];
const obligationPath=(ctx,caseId)=>join(ctx.dir,'review-obligation-'+caseId+'.json');
const registrationPath=(ctx,caseId,phase)=>join(ctx.dir,'review-phase-'+caseId+'-'+phase+'.json');
const phaseDirectory=(ctx,caseId,phase)=>join(ctx.dir,'review-'+caseId+'-'+phase);
const validConfig=v=>shape(v,['modelRevision','maxOutputTokens'])&&Number.isSafeInteger(v.maxOutputTokens)&&v.maxOutputTokens>=256&&v.maxOutputTokens<=32768&&
  liveRoute([{model:v.modelRevision}]).provider==='openai';

async function load(directory){
  const dir=realpathSync(resolve(directory));
  require(process.platform==='win32'||(statSync(dir).mode&0o077)===0,'JUDGE_PRIVATE_DIRECTORY_REQUIRED');
  const [b,a,c,p]=await Promise.all(['cases','answers','captures','review'].map(x=>readJson(join(dir,x+'.json'))));
  const book=b.doc,answers=a.doc,captures=c.doc,policy=p.doc,report=evaluate(book,answers);
  require(shape(policy,['schema','sourceType','initial','failureReview'])&&policy.schema==='fundlix-eval-review-workflow@1'&&
    ['synthetic-fixture','operator-capture'].includes(policy.sourceType),'REVIEW_CONFIG');
  for(const phase of phaseNames){
    const v=policy[phase];
    if(v===null)continue;
    require(validConfig(v),'REVIEW_CONFIG');
  }
  require(shape(captures,['schema','sourceType','items'])&&captures.schema==='fundlix-eval-review-captures@1'&&captures.sourceType===policy.sourceType&&
    Array.isArray(captures.items)&&captures.items.length===book.cases.length,'REVIEW_CAPTURE_SCOPE');
  const raw=new Map(answers.answers.map(x=>[x.caseId,x])),cases=new Map(book.cases.map(x=>[x.id,x]));
  const bindings=new Map(),runs=new Set();
  for(const x of captures.items){
    require(shape(x,['caseId','caseVersion','rubricVersion','runId','answerSha256','sources'])&&id(x.runId)&&!runs.has(x.runId)&&!bindings.has(x.caseId),'REVIEW_CAPTURE_BINDING');
    const c=cases.get(x.caseId),a=raw.get(x.caseId);
    const answer=a?.status==='completed'?a.answer:null;
    require(c&&c.version===x.caseVersion&&c.rubric.version===x.rubricVersion&&x.answerSha256===(answer===null?null:hash(answer))&&
      Array.isArray(x.sources)&&x.sources.length<=20&&x.sources.every(s=>shape(s,['sourceId','text'])&&id(s.sourceId)&&typeof s.text==='string'&&s.text.trim().length>0&&s.text.length<=50000&&s.text.isWellFormed()&&!s.text.includes('\0'))&&
      new Set(x.sources.map(s=>s.sourceId)).size===x.sources.length,'REVIEW_CAPTURE_BINDING');
    runs.add(x.runId);bindings.set(c.id,{capture:x,answer});
  }
  // Freeze immutable originals separately from route availability. Each phase
  // pins its selected model and output bound when first prepared; a previously
  // unavailable model can be configured, but never replace an occupied phase.
  const workflowSha256=hash(JSON.stringify([b.sha256,a.sha256,c.sha256,policy.sourceType]));
  const seal={schema:'fundlix-eval-review-workflow-seal@1',workflowSha256,casesSha256:b.sha256,answersSha256:a.sha256,capturesSha256:c.sha256,sourceType:policy.sourceType};
  const sealPath=join(dir,'review.seal.json'),sealed=existsSync(sealPath);
  if(sealed)require((await readJson(sealPath)).sha256===hash(bytes(seal)),'REVIEW_WORKFLOW_CHANGED');
  else require(!readdirSync(dir).some(name=>/^review-(?:.*-(initial|failureReview)|obligation-.*\.json|phase-.*\.json)$/.test(name)),'REVIEW_WORKFLOW_SEAL_MISSING');
  return {dir,book,report,policy,cases,bindings,workflowSha256,configSha256:p.sha256,seal,sealPath,sealed};
}
function phaseInput(ctx,caseId,phase,cfg=ctx.policy[phase]){
  const c=ctx.cases.get(caseId),{capture,answer}=ctx.bindings.get(caseId);
  require(answer!==null,'REVIEW_ORIGINAL_MISSING');
  require(cfg!==null,'REVIEW_MODEL_UNAVAILABLE');
  const itemId='case-review',criterionId='case-review';
  // Explicit semantic authorship for new questions; legacy failures reuse the
  // existing rubric and reference lines, treating equivalent meaning as valid.
  const criterion=c.rubric.review?.criterion??'Judge the original response against the intended meaning of this rubric, not the exact wording: '+JSON.stringify({
    criteria:c.rubric.criteria,redLines:c.rubric.redLines,passPoints:c.rubric.passPoints});
  require(criterion.length<=4000,'REVIEW_CRITERION_TOO_LARGE');
  const rubric={schema:'fundlix-eval-live-judge-rubric@1',revision:c.rubric.version+'-'+phase,maxOutputTokens:cfg.maxOutputTokens,
    criteria:[{itemId,caseId,caseVersion:c.version,criterionId,question:c.prompt,questionSha256:hash(c.prompt),criterion}]};
  const plan={schema:'fundlix-eval-advisory-plan@1',sourceType:ctx.policy.sourceType,
    judge:{modelRevision:cfg.modelRevision,promptSha256:judgePromptSha256,rubricSha256:hash(bytes(rubric))},
    items:[{itemId,caseId,caseVersion:c.version,criterionId,runId:capture.runId,risk:c.rubric.redLines.length?'high':'standard',
      answerSha256:capture.answerSha256,sources:capture.sources.map(s=>({sourceId:s.sourceId,sha256:hash(s.text)}))}]};
  const originals={schema:'fundlix-eval-advisory-originals@1',sourceType:ctx.policy.sourceType,items:[{itemId,answer,sources:capture.sources}]};
  bindInputs(plan,hash(bytes(plan)),originals);
  // Identity is stable per original case/phase; editing inputs does not permit a
  // new send in the same workflow. The two phases never share an attempt.
  return {directory:phaseDirectory(ctx,caseId,phase),itemId,files:{plan,rubric,originals}};
}
function phaseRegistration(ctx,caseId,phase,recipe){
  return {schema:'fundlix-eval-review-phase-registration@1',workflowSha256:ctx.workflowSha256,caseId,phase,
    modelRevision:recipe.files.plan.judge.modelRevision,maxOutputTokens:recipe.files.rubric.maxOutputTokens,
    planSha256:hash(bytes(recipe.files.plan)),rubricSha256:hash(bytes(recipe.files.rubric)),originalsSha256:hash(bytes(recipe.files.originals))};
}
async function verifyPhase(ctx,caseId,phase,recipe){
  require(realpathSync(recipe.directory)===recipe.directory,'REVIEW_PHASE_CHANGED');
  const registered=await readJson(registrationPath(ctx,caseId,phase));
  require(registered.sha256===hash(bytes(phaseRegistration(ctx,caseId,phase,recipe))),'REVIEW_PHASE_CHANGED');
  for(const [name,doc] of Object.entries(recipe.files))
    require((await readJson(join(recipe.directory,name+'.json'))).sha256===hash(bytes(doc)),'REVIEW_PHASE_CHANGED');
}
// Read an occupied phase using its original registered model and output bound,
// not the operator's next-phase configuration. Reconstruct only from its
// frozen originals and recheck the registration plus all three phase files.
async function registeredPhase(ctx,caseId,phase,registration){
  const {doc:r}=registration??await readJson(registrationPath(ctx,caseId,phase));
  const cfg={modelRevision:r?.modelRevision,maxOutputTokens:r?.maxOutputTokens};
  require(r?.schema==='fundlix-eval-review-phase-registration@1'&&r.caseId===caseId&&r.phase===phase&&
    r.workflowSha256===ctx.workflowSha256&&validConfig(cfg),'REVIEW_PHASE_CHANGED');
  const recipe=phaseInput(ctx,caseId,phase,cfg);
  await verifyPhase(ctx,caseId,phase,recipe);
  return recipe;
}
// Diagnostic evidence describes the Judge phase, not the original answer or
// its financial correctness. Never surface arbitrary exceptions/provider text.
const receiptDiagnostics=Object.freeze({
  JUDGE_BUDGET_WIRE_BOUND_MISMATCH:'budget-evidence',
  JUDGE_RESPONSE_UNCONFIRMED:'judge-response-contract',
  JUDGE_OUTPUT_INVALID:'judge-response-contract',
  JUDGE_EVIDENCE_REQUIRED:'judge-response-contract',
  DECISION_SHAPE:'judge-response-contract',
  DECISION_EVIDENCE_REFERENCE:'judge-response-contract',
});
function reading(state,code,domain){
  return {state,verdict:null,diagnostic:code===null?null:{code,domain}};
}
function receiptDiagnostic(receipt){
  if(receipt.state!=='unknown')return null;
  if(receipt.reason==='UNVERIFIED_ORIGINAL_JUDGE_RECEIPT')
    return {code:'UNVERIFIED_ORIGINAL_JUDGE_RECEIPT',domain:'receipt-evidence'};
  // A saved raw response is verified inside inspectJudge before its reason is
  // used. Without that evidence, absence of response cannot prove timeout,
  // provider failure, an invalid model reply, or the original Agent's fault.
  if(typeof receipt.rawSha256==='string'&&Object.hasOwn(receiptDiagnostics,receipt.reason))
    return {code:receipt.reason,domain:receiptDiagnostics[receipt.reason]};
  return {code:'JUDGE_RESPONSE_UNKNOWN',domain:'unknown'};
}
async function phaseRead(ctx,caseId,phase){
  const occupied=existsSync(phaseDirectory(ctx,caseId,phase))||existsSync(registrationPath(ctx,caseId,phase));
  if(!occupied){
    if(ctx.policy[phase]===null)return reading('unavailable','REVIEW_MODEL_UNAVAILABLE','configuration');
    try{
      phaseInput(ctx,caseId,phase);
      return reading('not-prepared',null,null);
    }catch(error){
      return error?.message==='REVIEW_CRITERION_TOO_LARGE'
        ?reading('unavailable','REVIEW_CRITERION_TOO_LARGE','review-configuration')
        :reading('unavailable','REVIEW_INPUT_UNVERIFIED','input-evidence');
    }
  }
  try{
    const recipe=await registeredPhase(ctx,caseId,phase);
    const receipt=await inspectJudge(recipe.directory,recipe.itemId);
    const preview=await previewJudge(recipe.directory,recipe.itemId);
    // Immutable history is not authorization to start a previously unsent
    // phase. An explicit disable or changed model/bound leaves it unavailable;
    // the original exact preview is usable only when its config is restored.
    const cfg=ctx.policy[phase];
    if(receipt.attempted===false&&(cfg?.modelRevision!==preview.modelRevision||cfg?.maxOutputTokens!==preview.maxOutputTokens))
      return {...(cfg===null?reading('unavailable','REVIEW_MODEL_UNAVAILABLE','configuration'):
        reading('unavailable','REVIEW_PHASE_UNVERIFIED','input-evidence')),modelRevision:preview.modelRevision};
    return {state:receipt.state,verdict:receipt.state==='judged'?receipt.judgments.items[0].verdict:null,previewSha256:preview.previewSha256,
      modelRevision:preview.modelRevision,usage:receipt.usage??null,estimatedMicrosUsd:receipt.estimatedMicrosUsd??null,
      diagnostic:receiptDiagnostic(receipt)};
  }catch{
    // An unverifiable occupied slot is not a fresh model choice.
    return {...reading('unavailable','REVIEW_PHASE_UNVERIFIED','input-evidence'),modelRevision:null};
  }
}
function phaseMetadata(receipt,config){
  return {modelRevision:Object.hasOwn(receipt,'modelRevision')?receipt.modelRevision:config?.modelRevision??null,usage:receipt.usage??null,
    estimatedMicrosUsd:receipt.estimatedMicrosUsd??null,diagnostic:receipt.diagnostic??null};
}
async function state(ctx){
  const initial=reviewRequirements(ctx.book,ctx.report),observed=Object.create(null),attempts=Object.create(null),previews=Object.create(null),phaseMeta=Object.create(null);
  for(const row of initial.rows){
    observed[row.caseId]={};attempts[row.caseId]={};previews[row.caseId]={};phaseMeta[row.caseId]={};
    if(existsSync(obligationPath(ctx,row.caseId))){
      const {doc}=await readJson(obligationPath(ctx,row.caseId));
      require(shape(doc,['schema','workflowSha256','caseId','reasons'])&&doc.schema==='fundlix-eval-failure-review-obligation@1'&&
        doc.workflowSha256===ctx.workflowSha256&&doc.caseId===row.caseId&&Array.isArray(doc.reasons)&&doc.reasons.length>0&&
        doc.reasons.every(x=>failureKinds.includes(x)),'REVIEW_OBLIGATION_CHANGED');
      observed[row.caseId].priorFailureReasons=doc.reasons;
    }
    if(row.initial.required){
      const receipt=await phaseRead(ctx,row.caseId,'initial');
      attempts[row.caseId].initial=receipt.state;observed[row.caseId].initial=receipt.verdict;previews[row.caseId].initial=receipt.previewSha256??null;phaseMeta[row.caseId].initial=phaseMetadata(receipt,ctx.policy.initial);
    }
  }
  const first=reviewRequirements(ctx.book,ctx.report,observed);
  for(const row of first.rows)if(row.failureReview.required){
    const receipt=await phaseRead(ctx,row.caseId,'failureReview');
    attempts[row.caseId].failureReview=receipt.state;observed[row.caseId].failureReview=receipt.verdict;previews[row.caseId].failureReview=receipt.previewSha256??null;phaseMeta[row.caseId].failureReview=phaseMetadata(receipt,ctx.policy.failureReview);
  }
  const result=reviewRequirements(ctx.book,ctx.report,observed);
  return {...result,sealed:ctx.sealed,workflowSha256:ctx.workflowSha256,configSha256:ctx.configSha256,sourceType:ctx.policy.sourceType,rows:result.rows.map(x=>({...x,attempts:attempts[x.caseId],previews:previews[x.caseId],phaseMeta:phaseMeta[x.caseId]}))};
}
export async function inspectReviewWorkflow(directory){return state(await load(directory));}

// Export only a digest projection of an already sealed workflow. The raw
// answers, sources, prompt and rubric stay in the private source directory.
// This shared projection also makes the explicitly fictional documentation example.
export function projectAuditFrame(seal,book,report,captures,rows){
  const results=new Map(report.results.map(r=>[r.caseId,r])),cases=new Map(book.cases.map(c=>[c.id,c]));
  const stats=new Map(rows.map(r=>[r.caseId,r]));
  const projected=captures.items.map(capture=>{
    const c=cases.get(capture.caseId),r=results.get(c.id),review=stats.get(c.id);
    return {caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,runId:capture.runId,
      promptSha256:hash(c.prompt),rubricSha256:hash(selectionJson(c.rubric)),answerSha256:capture.answerSha256,
      sourcesSha256:hash(selectionJson(capture.sources.map(s=>({sourceId:s.sourceId,sha256:hash(s.text)})))),
      minimumRisk:c.rubric.redLines.length?'high':'standard',execution:r.status,ruleVerdict:r.verdict,
      originalPoints:r.points,maximum:r.maximum,passPoints:r.passPoints,mode:review.mode,
      initial:review.initial,failureReview:review.failureReview,pending:review.pending};
  }).sort((a,b)=>a.caseId<b.caseId?-1:a.caseId>b.caseId?1:0);
  const frame={schema:'fundlix-eval-pass-audit-frame@1',seal,rows:projected};
  return {...frame,frameSha256:hash(selectionJson(frame))};
}
export async function inspectAuditFrame(directory,expectedWorkflowSha256){
  const ctx=await load(directory);
  require(ctx.sealed&&ctx.workflowSha256===expectedWorkflowSha256,'REVIEW_WORKFLOW_CHANGED');
  const view=await state(ctx);
  return projectAuditFrame(ctx.seal,ctx.book,ctx.report,{items:[...ctx.bindings.values()].map(x=>x.capture)},view.rows);
}


export async function prepareReviewWorkflow(directory,{expectedWorkflowSha256}={}){
  const root=realpathSync(resolve(directory)),release=acquireWriter(join(root,'.review-workflow.writer'),'REVIEW_WRITER_BUSY');
  try{
  let ctx=await load(root);
  require(expectedWorkflowSha256===undefined||expectedWorkflowSha256===ctx.workflowSha256,'REVIEW_WORKFLOW_CHANGED');
  if(!ctx.sealed){writeFileSync(ctx.sealPath,bytes(ctx.seal),{flag:'wx',mode:0o600,flush:true});ctx=await load(root);}
  const before=await state(ctx);
  const prepared=[],unavailable=[];
  for(const row of before.rows){
    // A demonstrated failure creates a durable mandatory obligation even if
    // budget or provider configuration is unavailable. Never overwrite it.
    if(row.failureReview.required&&!existsSync(obligationPath(ctx,row.caseId)))
      writeFileSync(obligationPath(ctx,row.caseId),bytes({schema:'fundlix-eval-failure-review-obligation@1',workflowSha256:ctx.workflowSha256,caseId:row.caseId,reasons:row.failureReview.reasons}),{flag:'wx',mode:0o600,flush:true});
    for(const phase of phaseNames){
      if(!row[phase].required||row[phase].verdict!==null)continue;
      if(row.attempts[phase]!=='not-prepared'){
        if(row.attempts[phase]==='unavailable')unavailable.push({caseId:row.caseId,phase});
        continue; // never repair, overwrite or replay a consumed phase
      }
      try{
        const recipe=phaseInput(ctx,row.caseId,phase);
        writeFileSync(registrationPath(ctx,row.caseId,phase),bytes(phaseRegistration(ctx,row.caseId,phase,recipe)),{flag:'wx',mode:0o600,flush:true});
        mkdirSync(recipe.directory,{mode:0o700});
        for(const [name,doc] of Object.entries(recipe.files))
          writeFileSync(join(recipe.directory,name+'.json'),bytes(doc),{flag:'wx',mode:0o600,flush:true});
        const preview=await previewJudge(recipe.directory,recipe.itemId);
        prepared.push({caseId:row.caseId,phase,directory:'review-'+row.caseId+'-'+phase,itemId:recipe.itemId,previewSha256:preview.previewSha256});
      }catch{unavailable.push({caseId:row.caseId,phase});}
    }
  }
  return {...await state(ctx),prepared,unavailable};
  }finally{release();}
}

// The private GUI/CLI host can advance exactly one prepared required phase.
// Recheck the frozen workflow and same phase bytes before the existing sender.
export async function runReviewPhase(directory,caseId,phase,options){
  const ctx=await load(directory),view=await state(ctx);
  require(ctx.sealed&&phaseNames.includes(phase),'REVIEW_PHASE_NOT_PREPARED');
  const row=view.rows.find(x=>x.caseId===caseId);
  require(row?.[phase]?.required&&row.attempts[phase]!=='not-prepared'&&row.attempts[phase]!=='unavailable','REVIEW_PHASE_NOT_REQUIRED');
  const recipe=await registeredPhase(ctx,caseId,phase);
  const receipt=await runJudgeOne(recipe.directory,recipe.itemId,{...options,budgetContext:{workflowDirectory:ctx.dir,workflowSha256:ctx.workflowSha256,caseId,phase}});
  // Complete the explicit phase first; an actual initial failure immediately
  // persists and prepares its independent mandatory review, without paying
  // for another provider invocation or asking the original respondent again.
  return {receipt,workflow:await prepareReviewWorkflow(directory,{expectedWorkflowSha256:ctx.workflowSha256})};
}


// Called only by the existing shared admission writer. The independently
// registered phase cannot be replaced by a caller-supplied model/path/preview.
export async function verifyReviewSubject(subject){
  const ctx=await load(subject.workflowDirectory);
  require(ctx.sealed&&ctx.workflowSha256===subject.workflowSha256&&phaseNames.includes(subject.phase)&&ctx.cases.has(subject.caseId),'REVIEW_WORKFLOW_CHANGED');
  const view=await state(ctx),row=view.rows.find(x=>x.caseId===subject.caseId);
  require(row?.[subject.phase]?.required&&row.attempts[subject.phase]==='ready'&&row.previews[subject.phase]===subject.preview?.previewSha256,'REVIEW_PHASE_NOT_REQUIRED');
  const recipe=await registeredPhase(ctx,subject.caseId,subject.phase);
  const preview=await previewJudge(recipe.directory,recipe.itemId);
  require(JSON.stringify(subject.preview)===JSON.stringify(preview)&&subject.directory===recipe.directory&&subject.model===preview.modelRevision&&subject.runId===preview.runId&&
    subject.profile?.maxOutputTokens===preview.maxOutputTokens&&hash(JSON.stringify(subject.wire))===preview.wireSha256,
    'REVIEW_PHASE_CHANGED');
}

// Scan every immutable prepared phase, including previously consumed slots no
// longer visible in current configuration. Lost/changed phase directory or
// commitment fails admission closed. Current model policy cannot drop a hold.
export async function ordinaryReviewExposure(directory,pin,nowMs,offsetMinutes){
  const ctx=await load(directory);
  require(ctx.sealed&&ctx.workflowSha256===pin,'REVIEW_WORKFLOW_CHANGED');
  let amountMicrosUsd=0,unresolved=0;
  const registered=new Set();
  for(const name of readdirSync(ctx.dir).filter(x=>/^review-phase-.*\.json$/.test(x))){
    const registration=await readJson(join(ctx.dir,name)),r=registration.doc;
    require(r?.schema==='fundlix-eval-review-phase-registration@1'&&ctx.cases.has(r.caseId)&&phaseNames.includes(r.phase)&&
      name==='review-phase-'+r.caseId+'-'+r.phase+'.json','REVIEW_PHASE_CHANGED');
    const recipe=await registeredPhase(ctx,r.caseId,r.phase,registration);
    registered.add(recipe.directory);
    const exposure=await ordinaryJudgeExposure(recipe.directory,recipe.itemId,nowMs,offsetMinutes);
    amountMicrosUsd+=exposure.amountMicrosUsd;require(Number.isSafeInteger(amountMicrosUsd),'BUDGET_OVERFLOW');
    if(exposure.unresolved)unresolved++;
  }
  for(const entry of readdirSync(ctx.dir,{withFileTypes:true})){
    if(entry.isDirectory()&&/^review-.*-(initial|failureReview)$/.test(entry.name))
      require(registered.has(join(ctx.dir,entry.name)),'REVIEW_PHASE_REGISTRY_INCOMPLETE');
  }
  return {amountMicrosUsd,unresolved};
}


// Explicit, separately authorized private evidence view. Never use this in
// list/summary responses, supervisor metadata, or a public static workbench.
export async function reviewPhaseEvidence(directory,pin,caseId,phase){
  const ctx=await load(directory),view=await state(ctx);
  require(ctx.sealed&&ctx.workflowSha256===pin&&phaseNames.includes(phase),'REVIEW_WORKFLOW_CHANGED');
  const row=view.rows.find(x=>x.caseId===caseId);
  require(row?.[phase]?.required&&row.previews[phase]&&row.attempts[phase]==='judged','REVIEW_EVIDENCE_NOT_VERIFIED');
  const recipe=await registeredPhase(ctx,caseId,phase);
  const receipt=await inspectJudge(recipe.directory,recipe.itemId);
  require(receipt.state==='judged'&&receipt.previewSha256===row.previews[phase],'REVIEW_EVIDENCE_NOT_VERIFIED');
  const {capture,answer}=ctx.bindings.get(caseId);
  return {schema:'fundlix-eval-review-evidence@1',workflowSha256:pin,caseId,phase,previewSha256:receipt.previewSha256,
    sourceType:ctx.policy.sourceType,runId:capture.runId,question:ctx.cases.get(caseId).prompt,answer,answerSha256:capture.answerSha256,
    sources:capture.sources.map(x=>({sourceId:x.sourceId,sha256:hash(x.text)})),
    modelRevision:receipt.modelRevision,judgment:receipt.judgments.items[0],providerRequestId:receipt.providerRequestId,responseId:receipt.responseId,
    rawSha256:receipt.rawSha256,usage:receipt.usage,estimatedMicrosUsd:receipt.estimatedMicrosUsd,advisoryOnly:true};
}
