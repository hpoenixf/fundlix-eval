import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {selectionJson} from '../src/selection-plan.mjs';
import {reconcileUsageEvidence} from '../custody/release-receipt.mjs';

const h=x=>createHash('sha256').update('synthetic:'+x).digest('hex');
const digest=x=>createHash('sha256').update(selectionJson(x)).digest('hex');
const namespace='synthetic-fixture';
function setup(known=false){
  const identity={candidateSha:h('candidate').slice(0,40),planSha256:h('plan'),runId:'fixture-run',
    attemptSha256:h('attempt'),requestSha256:h('request'),providerRequestSha256:h('provider-request')};
  const original={schema:'fundlix-eval-usage-original@1',namespace,identity,observedAtMs:100,
    receiptSha256:known?h('original-receipt'):null,usage:known?{input:20,output:10,cached:null}:null,
    costEvidence:known?'synthetic':'unknown',costMicrosUsd:known?40:null};
  const first={schema:'fundlix-eval-usage-observation@1',namespace,identity:structuredClone(identity),
    sequence:1,previousSha256:digest(original),observedAtMs:110,receiptSha256:h('late-receipt'),
    kind:known?'correction':'late-observation',usage:{input:30,output:11,cached:2},costEvidence:'estimated',costMicrosUsd:70};
  const second={...structuredClone(first),sequence:2,previousSha256:digest(first),observedAtMs:120,receiptSha256:h('corrected-receipt'),
    kind:'correction',usage:{input:32,output:12,cached:2},costEvidence:'synthetic',costMicrosUsd:82};
  const packet={schema:'fundlix-eval-usage-reconciliation-packet@1',namespace,original,observations:[first,second]};
  // In a synthetic test only, this represents independently retained custody
  // digests. Production authority is neither implemented nor inferred here.
  const trust={schema:'fundlix-eval-usage-reconciliation-trust@1',namespace,originalSha256:digest(original),
    observationSha256s:[digest(first),digest(second)]};
  return {packet,trust};
}
const pin=(f)=>{f.trust.originalSha256=digest(f.packet.original);f.trust.observationSha256s=f.packet.observations.map(digest);};
const immutable=r=>assert.deepEqual([r.providerExecution,r.actualBillVerified,r.budgetHoldReleased,r.ledgerChanged,r.replayedRequests,r.releaseEligible],
  ['unverified',false,false,false,0,false]);

test('unknown original, later usage and correction remain distinct; duplicate readbacks/order are idempotent',()=>{
  const f=setup(),before=structuredClone(f),r=reconcileUsageEvidence(f.packet,f.trust);
  assert.equal(r.status,'later-evidence-observed');assert.equal(r.reason,null);
  assert.deepEqual([r.original.usage,r.original.costEvidence,r.original.costMicrosUsd],[null,'unknown',null]);
  assert.deepEqual(r.history.map(e=>[e.kind,e.usage.input,e.costEvidence,e.costMicrosUsd]),
    [['late-observation',30,'estimated',70],['correction',32,'synthetic',82]]);
  assert.equal(r.latest.sha256,digest(f.packet.observations[1]));
  assert.equal(r.latest.previousSha256,digest(f.packet.observations[0]));
  assert.equal(r.sourceAuthentication,'synthetic-digest-consistency-only');immutable(r);
  assert.deepEqual(f,before);
  const [a,b]=f.packet.observations;
  assert.deepEqual(reconcileUsageEvidence({...f.packet,observations:[b,a,b,a]},f.trust),r);
  assert.deepEqual(reconcileUsageEvidence(f.packet,{...f.trust,observationSha256s:[...f.trust.observationSha256s].reverse()}),r);
});

