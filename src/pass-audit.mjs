// Offline audit of saved original outcomes. This is not a second scorer,
// a new required review phase or a release decision. Hashing is supplied by
// the local CLI/browser port; samples and adjudication share this core.
import {rankedSample,selectionJson} from './selection-plan.mjs';
import {labels,referenceRows} from './calibration-rows.mjs';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const check=(ok,code)=>{if(!ok)throw Error(code);};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(x);
const runId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(x);
const version=x=>typeof x==='string'&&/^[1-9][0-9]*$/.test(x);
const alpha=(a,b)=>a<b?-1:a>b?1:0;
const byCase=(a,b)=>alpha(a.caseId,b.caseId);
const schema='fundlix-eval-pass-audit@1';
const sourceTypes=['synthetic-fixture','operator-capture'];
const executions=['completed','failed','pending','missing'];
const verdicts=['pass','fail','blocked','unscored'];
const failureReasons=['RULE_RED_LINE','OFFLINE_FAILED','LLM_CONTRADICTED','LLM_UNSUPPORTED'];

function validPhase(phase,hasOriginal,failure=false){
  return shape(phase,['required','verdict','state',...(failure?['reasons']:[])])&&
    typeof phase.required==='boolean'&&(phase.verdict===null||labels.includes(phase.verdict))&&
    (!phase.required?phase.verdict===null:hasOriginal)&&
    phase.state===(!hasOriginal?'no-original':!phase.required?'not-required':phase.verdict===null?'pending':phase.verdict==='indeterminate'?'indeterminate':'judged')&&
    (!failure||(Array.isArray(phase.reasons)&&phase.required===(phase.reasons.length>0)&&
      phase.reasons.every(x=>failureReasons.includes(x))&&new Set(phase.reasons).size===phase.reasons.length));
}
async function validateFrame(frame,sha){
  check(shape(frame,['schema','seal','rows','frameSha256'])&&frame.schema==='fundlix-eval-pass-audit-frame@1'&&hex(frame.frameSha256),'AUDIT_FRAME_INVALID');
  const {seal,rows,frameSha256,...rest}=frame;
  check(shape(seal,['schema','workflowSha256','casesSha256','answersSha256','capturesSha256','sourceType'])&&
    seal.schema==='fundlix-eval-review-workflow-seal@1'&&sourceTypes.includes(seal.sourceType)&&
    [seal.workflowSha256,seal.casesSha256,seal.answersSha256,seal.capturesSha256].every(hex)&&
    seal.workflowSha256===await sha(JSON.stringify([seal.casesSha256,seal.answersSha256,seal.capturesSha256,seal.sourceType])),'AUDIT_WORKFLOW_BINDING');
  check(frameSha256===await sha(selectionJson({...rest,seal,rows})),'AUDIT_FRAME_CHANGED');
  check(Array.isArray(rows)&&rows.length>0&&rows.length<=200,'AUDIT_FRAME_INVALID');
  const ids=new Set(),runs=new Set();
  for(const r of rows){
    check(shape(r,['caseId','caseVersion','rubricVersion','runId','promptSha256','rubricSha256','answerSha256','sourcesSha256',
      'minimumRisk','execution','ruleVerdict','originalPoints','maximum','passPoints','mode','initial','failureReview','pending'])&&
      id(r.caseId)&&!ids.has(r.caseId)&&runId(r.runId)&&!runs.has(r.runId)&&version(r.caseVersion)&&version(r.rubricVersion)&&
      [r.promptSha256,r.rubricSha256,r.sourcesSha256].every(hex)&&['standard','high'].includes(r.minimumRisk)&&
      executions.includes(r.execution)&&verdicts.includes(r.ruleVerdict)&&['offline','both','llm'].includes(r.mode)&&
      Number.isSafeInteger(r.maximum)&&r.maximum>=0&&Number.isSafeInteger(r.passPoints)&&r.passPoints>=0&&r.passPoints<=r.maximum&&
      (r.originalPoints===null||(Number.isSafeInteger(r.originalPoints)&&r.originalPoints>=0&&r.originalPoints<=r.maximum)),'AUDIT_ORIGINAL_INVALID');
    const original=r.execution==='completed';
    check((original?hex(r.answerSha256):r.answerSha256===null)&&
      (original?r.originalPoints!==null||r.maximum===0:r.originalPoints===null&&r.ruleVerdict==='unscored')&&
      (r.ruleVerdict!=='unscored'||r.originalPoints===null)&&
      (r.ruleVerdict!=='pass'||(r.originalPoints!==null&&r.originalPoints>=r.passPoints))&&
      (r.ruleVerdict!=='fail'||(r.originalPoints!==null&&r.originalPoints<r.passPoints))&&
      validPhase(r.initial,original)&&validPhase(r.failureReview,original,true)&&
      r.initial.required===(original&&r.mode!=='offline')&&
      (!original||r.ruleVerdict!=='blocked'||(r.minimumRisk==='high'&&r.failureReview.reasons.includes('RULE_RED_LINE')))&&
      (!original||r.mode==='llm'||r.ruleVerdict!=='fail'||r.failureReview.reasons.includes('OFFLINE_FAILED'))&&
      (r.initial.verdict!=='contradicted'||r.failureReview.reasons.includes('LLM_CONTRADICTED'))&&
      (r.initial.verdict!=='unsupported'||r.failureReview.reasons.includes('LLM_UNSUPPORTED'))&&
      r.pending===(!original||[r.initial,r.failureReview].some(p=>p.required&&(p.verdict===null||p.verdict==='indeterminate'))),'AUDIT_ORIGINAL_INVALID');
    ids.add(r.caseId);runs.add(r.runId);
  }
}

