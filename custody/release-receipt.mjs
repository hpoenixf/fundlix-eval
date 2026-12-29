// Offline synthetic contract only. Reuse the selection/custody canonical UTF-8
// encoding; no signing credentials, dispatch, ledger mutation or release gate.
import {createHash,createPublicKey,verify,sign,generateKeyPairSync} from 'node:crypto';
import {selectionJson} from '../src/selection-plan.mjs';
import {readLocalJson} from '../src/read-local-json.mjs';
import {reconcileUsageEvidence} from './usage-reconciliation.mjs';
export {reconcileUsageEvidence};

const namespace='synthetic-fixture';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const hex=(x,n=64)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const revision=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(x);
const version=x=>typeof x==='string'&&/^[0-9]+\.[0-9]+\.[0-9]+$/.test(x)&&x.length<=32;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const bool=x=>typeof x==='boolean';
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>hash(selectionJson(x));
const unique=x=>new Set(x).size===x.length;
const fields=['sent','originals','qualified','unknown','redline','unscored','runtimeFaults','flowFaults','usageUnknown'];
const count=(rows,p)=>rows.filter(p).length;

function validatePlan(p,preactivation=false){
  check(shape(p,['schema','namespace','batchId','version','candidate','environment','casebookSha256','selectionSha256','tasksSha256','evalRevision','dataRevision','modelRevision','policy','ledgerBefore','validFrom','validUntil','slots'])&&
    p.schema==='fundlix-eval-release-plan@1'&&p.namespace===namespace&&id(p.batchId)&&version(p.version)&&
    shape(p.candidate,['commit','tree','artifactSha256'])&&hex(p.candidate.commit,40)&&hex(p.candidate.tree,40)&&hex(p.candidate.artifactSha256)&&
    shape(p.environment,['id','activationSha256'])&&p.environment.id==='stage'&&
    (preactivation?p.environment.activationSha256===null:hex(p.environment.activationSha256))&&
    [p.casebookSha256,p.selectionSha256,p.tasksSha256].every(v=>hex(v))&&[p.evalRevision,p.dataRevision,p.modelRevision].every(revision)&&
    integer(p.validFrom)&&integer(p.validUntil)&&p.validUntil>p.validFrom&&
    shape(p.policy,['questionCount','minimumQualified','maxRequestsPerVersion'])&&
    [p.policy.questionCount,p.policy.minimumQualified,p.policy.maxRequestsPerVersion].every(integer)&&
    p.policy.questionCount>0&&p.policy.questionCount<=30&&p.policy.minimumQualified>=1&&p.policy.minimumQualified<=p.policy.questionCount&&p.policy.maxRequestsPerVersion>=p.policy.questionCount&&
    shape(p.ledgerBefore,['sha256','sent','unknown'])&&hex(p.ledgerBefore.sha256)&&[p.ledgerBefore.sent,p.ledgerBefore.unknown].every(integer)&&
    Number.isSafeInteger(p.ledgerBefore.sent+p.ledgerBefore.unknown+p.policy.questionCount)&&
    Array.isArray(p.slots)&&p.slots.length===p.policy.questionCount,'RECEIPT_PLAN_INVALID');
  for(const x of p.slots)check(shape(x,['caseId','runId','rubricSha256','passPoints','maximum'])&&id(x.caseId)&&id(x.runId)&&hex(x.rubricSha256)&&
    integer(x.passPoints)&&x.passPoints>0&&integer(x.maximum)&&x.maximum>=x.passPoints,'RECEIPT_SLOT_INVALID');
  check(unique(p.slots.map(x=>x.caseId))&&unique(p.slots.map(x=>x.runId)),'RECEIPT_DUPLICATE_SLOT');
}