test('known original and its corrections never rewrite historic value or claim actual billing',()=>{
  const f=setup(true),r=reconcileUsageEvidence(f.packet,f.trust);
  assert.deepEqual([r.original.usage.input,r.original.costEvidence,r.original.costMicrosUsd],[20,'synthetic',40]);
  assert.deepEqual([r.latest.usage.input,r.latest.costEvidence,r.latest.costMicrosUsd],[32,'synthetic',82]);
  immutable(r);
  const no=setup();no.packet.observations=[];no.trust.observationSha256s=[];
  const read=reconcileUsageEvidence(no.packet,no.trust);
  assert.equal(read.status,'unknown');assert.equal(read.reason,'NO_LATER_EVIDENCE');assert.equal(read.original.costMicrosUsd,null);assert.equal(read.latest,null);immutable(read);
  const unchanged=setup(true);unchanged.packet.observations=[];unchanged.trust.observationSha256s=[];
  assert.equal(reconcileUsageEvidence(unchanged.packet,unchanged.trust).status,'no-later-evidence');
  const fill=setup(true);fill.packet.original.costEvidence='unknown';fill.packet.original.costMicrosUsd=null;
  fill.packet.observations=fill.packet.observations.slice(0,1);
  Object.assign(fill.packet.observations[0],{kind:'late-observation',previousSha256:digest(fill.packet.original),
    usage:structuredClone(fill.packet.original.usage)});pin(fill);
  assert.equal(reconcileUsageEvidence(fill.packet,fill.trust).status,'later-evidence-observed');
  fill.packet.observations[0].usage.input++;pin(fill);
  assert.equal(reconcileUsageEvidence(fill.packet,fill.trust).reason,'CORRECTION_REQUIRED');
  const partial=setup();partial.packet.observations[1].costEvidence='unknown';partial.packet.observations[1].costMicrosUsd=null;pin(partial);
  const uncertain=reconcileUsageEvidence(partial.packet,partial.trust);
  assert.equal(uncertain.status,'unknown');assert.equal(uncertain.reason,'LATEST_USAGE_OR_COST_UNKNOWN');
  assert.equal(uncertain.latest.usage.input,32);assert.equal(uncertain.latest.costMicrosUsd,null);
  assert.equal(uncertain.history[0].costMicrosUsd,70);immutable(uncertain);
});

test('independent expected digest cannot be copied or silently omitted; origin collisions remain unqualified',()=>{
  const f=setup();f.packet.observations[0].usage.input=999;
  const untrusted=reconcileUsageEvidence(f.packet,f.trust);
  assert.equal(untrusted.reason,'OBSERVATION_UNVERIFIED');assert.equal(untrusted.latest,null);immutable(untrusted);
  const omitted=setup();omitted.packet.observations.pop();
  const missing=reconcileUsageEvidence(omitted.packet,omitted.trust);
  assert.equal(missing.reason,'OBSERVATION_MISSING');assert.equal(missing.history.length,0);immutable(missing);
  const noAuth=setup();noAuth.trust.observationSha256s=[];
  assert.equal(reconcileUsageEvidence(noAuth.packet,noAuth.trust).reason,'OBSERVATION_UNVERIFIED');
  const wrongOriginal=setup();wrongOriginal.trust.originalSha256=h('wrong');
  assert.throws(()=>reconcileUsageEvidence(wrongOriginal.packet,wrongOriginal.trust),/USAGE_ORIGINAL_UNVERIFIED/);
  const noTrust=setup();assert.throws(()=>reconcileUsageEvidence(noTrust.packet,null),/USAGE_TRUST_INVALID/);
  for(const key of ['candidateSha','planSha256','runId','attemptSha256','requestSha256','providerRequestSha256']){
    const f=setup();
    f.packet.observations[0].identity[key]=key==='candidateSha'?h('wrong').slice(0,40):key==='runId'?'other-run':h('wrong');
    pin(f); // even a separately listed digest cannot change the original identity
    const r=reconcileUsageEvidence(f.packet,f.trust);
    assert.equal(r.reason,'ORIGIN_IDENTITY_CHANGED',key);assert.equal(r.original.usage,null);immutable(r);
  }
  const crossNamespace=setup();crossNamespace.packet.observations[0].namespace='operator-capture';pin(crossNamespace);
  assert.equal(reconcileUsageEvidence(crossNamespace.packet,crossNamespace.trust).reason,'OBSERVATION_UNVERIFIED');
  const absentId=setup();absentId.packet.original.identity.providerRequestSha256=null;
  for(const r of absentId.packet.observations)r.identity.providerRequestSha256=null;
  absentId.packet.observations[0].previousSha256=digest(absentId.packet.original);
  absentId.packet.observations[1].previousSha256=digest(absentId.packet.observations[0]);pin(absentId);
  assert.equal(reconcileUsageEvidence(absentId.packet,absentId.trust).reason,'PROVIDER_REQUEST_UNBOUND');
});

