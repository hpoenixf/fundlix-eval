// Pure synthetic usage evidence comparison. Never writes a request, ledger,
// reservation, provider receipt, score, or actual financial settlement.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {selectionJson} from '../src/selection-plan.mjs';

const namespace='synthetic-fixture';
const check=(ok,code)=>{if(!ok)throw Error(code);};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=(x,ks)=>object(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const hex=(x,n=64)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x)&&!/^0+$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const digest=x=>createHash('sha256').update(selectionJson(x)).digest('hex');
const known=x=>x!==null;
const unknownValue=x=>x.usage===null||x.costEvidence==='unknown';

function validIdentity(x){
  return shape(x,['candidateSha','planSha256','runId','attemptSha256','requestSha256','providerRequestSha256'])&&
    hex(x.candidateSha,40)&&[x.planSha256,x.attemptSha256,x.requestSha256].every(v=>hex(v))&&id(x.runId)&&
    (x.providerRequestSha256===null||hex(x.providerRequestSha256));
}

// Reuse the ordinary Eval usage vocabulary (input/output/cached) and the
// pilot's explicit unknown/synthetic distinction. No tariff or billing math.
function validValue(x){
  const u=x.usage;
  return (u===null||(shape(u,['input','output','cached'])&&integer(u.input)&&integer(u.output)&&
    Number.isSafeInteger(u.input+u.output)&&(u.cached===null||(integer(u.cached)&&u.cached<=u.input))))&&
    ['unknown','synthetic','estimated'].includes(x.costEvidence)&&
    (x.costEvidence==='unknown'?x.costMicrosUsd===null:known(u)&&integer(x.costMicrosUsd));
}
function originalValid(x){
  return shape(x,['schema','namespace','identity','observedAtMs','receiptSha256','usage','costEvidence','costMicrosUsd'])&&
    x.schema==='fundlix-eval-usage-original@1'&&x.namespace===namespace&&validIdentity(x.identity)&&integer(x.observedAtMs)&&
    (x.receiptSha256===null||hex(x.receiptSha256))&&validValue(x)&&
    (x.usage===null||x.receiptSha256!==null);
}
function observationValid(x){
  return shape(x,['schema','namespace','identity','sequence','previousSha256','observedAtMs','receiptSha256','kind','usage','costEvidence','costMicrosUsd'])&&
    x.schema==='fundlix-eval-usage-observation@1'&&x.namespace===namespace&&validIdentity(x.identity)&&integer(x.sequence)&&x.sequence>0&&
    hex(x.previousSha256)&&integer(x.observedAtMs)&&hex(x.receiptSha256)&&['late-observation','correction'].includes(x.kind)&&validValue(x);
}
const value=x=>({usage:x.usage===null?null:structuredClone(x.usage),costEvidence:x.costEvidence,costMicrosUsd:x.costMicrosUsd});
const summary=(x,sha256)=>({sha256,observedAtMs:x.observedAtMs,receiptSha256:x.receiptSha256,...value(x)});