function summarize(plan,rows){
  check(Array.isArray(rows)&&rows.length===plan.slots.length,'RECEIPT_SLOT_SET');
  for(const [i,r] of rows.entries()){
    const x=plan.slots[i];
    check(shape(r,['caseId','runId','rubricSha256','dispatch','attemptSha256','captureSha256','answerSha256','evidenceSha256','score','usage','runtimeHealthy','flowHealthy'])&&
      r.caseId===x.caseId&&r.runId===x.runId&&r.rubricSha256===x.rubricSha256&&
      ['sent','unknown','not_sent'].includes(r.dispatch)&&bool(r.runtimeHealthy)&&bool(r.flowHealthy),'RECEIPT_SLOT_BINDING');
    check(r.dispatch==='not_sent'?r.attemptSha256===null:hex(r.attemptSha256),'RECEIPT_ATTEMPT_BINDING');
    const present=r.captureSha256!==null;
    check(present?(r.dispatch==='sent'&&[r.captureSha256,r.answerSha256,r.evidenceSha256].every(v=>hex(v))):
      r.answerSha256===null&&r.evidenceSha256===null&&r.score===null,'RECEIPT_CAPTURE_BINDING');
    if(r.score!==null)check(present&&shape(r.score,['verdict','points'])&&['pass','fail','blocked'].includes(r.score.verdict)&&
      integer(r.score.points)&&r.score.points<=x.maximum&&
      (r.score.verdict==='blocked'||(r.score.verdict==='pass')===(r.score.points>=x.passPoints)),'RECEIPT_SCORE_BINDING');
    if(r.usage!==null)check(r.dispatch==='sent'&&shape(r.usage,['receiptSha256','inputTokens','outputTokens','costMicrosUsd'])&&hex(r.usage.receiptSha256)&&
      [r.usage.inputTokens,r.usage.outputTokens,r.usage.costMicrosUsd].every(integer),'RECEIPT_USAGE_BINDING');
  }
  for(const values of [rows.map(r=>r.attemptSha256),rows.map(r=>r.captureSha256),rows.map(r=>r.usage?.receiptSha256??null)])
    check(unique(values.filter(v=>v!==null)),'RECEIPT_DUPLICATE_EVIDENCE');
  const result={
    sent:count(rows,r=>r.dispatch==='sent'),originals:count(rows,r=>r.captureSha256!==null),
    qualified:count(rows,r=>r.score?.verdict==='pass'),unknown:count(rows,r=>r.dispatch==='unknown'),
    redline:count(rows,r=>r.score?.verdict==='blocked'),unscored:count(rows,r=>r.score===null),
    runtimeFaults:count(rows,r=>!r.runtimeHealthy),flowFaults:count(rows,r=>r.dispatch!=='sent'||!r.flowHealthy),
    usageUnknown:count(rows,r=>r.dispatch!=='not_sent'&&r.usage===null)
  };
  return result;
}

function validateStatement(s){
  check(shape(s,['schema','namespace','signer','plan','planSha256','observedAt','rows','counts','ledgerAfter'])&&s.schema==='fundlix-eval-release-receipt@1'&&s.namespace===namespace&&
    shape(s.signer,['id','keyId','algorithm'])&&id(s.signer.id)&&id(s.signer.keyId)&&s.signer.algorithm==='Ed25519'&&integer(s.observedAt),'RECEIPT_STATEMENT_INVALID');
  validatePlan(s.plan);
  check(s.planSha256===digest(s.plan),'RECEIPT_PLAN_BINDING');
  const counts=summarize(s.plan,s.rows);
  check(shape(s.counts,fields)&&fields.every(k=>s.counts[k]===counts[k]),'RECEIPT_COUNT_BINDING');
  check(shape(s.ledgerAfter,['sha256','sent','unknown'])&&hex(s.ledgerAfter.sha256)&&
    [s.ledgerAfter.sent,s.ledgerAfter.unknown].every(integer)&&s.ledgerAfter.sent===s.plan.ledgerBefore.sent+counts.sent&&
    s.ledgerAfter.unknown===s.plan.ledgerBefore.unknown+counts.unknown,'RECEIPT_LEDGER_BINDING');
  return counts;
}

// Independently validated row digest; no signing or policy admission.
export function releaseRowsDigest(plan,rows){
  validatePlan(plan);summarize(plan,rows);return digest(rows);
}

export async function rebuildNativeReceiptBindings(directory,context){
  return (await import('./native-release-bindings.mjs')).rebuildNativeReceiptBindings(directory,context);
}

// Strict schema validation happens before emitting bytes. Canonical encoding
// is the same recursively ordered UTF-8 JSON + trailing LF used by #13.
export function canonicalReleaseReceipt(statement){
  validateStatement(statement);
  return Buffer.from(selectionJson(statement),'utf8');
}
export function buildReleaseReceipt({plan,signer,observedAt,rows,ledgerAfter}){
  validatePlan(plan);
  const statement={schema:'fundlix-eval-release-receipt@1',namespace,signer,plan,planSha256:digest(plan),observedAt,
    rows,counts:summarize(plan,rows),ledgerAfter};
  canonicalReleaseReceipt(statement);
  return structuredClone(statement);
}

// External caller-supplied signer adapter. No key path, provider or network
// support; only the synthetic namespace is admitted by the first slice.
export function signReleaseReceipt(statement,signBytes){
  check(typeof signBytes==='function','RECEIPT_SIGNER_INVALID');
  const snapshot=structuredClone(statement),bytes=canonicalReleaseReceipt(snapshot),signature=signBytes(bytes);
  check(signature instanceof Uint8Array&&signature.length===64,'RECEIPT_SIGNATURE_INVALID');
  return {schema:'fundlix-eval-signed-release-receipt@1',statement:snapshot,signature:Buffer.from(signature).toString('base64')};
}