test('conflicting revision, receipt reuse, chain gap/clock drift and unauthorized cost classes fail closed',()=>{
  for(const edit of [
    f=>{f.packet.observations[1].sequence=1;},
    f=>{f.packet.observations[1].sequence=3;},
    f=>{f.packet.observations[1].previousSha256=h('wrong');},
    f=>{f.packet.observations[1].observedAtMs=f.packet.observations[0].observedAtMs;},
    f=>{f.packet.observations[1].receiptSha256=f.packet.observations[0].receiptSha256;},
  ]){
    const f=setup();edit(f);pin(f);
    const r=reconcileUsageEvidence(f.packet,f.trust);
    assert.equal(r.reason,'OBSERVATION_CHAIN_CONFLICT');assert.equal(r.latest,null);immutable(r);
  }
  for(const edit of [
    f=>{f.packet.observations[0].costEvidence='observed';},
    f=>{f.packet.observations[0].costMicrosUsd='70';},
    f=>{f.packet.observations[0].usage.cached=999;},
    f=>{f.packet.observations[0].usage.input=Infinity;},
  ]){
    const f=setup();edit(f);pin(f);const r=reconcileUsageEvidence(f.packet,f.trust);
    assert.equal(r.reason,'OBSERVATION_UNVERIFIED');immutable(r);
  }
  const falseCorrection=setup();falseCorrection.packet.observations[0].kind='correction';pin(falseCorrection);
  assert.equal(reconcileUsageEvidence(falseCorrection.packet,falseCorrection.trust).reason,'ORIGINAL_OBSERVATION_REQUIRED');
  const falseLate=setup(true);falseLate.packet.observations[0].kind='late-observation';pin(falseLate);
  assert.equal(reconcileUsageEvidence(falseLate.packet,falseLate.trust).reason,'CORRECTION_REQUIRED');
});

test('CLI projects same independent inputs, distinct unknown/bad exits and rejects duplicate keys',t=>{
  const root=mkdtempSync(join(tmpdir(),'usage-receipt-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const p=join(root,'packet.json'),k=join(root,'trust.json'),cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const f=setup(),raw=JSON.stringify(f.packet);writeFileSync(p,raw);writeFileSync(k,JSON.stringify(f.trust));
  const call=()=>spawnSync(process.execPath,[cli,'receipt','reconcile-usage',p,k],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[cli,'receipt','reconcile-usage',p,k],{encoding:'utf8'})),
    reconcileUsageEvidence(f.packet,f.trust));
  const bad=setup();bad.packet.observations.pop();writeFileSync(p,JSON.stringify(bad.packet));writeFileSync(k,JSON.stringify(bad.trust));
  let x=call();assert.equal(x.status,2);assert.equal(JSON.parse(x.stdout).reason,'OBSERVATION_MISSING');
  writeFileSync(p,raw.replace('"sequence":1','"sequence":99,"sequen\\u0063e":1'));writeFileSync(k,JSON.stringify(f.trust));
  x=call();assert.equal(x.status,1);assert.equal(x.stdout,'');assert.match(x.stderr,/RECEIPT_DUPLICATE_JSON_KEY/);
  writeFileSync(p,raw);writeFileSync(k,JSON.stringify(f.trust).replace('"originalSha256":','"originalSha256":"ignored","originalSha256":'));
  x=call();assert.equal(x.status,1);assert.equal(x.stdout,'');assert.match(x.stderr,/RECEIPT_DUPLICATE_JSON_KEY/);
});