// A caller independently obtains the exact original and complete expected
// late/corrected evidence digests from its authorized retained source. These
// hashes are not inferred from the supplied packet and do not themselves
// authenticate provider execution or establish real custody. Synthetic only.
export function reconcileUsageEvidence(packet,trust){
  const limit=200;
  check(shape(packet,['schema','namespace','original','observations'])&&packet.schema==='fundlix-eval-usage-reconciliation-packet@1'&&
    packet.namespace===namespace&&originalValid(packet.original)&&Array.isArray(packet.observations)&&packet.observations.length<=limit,
    'USAGE_PACKET_INVALID');
  check(shape(trust,['schema','namespace','originalSha256','observationSha256s'])&&trust.schema==='fundlix-eval-usage-reconciliation-trust@1'&&
    trust.namespace===namespace&&hex(trust.originalSha256)&&Array.isArray(trust.observationSha256s)&&trust.observationSha256s.length<=limit&&
    trust.observationSha256s.every(x=>hex(x))&&new Set(trust.observationSha256s).size===trust.observationSha256s.length,'USAGE_TRUST_INVALID');
  const {original,observations}=structuredClone(packet),originalSha=digest(original);
  check(originalSha===trust.originalSha256,'USAGE_ORIGINAL_UNVERIFIED');
  const base={schema:'fundlix-eval-usage-reconciliation@1',namespace,identity:structuredClone(original.identity),
    original:summary(original,originalSha),history:[],latest:null,status:'unknown',reason:null,
    sourceAuthentication:'synthetic-digest-consistency-only',providerExecution:'unverified',actualBillVerified:false,
    budgetHoldReleased:false,ledgerChanged:false,replayedRequests:0,releaseEligible:false};
  const unresolved=reason=>({...base,reason});
  // Exact duplicate readbacks are idempotent. Refuse an unexpected digest or
  // omitted independently expected digest rather than silently dropping a row.
  const expected=new Set(trust.observationSha256s),found=new Map();
  for(const raw of observations){
    if(!observationValid(raw))return unresolved('OBSERVATION_UNVERIFIED');
    const sha=digest(raw);
    if(!expected.has(sha))return unresolved('OBSERVATION_UNVERIFIED');
    found.set(sha,raw);
  }
  if(found.size!==expected.size)return unresolved('OBSERVATION_MISSING');
  if(!found.size)return unknownValue(original)?unresolved('NO_LATER_EVIDENCE'):{...base,status:'no-later-evidence',reason:null};
  if(original.identity.providerRequestSha256===null)return unresolved('PROVIDER_REQUEST_UNBOUND');
  const ordered=[...found.entries()].sort((a,b)=>a[1].sequence-b[1].sequence);
  const receipts=new Set(original.receiptSha256===null?[]:[original.receiptSha256]);
  const history=[];let previous=original,previousSha=originalSha;
  for(const [i,[sha,row]] of ordered.entries()){
    if(!isDeepStrictEqual(row.identity,original.identity))return unresolved('ORIGIN_IDENTITY_CHANGED');
    if(row.sequence!==i+1||row.previousSha256!==previousSha||row.observedAtMs<=previous.observedAtMs||receipts.has(row.receiptSha256))
      return unresolved('OBSERVATION_CHAIN_CONFLICT');
    // A late observation fills an original gap; it is not a correction to
    // an already known value. Further revisions must explicitly name their
    // predecessor as corrections. A conflicting "late" value is unqualified.
    if(row.kind==='late-observation'){
      // Cached-token accounting can arrive later than input/output totals.
      // Filling a missing cached count is not a correction to known totals.
      const before=original.usage,after=row.usage;
      const cachedFilled=before!==null&&after!==null&&before.cached===null&&after.cached!==null;
      const usageCompatible=before===null||after!==null&&before.input===after.input&&
        before.output===after.output&&(before.cached===null||before.cached===after.cached);
      if(i!==0||!(unknownValue(original)||cachedFilled)||!usageCompatible||
        (original.costEvidence!=='unknown'&&(original.costEvidence!==row.costEvidence||original.costMicrosUsd!==row.costMicrosUsd)))
        return unresolved('CORRECTION_REQUIRED');
    }else if(i===0&&original.usage===null&&original.costEvidence==='unknown'){
      return unresolved('ORIGINAL_OBSERVATION_REQUIRED');
    }
    receipts.add(row.receiptSha256);
    history.push({sequence:row.sequence,kind:row.kind,previousSha256:previousSha,...summary(row,sha)});
    previous=row;previousSha=sha;
  }
  const latest=history.at(-1);
  return {...base,history,latest,status:unknownValue(previous)?'unknown':'later-evidence-observed',
    reason:unknownValue(previous)?'LATEST_USAGE_OR_COST_UNKNOWN':null};
}