export function verifyReleaseReceipt(envelope,trust){
  check(shape(envelope,['schema','statement','signature'])&&envelope.schema==='fundlix-eval-signed-release-receipt@1'&&
    typeof envelope.signature==='string'&&envelope.signature.length===88,'RECEIPT_ENVELOPE_INVALID');
  check(shape(trust,['schema','namespace','signer','publicKeyPem','plan','currentActivationSha256','ledgerAfterSha256','rowsSha256','verificationTime'])&&
    trust.schema==='fundlix-eval-release-trust@1'&&trust.namespace===namespace&&shape(trust.signer,['id','keyId','algorithm'])&&
    id(trust.signer.id)&&id(trust.signer.keyId)&&trust.signer.algorithm==='Ed25519'&&
    typeof trust.publicKeyPem==='string'&&trust.publicKeyPem.length<=512&&trust.publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----')&&
    [trust.currentActivationSha256,trust.ledgerAfterSha256,trust.rowsSha256].every(v=>hex(v))&&integer(trust.verificationTime),'RECEIPT_TRUST_INVALID');
  validatePlan(trust.plan);
  const s=envelope.statement,bytes=canonicalReleaseReceipt(s);
  check(digest(s.signer)===digest(trust.signer),'RECEIPT_SIGNER_MISMATCH');
  const signature=Buffer.from(envelope.signature,'base64');
  let key;
  try{key=createPublicKey(trust.publicKeyPem);}catch{throw Error('RECEIPT_TRUST_KEY_INVALID');}
  check(key.asymmetricKeyType==='ed25519'&&key.export({type:'spki',format:'pem'})===trust.publicKeyPem&&signature.length===64&&signature.toString('base64')===envelope.signature&&
    verify(null,bytes,key,signature),'RECEIPT_SIGNATURE_INVALID');
  check(s.planSha256===digest(trust.plan)&&s.plan.environment.activationSha256===trust.currentActivationSha256,'RECEIPT_EXPECTED_PLAN_OR_ACTIVATION');
  check(s.observedAt>=trust.plan.validFrom&&s.observedAt<=trust.plan.validUntil&&s.observedAt<=trust.verificationTime&&trust.verificationTime<=trust.plan.validUntil,'RECEIPT_STALE_OR_FUTURE');
  check(s.ledgerAfter.sha256===trust.ledgerAfterSha256&&digest(s.rows)===trust.rowsSha256,'RECEIPT_EXPECTED_EVIDENCE');
  const c=s.counts,p=s.plan.policy,reasons=[];
  if(c.sent!==p.questionCount||c.originals!==p.questionCount||c.unknown||c.unscored)reasons.push('INCOMPLETE_BATCH');
  if(c.qualified<p.minimumQualified)reasons.push('BELOW_THRESHOLD');
  if(c.redline||c.runtimeFaults||c.flowFaults)reasons.push('HARD_FAULT');
  if(c.usageUnknown)reasons.push('USAGE_UNKNOWN');
  if(!Number.isSafeInteger(s.ledgerAfter.sent+s.ledgerAfter.unknown)||s.ledgerAfter.sent+s.ledgerAfter.unknown>p.maxRequestsPerVersion)reasons.push('VERSION_BUDGET_EXCEEDED');
  return {schema:'fundlix-eval-release-receipt-verification@1',namespace,signatureVerified:true,bindingsVerified:true,
    statementSha256:hash(bytes),counts:structuredClone(c),policySatisfied:reasons.length===0,reasons,
    providerExecution:'unverified',releaseEligible:false};
}

// The coordinator freezes this digest before dispatching the deployment. The
// one unknown field is activation; the complete original plan remains signed
// after launch, using the existing receipt schema and canonical bytes.
export function preactivationPlanSha256(plan){
  const pending=structuredClone(plan);
  validatePlan(pending,true);
  return digest({schema:'fundlix-eval-preactivation-plan@1',plan:pending});
}

// Narrow DevOps #42 report projection, not a release admission. The caller
// independently retains the preactivation pin from the approved deployment
// policy, exact original trust/registration and observed runtime identity.
export function verifyDeliveryReceipt(envelope,trust,expectedPreactivationSha256){
  check(hex(expectedPreactivationSha256),'RECEIPT_PREACTIVATION_PIN_INVALID');
  const received=structuredClone(envelope),expected=structuredClone(trust);
  const verified=verifyReleaseReceipt(received,expected);
  const s=received.statement,p=s.plan;
  const frozen=preactivationPlanSha256({...p,environment:{...p.environment,activationSha256:null}});
  check(frozen===expectedPreactivationSha256,'RECEIPT_PREACTIVATION_PLAN_MISMATCH');
  return {schema:'deploy-evidence-verification@1',
    binding:{namespace:s.namespace,issuer:{id:s.signer.id,keyId:s.signer.keyId},
      candidate:{revision:p.candidate.commit,tree:p.candidate.tree,artifactSha256:p.candidate.artifactSha256},
      environment:p.environment.id,activationSha256:p.environment.activationSha256,planSha256:frozen,
      rowsSha256:digest(s.rows),ledgerSha256:s.ledgerAfter.sha256,statementSha256:verified.statementSha256},
    observedAt:s.observedAt,signatureVerified:verified.signatureVerified,bindingsVerified:verified.bindingsVerified,
    policySatisfied:verified.policySatisfied,providerExecution:verified.providerExecution,
    releaseEligible:verified.releaseEligible,counts:{total:p.policy.questionCount,...verified.counts}};
}