test('late evidence may fill missing cached tokens without changing known usage or cost',t=>{
  const fill=(costKnown=true)=>{
    const f=setup(true);
    if(!costKnown){f.packet.original.costEvidence='unknown';f.packet.original.costMicrosUsd=null;}
    f.packet.observations=f.packet.observations.slice(0,1);
    Object.assign(f.packet.observations[0],{kind:'late-observation',previousSha256:digest(f.packet.original),
      usage:{input:20,output:10,cached:2},costEvidence:costKnown?'synthetic':'estimated',costMicrosUsd:costKnown?40:70});
    pin(f);return f;
  };
  for(const costKnown of [true,false]){
    const f=fill(costKnown),before=structuredClone(f),r=reconcileUsageEvidence(f.packet,f.trust);
    assert.equal(r.status,'later-evidence-observed');
    assert.deepEqual(r.original.usage,{input:20,output:10,cached:null});
    assert.deepEqual(r.latest.usage,{input:20,output:10,cached:2});
    assert.equal(r.latest.kind,'late-observation');assert.deepEqual(f,before);immutable(r);
  }
  const partial=fill(false);partial.packet.observations[0].costEvidence='unknown';
  partial.packet.observations[0].costMicrosUsd=null;pin(partial);
  const unresolved=reconcileUsageEvidence(partial.packet,partial.trust);
  assert.equal(unresolved.reason,'LATEST_USAGE_OR_COST_UNKNOWN');assert.equal(unresolved.latest.usage.cached,2);immutable(unresolved);
  const root=mkdtempSync(join(tmpdir(),'usage-cached-late-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const p=join(root,'packet.json'),k=join(root,'trust.json'),cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const known=fill();writeFileSync(p,JSON.stringify(known.packet));writeFileSync(k,JSON.stringify(known.trust));
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[cli,'receipt','reconcile-usage',p,k],{encoding:'utf8'})),
    reconcileUsageEvidence(known.packet,known.trust));
  // The only new eligible path fills a previously absent dimension, never
  // changes known counts, deletes known usage, or silently corrects cost.
  for(const edit of [
    f=>{f.packet.observations[0].usage.input++;},
    f=>{f.packet.observations[0].usage.output++;},
    f=>{f.packet.original.usage.cached=1;},
    f=>{f.packet.observations[0].costMicrosUsd++;},
    f=>{f.packet.observations[0].costEvidence='estimated';},
    f=>{f.packet.observations[0].usage.cached=null;}
  ]){
    const f=fill();edit(f);f.packet.observations[0].previousSha256=digest(f.packet.original);pin(f);
    const r=reconcileUsageEvidence(f.packet,f.trust);
    assert.equal(r.reason,'CORRECTION_REQUIRED');assert.equal(r.latest,null);immutable(r);
  }
  const f=fill(),a=f.packet.observations[0];
  f.packet.observations.push({...structuredClone(a),sequence:2,previousSha256:digest(a),observedAtMs:120,
    receiptSha256:h('second-late'),usage:{...a.usage,cached:3}});
  pin(f);assert.equal(reconcileUsageEvidence(f.packet,f.trust).reason,'CORRECTION_REQUIRED');
  f.packet.observations[1].kind='correction';pin(f);
  assert.equal(reconcileUsageEvidence(f.packet,f.trust).latest.usage.cached,3);
});