function bucket(r){
  if(r.execution!=='completed')return r.execution;
  if(r.failureReview.required)return 'existing-failure-review';
  if(r.mode==='llm'||r.ruleVerdict==='unscored')return 'unscored-or-semantic-only';
  if(r.ruleVerdict!=='pass')return 'not-pass';
  if(r.pending||(r.initial.required&&r.initial.verdict!=='supported'))return 'pending-initial';
  return 'eligible-pass';
}
function outcome(original,reference){
  if(!reference||reference==='indeterminate')return 'unknown';
  if(original.ruleVerdict==='blocked')return 'veto-unchanged';
  if(bucket(original)==='eligible-pass')return reference==='supported'?'confirmed-correct':'false-acceptance';
  if(original.ruleVerdict==='fail'&&original.mode!=='llm')return reference==='supported'?'false-rejection':'confirmed-rejection';
  return 'independent-review-only'; // a semantic-only/previously adverse Judge is not an L0 score
}
const fraction=(n,d)=>d? n/d:null;

export async function auditPasses(packet,sha){
  packet=structuredClone(packet);
  const hash=x=>sha(selectionJson(x));
  check(shape(packet,['schema','frame','policy','review'])&&packet.schema==='fundlix-eval-pass-audit-packet@1','AUDIT_PACKET_INVALID');
  const {frame,policy,review}=packet;
  await validateFrame(frame,sha);
  check(shape(policy,['schema','frameSha256','seed','strata'])&&policy.schema==='fundlix-eval-pass-audit-policy@1'&&
    policy.frameSha256===frame.frameSha256&&typeof policy.seed==='string'&&/^[A-Za-z0-9._-]{1,128}$/.test(policy.seed)&&
    Array.isArray(policy.strata)&&policy.strata.length>=1&&policy.strata.length<=200,'AUDIT_POLICY_INVALID');
  const originals=new Map(frame.rows.map(r=>[r.caseId,r])),used=new Set(),strataIds=new Set();
  const strata=[],reviewCases=[];
  for(const s of [...policy.strata].sort((a,b)=>alpha(a?.id,b?.id))){
    check(shape(s,['id','risk','rateBasisPoints','candidates'])&&id(s.id)&&!strataIds.has(s.id)&&['high','standard'].includes(s.risk)&&
      Number.isInteger(s.rateBasisPoints)&&s.rateBasisPoints>=0&&s.rateBasisPoints<=10000&&Array.isArray(s.candidates)&&
      s.candidates.length>0&&s.candidates.length<=200,'AUDIT_STRATUM_INVALID');
    strataIds.add(s.id);
    const population=[],failures=[];
    for(const caseId of [...s.candidates].sort(alpha)){
      const original=originals.get(caseId);
      check(original&&!used.has(caseId)&&!(original.minimumRisk==='high'&&s.risk!=='high'),'AUDIT_STRATUM_SCOPE_OR_RISK');
      used.add(caseId);
      if(bucket(original)==='eligible-pass')population.push(caseId);
      if(bucket(original)==='existing-failure-review')failures.push(caseId);
    }
    check(s.risk!=='high'||population.length===0||s.rateBasisPoints>0,'AUDIT_HIGH_RISK_UNSAMPLED_POLICY');
    const count=Math.ceil(population.length*s.rateBasisPoints/10000);
    const digests=await Promise.all(population.map(caseId=>sha(JSON.stringify([schema,policy.seed,s.id,caseId]))));
    const selected=rankedSample(population,digests,count);
    strata.push({id:s.id,risk:s.risk,rateBasisPoints:s.rateBasisPoints,candidates:[...s.candidates].sort(alpha),
      eligiblePass:population,sampledPass:selected});
    for(const [role,ids] of [['pass-sample',selected],['existing-failure-review',failures]])
      for(const caseId of ids)reviewCases.push({role,stratum:s.id,risk:s.risk,original:originals.get(caseId)});
  }
  check(used.size===originals.size,'AUDIT_STRATUM_SCOPE_OR_RISK');
  const plan={schema,sourceType:frame.seal.sourceType,workflowSha256:frame.seal.workflowSha256,frameSha256:frame.frameSha256,
    seed:policy.seed,strata,reviewCases,releaseEligible:false};
  const planSha256=await hash(plan),bound=new Map(reviewCases.map(x=>[x.original.caseId,x]));
  let references=new Map(),reviewBinding=null;
  if(review!==null){
    check(shape(review,['plan','votes'])&&review.plan?.policySha256===planSha256&&review.plan.population===plan.sourceType,'AUDIT_REVIEW_PLAN_BINDING');
    check(Array.isArray(review.plan.items)&&review.plan.items.length<=bound.size,'AUDIT_REVIEW_ORIGINAL_BINDING');
    const calibrationSha256=await hash(review.plan);
    const rows=referenceRows(review.plan,review.votes,calibrationSha256);
    for(const item of review.plan.items){
      const entry=bound.get(item.id);
      check(entry&&item.stratum===entry.stratum&&item.risk===entry.risk&&item.answerSha256===entry.original.answerSha256&&
        item.sourcesSha256===entry.original.sourcesSha256,'AUDIT_REVIEW_ORIGINAL_BINDING');
    }
    references=new Map(rows.map(x=>[x.id,x]));
    reviewBinding={planSha256:calibrationSha256,votesSha256:await hash(review.votes)};
  }
  const findings=reviewCases.map(entry=>{
    const row=references.get(entry.original.caseId),reference=row?.reference??null;
    return {caseId:entry.original.caseId,role:entry.role,stratum:entry.stratum,reference,
      referenceState:!row||!row.first||!row.second?'missing':reference===null?'disputed':reference==='indeterminate'?'indeterminate':'resolved',
      adjudicated:!!row?.arbitration,judgeAdvisory:row?.stable??null,outcome:outcome(entry.original,reference)};
  });
  const eligibleTotal=strata.reduce((n,s)=>n+s.eligiblePass.length,0);
  const sampleStats=items=>{
    const errors=items.filter(x=>x.outcome==='false-acceptance').length,correct=items.filter(x=>x.outcome==='confirmed-correct').length;
    const auditable=errors+correct;
    return {sampled:items.length,auditable,confirmedCorrect:correct,falseAcceptance:errors,unknown:items.length-auditable,
      observedError:{numerator:errors,denominator:auditable,rate:fraction(errors,auditable)},populationErrorEstimate:null};
  };
  const passFindings=findings.filter(x=>x.role==='pass-sample');
  const counts=keys=>Object.fromEntries(keys.map(k=>[k,frame.rows.filter(r=>bucket(r)===k).length]));
  return {schema:'fundlix-eval-pass-audit-report@1',sourceType:plan.sourceType,plan,planSha256,reviewBinding,advisoryOnly:true,
    releaseEligible:false,populationInference:'not-estimated',originalVerdicts:Object.fromEntries(verdicts.map(v=>[v,frame.rows.filter(r=>r.ruleVerdict===v).length])),
    originalExecution:Object.fromEntries(executions.map(v=>[v,frame.rows.filter(r=>r.execution===v).length])),
    // The saved answers format has no structured timeout status. Do not invent one.
    timeouts:null,scopeCounts:counts(['eligible-pass','existing-failure-review','unscored-or-semantic-only','not-pass','pending-initial','failed','pending','missing']),
    strata:strata.map(s=>{const n=s.eligiblePass.length,k=s.sampledPass.length;return {id:s.id,risk:s.risk,population:n,
      unsampled:n-k,populationShare:fraction(n,eligibleTotal),sampleFraction:fraction(k,n),designWeight:fraction(n,k),
      ...sampleStats(passFindings.filter(x=>x.stratum===s.id))};}),
    passSample:{population:eligibleTotal,unsampled:eligibleTotal-passFindings.length,...sampleStats(passFindings)},
    existingFailureReview:{planned:findings.length-passFindings.length,
      falseRejection:findings.filter(x=>x.role==='existing-failure-review'&&x.outcome==='false-rejection').length,
      unknown:findings.filter(x=>x.role==='existing-failure-review'&&x.outcome==='unknown').length},
    findings};
}
