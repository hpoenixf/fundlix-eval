// Pure budget arithmetic for ordinary Eval's existing Run evidence.
// No price discovery, API key, provider call or separate accounting store.
// The host supplies reviewed standard-tier tariff/limits bound to its actual
// wire profile. Unknown usage is never zero or refund evidence.
const check=(ok,code)=>{if(!ok)throw Error(code);};
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const positive=x=>integer(x)&&x>0;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const keys=(x,fields)=>object(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const safe=x=>{check(x>=0n&&x<=BigInt(Number.MAX_SAFE_INTEGER),'BUDGET_OVERFLOW');return Number(x);};
const sum=(...values)=>safe(values.reduce((n,v)=>n+BigInt(v),0n));
const ceil=(micros,tokens)=>safe((BigInt(micros)*BigInt(tokens)+999999n)/1000000n);

function validateTariff(t){
  const rate=x=>keys(x,['inputMicrosPerMillion','outputMicrosPerMillion'])&&positive(x.inputMicrosPerMillion)&&positive(x.outputMicrosPerMillion);
  check(keys(t,['model','sourceSha256','shortMaxInputTokens','short','long'])&&typeof t.model==='string'&&
    /^[a-z0-9][a-z0-9._/:-]{0,127}$/.test(t.model)&&sha(t.sourceSha256)&&positive(t.shortMaxInputTokens)&&
    rate(t.short)&&rate(t.long)&&t.long.inputMicrosPerMillion>=t.short.inputMicrosPerMillion&&
    t.long.outputMicrosPerMillion>=t.short.outputMicrosPerMillion,'INVALID_TARIFF');
}
export function ordinaryBudget(policy){
  check(keys(policy,['schema','ordinaryPlanMicrosUsd','totalCapMicrosUsd','releaseReservedMicrosUsd','tariffs'])&&
    policy.schema==='fundlix-eval-ordinary-budget@1'&&positive(policy.ordinaryPlanMicrosUsd)&&
    positive(policy.totalCapMicrosUsd)&&integer(policy.releaseReservedMicrosUsd)&&
    policy.releaseReservedMicrosUsd<=policy.totalCapMicrosUsd&&Array.isArray(policy.tariffs)&&policy.tariffs.length>0,
    'INVALID_BUDGET_POLICY');
  const tariffs=new Map();
  for(const t of policy.tariffs){
    validateTariff(t);
    check(!tariffs.has(t.model),'INVALID_TARIFF');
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
export function ordinaryAdmission(policy,{ordinaryExposureMicrosUsd,releaseExposureMicrosUsd,releaseHardCapMicrosUsd},model,bound){
  const quote=quoteReservation(policy,model,bound);
  if(!integer(ordinaryExposureMicrosUsd)||!integer(releaseExposureMicrosUsd)||
    (releaseHardCapMicrosUsd!==undefined&&(!integer(releaseHardCapMicrosUsd)||releaseHardCapMicrosUsd<releaseExposureMicrosUsd))||!quote||!positive(quote.maximumMicrosUsd))
    return {allowed:false,reason:'UNBOUNDED_OR_UNKNOWN_EXPOSURE'};
  const releaseHold=Math.max(policy.releaseReservedMicrosUsd,releaseExposureMicrosUsd,releaseHardCapMicrosUsd??0);
  const limit=Math.max(0,Math.min(policy.ordinaryPlanMicrosUsd,policy.totalCapMicrosUsd-releaseHold));
  const after=sum(ordinaryExposureMicrosUsd,quote.maximumMicrosUsd);
  return {allowed:after<=limit,reason:after<=limit?'WITHIN_ORDINARY_LIMIT':'ORDINARY_BUDGET_EXHAUSTED',
    ordinaryLimitMicrosUsd:limit,afterAdmissionMicrosUsd:after,releaseHoldMicrosUsd:releaseHold};
}

// Calendar belongs to the host policy, not the browser or a mutable model
// choice. Carry unresolved holds across every day until verified settlement.
export function budgetDay(atMs,offsetMinutes){
  check(positive(atMs)&&Number.isInteger(offsetMinutes)&&offsetMinutes>=-720&&offsetMinutes<=840,'INVALID_BUDGET_DAY');
  return new Date(atMs+offsetMinutes*60000).toISOString().slice(0,10);
}
export function buildSlotReservation(policy,model,bound,identity,exposure){
  const {policySha256,externalExposureSha256,releaseBoundProofSha256,registrySha256,reservedAtMs,dayOffsetMinutes}=identity;
  const quote=quoteReservation(policy,model,bound),decision=ordinaryAdmission(policy,exposure,model,bound);
  check(quote&&decision.allowed&&sha(policySha256)&&sha(externalExposureSha256)&&sha(releaseBoundProofSha256)&&sha(registrySha256),'INVALID_BUDGET_RESERVATION');
  budgetDay(reservedAtMs,dayOffsetMinutes);
  const {ordinaryPlanMicrosUsd,totalCapMicrosUsd,releaseReservedMicrosUsd}=policy;
  return {schema:'fundlix-study-slot-budget@1',policySha256,externalExposureSha256,releaseBoundProofSha256,registrySha256,reservedAtMs,dayOffsetMinutes,
    policyLimits:{ordinaryPlanMicrosUsd,totalCapMicrosUsd,releaseReservedMicrosUsd},exposure:structuredClone(exposure),
    receipt:{ordinaryLimitMicrosUsd:decision.ordinaryLimitMicrosUsd,afterAdmissionMicrosUsd:decision.afterAdmissionMicrosUsd,releaseHoldMicrosUsd:decision.releaseHoldMicrosUsd},
    tariff:structuredClone(policy.tariffs.get(model)),bound:structuredClone(bound),maximumMicrosUsd:quote.maximumMicrosUsd};
}
export function validateSlotReservation(value,model,maxOutputTokens){
  check(keys(value,['schema','policySha256','externalExposureSha256','releaseBoundProofSha256','registrySha256','reservedAtMs','dayOffsetMinutes','policyLimits','exposure','receipt','tariff','bound','maximumMicrosUsd'])&&
    value.schema==='fundlix-study-slot-budget@1'&&sha(value.policySha256)&&sha(value.externalExposureSha256)&&sha(value.releaseBoundProofSha256)&&sha(value.registrySha256)&&
    keys(value.policyLimits,['ordinaryPlanMicrosUsd','totalCapMicrosUsd','releaseReservedMicrosUsd'])&&
    keys(value.exposure,['ordinaryExposureMicrosUsd','releaseExposureMicrosUsd','releaseHardCapMicrosUsd'])&&integer(value.exposure.releaseHardCapMicrosUsd)&&
    keys(value.receipt,['ordinaryLimitMicrosUsd','afterAdmissionMicrosUsd','releaseHoldMicrosUsd']),
    'INVALID_BUDGET_RESERVATION');
  budgetDay(value.reservedAtMs,value.dayOffsetMinutes);validateTariff(value.tariff);
  check(value.tariff.model===model&&value.bound?.maxOutputTokens===maxOutputTokens&&value.bound?.maxRequests===1,
    'INVALID_BUDGET_RESERVATION');
  const policy=ordinaryBudget({schema:'fundlix-eval-ordinary-budget@1',...value.policyLimits,tariffs:[value.tariff]}),
    quote=quoteReservation(policy,model,value.bound),decision=ordinaryAdmission(policy,value.exposure,model,value.bound);
  check(quote&&value.maximumMicrosUsd===quote.maximumMicrosUsd&&positive(value.maximumMicrosUsd)&&decision.allowed&&
    value.receipt.ordinaryLimitMicrosUsd===decision.ordinaryLimitMicrosUsd&&value.receipt.afterAdmissionMicrosUsd===decision.afterAdmissionMicrosUsd&&
    value.receipt.releaseHoldMicrosUsd===decision.releaseHoldMicrosUsd,'INVALID_BUDGET_RESERVATION');
  return policy;
}
export function slotExposure(value,model,maxOutputTokens,{usage,settledAtMs},nowMs,offsetMinutes){
  const policy=validateSlotReservation(value,model,maxOutputTokens);
  // A timezone change would silently move today's holds; require a host
  // migration rather than allowing a different calendar at the next start.
  check(offsetMinutes===value.dayOffsetMinutes,'BUDGET_CALENDAR_CHANGED');
  const date=budgetDay(nowMs,offsetMinutes),amount=value.maximumMicrosUsd;
  const cost=reportedCost(policy,model,usage);
  if(!cost||!positive(settledAtMs))return {amountMicrosUsd:amount,unresolved:true};
  check(settledAtMs>=value.reservedAtMs&&cost.inputTokens<=value.bound.maxInputTokens&&
    cost.outputTokens<=value.bound.maxOutputTokens&&cost.estimatedMicrosUsd<=amount,'BUDGET_WIRE_BOUND_MISMATCH');
  // A running Study may finish concurrently after this admission scan's
  // timestamp. It was still unresolved at that instant; retain the hold.
  if(settledAtMs>nowMs)return {amountMicrosUsd:amount,unresolved:true};
  // Account the verified conservative amount on both admission and settlement
  // date when a result spans midnight. No double count within the same day.
  return {amountMicrosUsd:[budgetDay(value.reservedAtMs,offsetMinutes),budgetDay(settledAtMs,offsetMinutes)].includes(date)?
    cost.estimatedMicrosUsd:0,unresolved:false};
}