test('separate late receipts fill usage, cached tokens and cost without corrections or replay',()=>{
  const f=setup(),[first,second]=f.packet.observations;
  Object.assign(first,{usage:{input:30,output:11,cached:null},costEvidence:'unknown',costMicrosUsd:null});
  Object.assign(second,{kind:'late-observation',previousSha256:digest(first),
    usage:{input:30,output:11,cached:2},costEvidence:'unknown',costMicrosUsd:null});
  const third={...structuredClone(second),sequence:3,previousSha256:digest(second),observedAtMs:130,
    receiptSha256:h('late-cost-receipt'),costEvidence:'estimated',costMicrosUsd:70};
  // The intermediate useful evidence remains incomplete until cost arrives.
  pin(f);
  const incomplete=reconcileUsageEvidence(f.packet,f.trust);
  assert.equal(incomplete.status,'unknown');
  assert.equal(incomplete.reason,'LATEST_USAGE_OR_COST_UNKNOWN');
  assert.equal(incomplete.latest.usage.cached,2);
  assert.equal(incomplete.latest.costMicrosUsd,null);
  f.packet.observations.push(third);pin(f);
  const before=structuredClone(f),r=reconcileUsageEvidence(f.packet,f.trust);
  assert.equal(r.status,'later-evidence-observed');
  assert.deepEqual(r.history.map(x=>[x.kind,x.usage.cached,x.costMicrosUsd]),[
    ['late-observation',null,null],['late-observation',2,null],['late-observation',2,70]
  ]);
  assert.deepEqual([r.original.usage,r.original.costMicrosUsd],[null,null]);
  assert.deepEqual(f,before);immutable(r);
  assert.deepEqual(reconcileUsageEvidence({...f.packet,observations:[third,first,second,first]},f.trust),r);
});

test('later gap filling does not change or drop facts already learned',()=>{
  for(const [edit,expected] of [
    [row=>{row.usage.input++;},'CORRECTION_REQUIRED'],
    [row=>{row.usage.output++;},'CORRECTION_REQUIRED'],
    [row=>{row.usage.cached=3;},'CORRECTION_REQUIRED'],
    [row=>{row.usage.cached=null;},'CORRECTION_REQUIRED'],
    [row=>{row.usage=null;row.costEvidence='unknown';row.costMicrosUsd=null;},'CORRECTION_REQUIRED'],
  ]){
    const f=setup(),[a,b]=f.packet.observations;
    Object.assign(a,{costEvidence:'unknown',costMicrosUsd:null});
    Object.assign(b,{kind:'late-observation',previousSha256:digest(a),usage:structuredClone(a.usage)});
    edit(b);pin(f);
    const r=reconcileUsageEvidence(f.packet,f.trust);
    assert.equal(r.reason,expected);assert.equal(r.latest,null);immutable(r);
  }
  for(const edit of [
    x=>{x.costMicrosUsd++;},
    x=>{x.costEvidence='synthetic';},
    x=>{x.costEvidence='unknown';x.costMicrosUsd=null;}
  ]){
    const f=setup(),[a,b]=f.packet.observations;
    a.usage.cached=null;
    Object.assign(b,{kind:'late-observation',previousSha256:digest(a),usage:{...a.usage,cached:2},
      costEvidence:a.costEvidence,costMicrosUsd:a.costMicrosUsd});
    edit(b);pin(f);
    const r=reconcileUsageEvidence(f.packet,f.trust);
    assert.equal(r.reason,'CORRECTION_REQUIRED');assert.equal(r.latest,null);immutable(r);
  }
});

test('cost may arrive before cached accounting; a correction becomes the next known baseline',()=>{
  const f=setup(),[first,second]=f.packet.observations;
  first.usage.cached=null;
  Object.assign(second,{kind:'late-observation',previousSha256:digest(first),
    usage:{...first.usage,cached:2},costEvidence:first.costEvidence,costMicrosUsd:first.costMicrosUsd});
  pin(f);const r=reconcileUsageEvidence(f.packet,f.trust);
  assert.equal(r.status,'later-evidence-observed');assert.equal(r.latest.usage.cached,2);immutable(r);
  // Explicit correction raises the known input total but leaves cost unknown.
  Object.assign(second,{kind:'correction',usage:{input:first.usage.input+1,output:first.usage.output,cached:2},
    costEvidence:'unknown',costMicrosUsd:null});
  const late={...structuredClone(second),sequence:3,previousSha256:digest(second),observedAtMs:130,
    receiptSha256:h('correction-late-cost'),kind:'late-observation',costEvidence:'estimated',costMicrosUsd:99};
  f.packet.observations.push(late);pin(f);
  const corrected=reconcileUsageEvidence(f.packet,f.trust);
  assert.equal(corrected.status,'later-evidence-observed');assert.equal(corrected.latest.usage.input,31);
  assert.equal(corrected.latest.costMicrosUsd,99);immutable(corrected);
});