// Explicitly synthetic disposable fixture. No private key is exported.
export function releaseReceiptFixture(){
  const h=x=>hash('synthetic:'+x);
  const plan={schema:'fundlix-eval-release-plan@1',namespace,batchId:'fixture-batch',version:'0.0.1',
    candidate:{commit:h('commit').slice(0,40),tree:h('tree').slice(0,40),artifactSha256:h('artifact')},
    environment:{id:'stage',activationSha256:h('activation')},casebookSha256:h('book'),selectionSha256:h('selection'),tasksSha256:h('tasks'),
    evalRevision:'fixture-eval',dataRevision:'fixture-data',modelRevision:'fixture-model',
    policy:{questionCount:30,minimumQualified:27,maxRequestsPerVersion:150},
    ledgerBefore:{sha256:h('before'),sent:10,unknown:1},validFrom:100,validUntil:200,
    slots:Array.from({length:30},(_,i)=>({caseId:'case-'+i,runId:'run-'+i,rubricSha256:h('rubric-'+i),passPoints:1,maximum:1}))};
  const rows=plan.slots.map((s,i)=>({caseId:s.caseId,runId:s.runId,rubricSha256:s.rubricSha256,dispatch:'sent',
    attemptSha256:h('attempt-'+i),captureSha256:h('capture-'+i),answerSha256:h('answer-'+i),evidenceSha256:h('evidence-'+i),
    score:{verdict:i<27?'pass':'fail',points:i<27?1:0},usage:{receiptSha256:h('receipt-'+i),inputTokens:10,outputTokens:2,costMicrosUsd:3},runtimeHealthy:true,flowHealthy:true}));
  const signer={id:'synthetic-issuer',keyId:'fixture-key',algorithm:'Ed25519'};
  const ledgerAfter={sha256:h('after'),sent:40,unknown:1};
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const statement=buildReleaseReceipt({plan,signer,observedAt:120,rows,ledgerAfter});
  return {envelope:signReleaseReceipt(statement,b=>sign(null,b,privateKey)),
    trust:{schema:'fundlix-eval-release-trust@1',namespace,signer,publicKeyPem:publicKey.export({type:'spki',format:'pem'}),
      plan:structuredClone(plan),currentActivationSha256:plan.environment.activationSha256,ledgerAfterSha256:ledgerAfter.sha256,rowsSha256:digest(rows),verificationTime:130}};
}

export async function releaseReceiptCli(args){
  try{
    const [mode,...files]=args;
    if(mode==='fixture'&&!files.length){process.stdout.write(selectionJson(releaseReceiptFixture()));return;}
    if(mode==='reconcile-usage'&&files.length===2){
      const [packet,trust]=await Promise.all(files.map(f=>readLocalJson(f,1_000_000,{rejectDuplicateKeys:true})));
      const result=reconcileUsageEvidence(packet,trust);process.stdout.write(selectionJson(result));
      if(result.status==='unknown')process.exitCode=2;
      return;
    }
    if(mode==='native-bindings'&&files.length===2){
      const context=await readLocalJson(files[1],1_000_000,{rejectDuplicateKeys:true});
      process.stdout.write(selectionJson(await rebuildNativeReceiptBindings(files[0],context)));return;
    }
    if(mode==='canonicalize'&&files.length===1){process.stdout.write(canonicalReleaseReceipt(await readLocalJson(files[0],1_000_000,{rejectDuplicateKeys:true})));return;}
    check(mode==='verify'&&files.length===2,'RECEIPT_USAGE');
    const [envelope,trust]=await Promise.all(files.map(f=>readLocalJson(f,1_000_000,{rejectDuplicateKeys:true})));
    const result=verifyReleaseReceipt(envelope,trust);process.stdout.write(selectionJson(result));
    if(!result.policySatisfied)process.exitCode=2;
  }catch(e){
    const code=e?.message==='JSON_INPUT_DUPLICATE_KEY'?'RECEIPT_DUPLICATE_JSON_KEY':typeof e?.message==='string'&&/^(?:(?:NATIVE_)?RECEIPT|USAGE)_[A-Z_]+$/.test(e.message)?e.message:'RECEIPT_UNCONFIRMED';
    process.stderr.write(code+'\n');process.exitCode=1;
  }
}
