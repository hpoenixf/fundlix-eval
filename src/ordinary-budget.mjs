// Pure budget arithmetic for ordinary Eval's existing Run evidence.
// No price discovery, API key, provider call or separate accounting store.
// The host supplies reviewed standard-tier tariff/limits bound to its actual
// wire profile. Unknown usage is never zero or refund evidence.
const check=(ok,code)=>{if(!ok)throw Error(code);};
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const positive=x=>integer(x)&&x>0;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const keys=(x,fields)=>object(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const safe=x=>{check(x>=0n&&x<=BigInt(Number.MAX_SAFE_INTEGER),'BUDGET_OVERFLOW');return Number(x);};
const sum=(...values)=>safe(values.reduce((n,v)=>n+BigInt(v),0n));
const ceil=(micros,tokens)=>safe((BigInt(micros)*BigInt(tokens)+999999n)/1000000n);

export function ordinaryBudget(policy){
  check(keys(policy,['schema','ordinaryPlanMicrosUsd','totalCapMicrosUsd','releaseReservedMicrosUsd','tariffs'])&&
    policy.schema==='fundlix-eval-ordinary-budget@1'&&positive(policy.ordinaryPlanMicrosUsd)&&
    positive(policy.totalCapMicrosUsd)&&integer(policy.releaseReservedMicrosUsd)&&
    policy.releaseReservedMicrosUsd<=policy.totalCapMicrosUsd&&Array.isArray(policy.tariffs)&&policy.tariffs.length>0,
    'INVALID_BUDGET_POLICY');
  const tariffs=new Map();
  const rate=x=>keys(x,['inputMicrosPerMillion','outputMicrosPerMillion'])&&positive(x.inputMicrosPerMillion)&&positive(x.outputMicrosPerMillion);
  for(const t of policy.tariffs){
    check(keys(t,['model','sourceSha256','shortMaxInputTokens','short','long'])&&typeof t.model==='string'&&
      /^[a-z0-9][a-z0-9._/:-]{0,127}$/.test(t.model)&&!tariffs.has(t.model)&&sha(t.sourceSha256)&&
      positive(t.shortMaxInputTokens)&&rate(t.short)&&rate(t.long)&&
      t.long.inputMicrosPerMillion>=t.short.inputMicrosPerMillion&&t.long.outputMicrosPerMillion>=t.short.outputMicrosPerMillion,
    'INVALID_TARIFF');
    tariffs.set(t.model,structuredClone(t));
  }
  const {ordinaryPlanMicrosUsd,totalCapMicrosUsd,releaseReservedMicrosUsd}=policy;
  return {ordinaryPlanMicrosUsd,totalCapMicrosUsd,releaseReservedMicrosUsd,
    ordinaryLimitMicrosUsd:Math.min(ordinaryPlanMicrosUsd,totalCapMicrosUsd-releaseReservedMicrosUsd),tariffs};
}

function estimate(tariff,inputTokens,outputTokens){
  const rates=inputTokens>tariff.shortMaxInputTokens?tariff.long:tariff.short;
  return sum(ceil(rates.inputMicrosPerMillion,inputTokens),ceil(rates.outputMicrosPerMillion,outputTokens));
}
// Uncached input rate (not assuming savings), outputs charged at their full
// reported count, long-context price applies to the full request. This is a
// tariff estimate only. Host tariff must conservatively cover applicable
// premiums; native usage is not an independently confirmed bill.
export function reportedCost(policy,model,usage) {
  const t=policy.tariffs.get(model);
  if(!t||!usage||!integer(usage.input)||!integer(usage.output)||
    !(usage.cached===undefined||usage.cached===null||(integer(usage.cached)&&usage.cached<=usage.input)))return null;
  return {estimatedMicrosUsd:estimate(t,usage.input,usage.output),sourceSha256:t.sourceSha256,inputTokens:usage.input,outputTokens:usage.output};
}
// A bound must be supplied by the trusted host's verified actual wire profile.
// A digest identifies that reviewed evidence, not an attestation by itself.
export function quoteReservation(policy,model,bound){
  const t=policy.tariffs.get(model);
  if(!t||!keys(bound,['maxInputTokens','maxOutputTokens','maxRequests','wireLimitProofSha256'])||
    !positive(bound.maxInputTokens)||!positive(bound.maxOutputTokens)||!positive(bound.maxRequests)||!sha(bound.wireLimitProofSha256))
    return null;
  return {maximumMicrosUsd:safe(BigInt(estimate(t,bound.maxInputTokens,bound.maxOutputTokens))*BigInt(bound.maxRequests)),
    sourceSha256:t.sourceSha256,wireLimitProofSha256:bound.wireLimitProofSha256};
}
// Only original verified host reservation totals can be supplied to this
// arithmetic. It must be evaluated under the existing shared ledger writer
// before the actual slot is reserved, never used as an independent ledger.
export function ordinaryAdmission(policy,{ordinaryExposureMicrosUsd,releaseExposureMicrosUsd},model,bound){
  const quote=quoteReservation(policy,model,bound);
  if(!integer(ordinaryExposureMicrosUsd)||!integer(releaseExposureMicrosUsd)||!quote||!positive(quote.maximumMicrosUsd))
    return {allowed:false,reason:'UNBOUNDED_OR_UNKNOWN_EXPOSURE'};
  const releaseHold=Math.max(policy.releaseReservedMicrosUsd,releaseExposureMicrosUsd);
  const limit=Math.max(0,Math.min(policy.ordinaryPlanMicrosUsd,policy.totalCapMicrosUsd-releaseHold));
  const after=sum(ordinaryExposureMicrosUsd,quote.maximumMicrosUsd);
  return {allowed:after<=limit,reason:after<=limit?'WITHIN_ORDINARY_LIMIT':'ORDINARY_BUDGET_EXHAUSTED',
    ordinaryLimitMicrosUsd:limit,afterAdmissionMicrosUsd:after,releaseHoldMicrosUsd:releaseHold};
}
