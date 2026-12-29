import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {selectionJson} from '../src/selection-plan.mjs';
import {buildReleaseReceipt,canonicalReleaseReceipt,signReleaseReceipt,verifyReleaseReceipt,releaseReceiptFixture} from '../custody/release-receipt.mjs';

const digest=x=>createHash('sha256').update(selectionJson(x)).digest('hex');
const newHash=x=>digest(['synthetic',x]);
function fixture(edit=()=>{}){
  const {envelope,trust}=releaseReceiptFixture();
  const {plan,signer,observedAt,rows,ledgerAfter}=structuredClone(envelope.statement);
  const input={plan,signer,observedAt,rows,ledgerAfter};edit(input);
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const statement=buildReleaseReceipt(input);
  const signed=signReleaseReceipt(statement,bytes=>sign(null,bytes,privateKey));
  const independentlyExpected={...trust,signer:structuredClone(signer),publicKeyPem:publicKey.export({type:'spki',format:'pem'}),
    plan:structuredClone(plan),currentActivationSha256:plan.environment.activationSha256,
    ledgerAfterSha256:ledgerAfter.sha256,rowsSha256:digest(rows)};
  return {envelope:signed,trust:independentlyExpected,privateKey};
}

test('canonical selection bytes; synthetic signature never authorizes release',()=>{
  const {envelope,trust}=releaseReceiptFixture(),before=structuredClone(envelope);
  const s=envelope.statement,renamed=Object.fromEntries(Object.entries(s).reverse());
  assert.deepEqual(canonicalReleaseReceipt(renamed),canonicalReleaseReceipt(s));
  assert.equal(canonicalReleaseReceipt(s).toString('utf8'),selectionJson(s));
  const verified=verifyReleaseReceipt(envelope,trust);
  assert.deepEqual(verified.counts,{sent:30,originals:30,qualified:27,unknown:0,redline:0,unscored:0,runtimeFaults:0,flowFaults:0,usageUnknown:0});
  assert.equal(verified.signatureVerified,true);assert.equal(verified.bindingsVerified,true);
  assert.equal(verified.policySatisfied,true);assert.equal(verified.releaseEligible,false);
  assert.equal(verified.providerExecution,'unverified');assert.deepEqual(envelope,before);
  assert.ok(!JSON.stringify({envelope,trust}).includes('PRIVATE KEY'));
});

test('signed bytes bind answer, artifact, plan, signer, usage receipt and ledger; independent trust is mandatory',()=>{
  const {envelope,trust,privateKey}=fixture();
  for(const edit of [
    s=>{s.rows[0].answerSha256=newHash('changed-answer');},
    s=>{s.rows[0].usage.receiptSha256=newHash('changed-usage');},
    s=>{s.plan.candidate.artifactSha256=newHash('changed-artifact');s.planSha256=digest(s.plan);},
    s=>{s.plan.tasksSha256=newHash('changed-tasks');s.planSha256=digest(s.plan);},
    s=>{s.ledgerAfter.sha256=newHash('changed-ledger');},
  ]){
    const changed=structuredClone(envelope);edit(changed.statement);
    assert.throws(()=>verifyReleaseReceipt(changed,trust),/RECEIPT_SIGNATURE_INVALID/);
    const resigned=signReleaseReceipt(changed.statement,b=>sign(null,b,privateKey));
    assert.throws(()=>verifyReleaseReceipt(resigned,trust),/RECEIPT_EXPECTED_PLAN_OR_ACTIVATION|RECEIPT_EXPECTED_EVIDENCE/);
  }
  for(const edit of [
    t=>{t.signer.keyId='another-key';},t=>{t.signer.id='another-signer';},
    t=>{t.publicKeyPem=releaseReceiptFixture().trust.publicKeyPem;},
    t=>{t.currentActivationSha256=newHash('wrong-activation');},
    t=>{t.verificationTime=201;},t=>{t.verificationTime=119;},
    t=>{t.namespace='operator-capture';},t=>{t.plan.namespace='operator-capture';},
  ]){
    const t=structuredClone(trust);edit(t);
    assert.throws(()=>verifyReleaseReceipt(envelope,t),/RECEIPT_/);
  }
  const selfKey={...envelope,publicKeyPem:trust.publicKeyPem};
  assert.throws(()=>verifyReleaseReceipt(selfKey,trust),/RECEIPT_ENVELOPE_INVALID/);
  assert.throws(()=>verifyReleaseReceipt(envelope,null),/RECEIPT_TRUST_INVALID/);
});

test('exact slot, run, rubric, attempt, capture and count/ledger consistency are mandatory',()=>{
  for(const edit of [
    p=>p.rows.pop(),p=>{p.rows[1].runId=p.rows[0].runId;},
    p=>{p.plan.slots[1].runId=p.plan.slots[0].runId;},
    p=>{p.rows[1].rubricSha256=newHash('wrong-rubric');},
    p=>{p.rows[1].attemptSha256=p.rows[0].attemptSha256;},
    p=>{p.rows[1].captureSha256=p.rows[0].captureSha256;},
    p=>{p.rows[1].usage.receiptSha256=p.rows[0].usage.receiptSha256;},
    p=>{p.rows[0].score.points=0;},p=>{p.rows[0].score.points=100;},
    p=>{p.ledgerAfter.sent--;},p=>{p.rows[0].captureSha256=null;},
    p=>{p.plan.slots[0].caseId=p.plan.slots[1].caseId;},
  ])assert.throws(()=>fixture(edit),/RECEIPT_/);
  const f=releaseReceiptFixture();f.envelope.statement.counts.qualified=30;
  assert.throws(()=>verifyReleaseReceipt(f.envelope,f.trust),/RECEIPT_COUNT_BINDING/);
});

test('a valid trusted signature with failure, unknown or excessive exposure is not a satisfied policy',()=>{
  const cases=[
    [p=>{p.rows[0].score={verdict:'fail',points:0};},'BELOW_THRESHOLD'],
    [p=>{p.rows[0].score={verdict:'blocked',points:1};},'HARD_FAULT'],
    [p=>{p.rows[0].runtimeHealthy=false;},'HARD_FAULT'],
    [p=>{p.rows[0].flowHealthy=false;},'HARD_FAULT'],
    [p=>{p.rows[0].usage=null;},'USAGE_UNKNOWN'],
    [p=>{p.rows[0].score=null;},'INCOMPLETE_BATCH'],
    [p=>{Object.assign(p.rows[0],{dispatch:'unknown',captureSha256:null,answerSha256:null,evidenceSha256:null,score:null,usage:null});p.ledgerAfter.sent--;p.ledgerAfter.unknown++;},'INCOMPLETE_BATCH'],
    [p=>{Object.assign(p.rows[0],{dispatch:'not_sent',attemptSha256:null,captureSha256:null,answerSha256:null,evidenceSha256:null,score:null,usage:null});p.ledgerAfter.sent--;},'INCOMPLETE_BATCH'],
    [p=>{p.plan.ledgerBefore.unknown+=110;p.ledgerAfter.unknown+=110;},'VERSION_BUDGET_EXCEEDED']
  ];
  for(const [edit,code] of cases){
    const {envelope,trust}=fixture(edit),r=verifyReleaseReceipt(envelope,trust);
    assert.equal(r.signatureVerified,true);assert.equal(r.releaseEligible,false);
    assert.equal(r.policySatisfied,false);assert.ok(r.reasons.includes(code),code);
  }
});
test('CLI uses independent trust, outputs canonical bytes, and separates invalid vs unsatisfied',t=>{
  const root=mkdtempSync(join(tmpdir(),'receipt-contract-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const call=(...args)=>execFileSync(process.execPath,[cli,'receipt',...args],{encoding:'utf8'});
  const f=JSON.parse(call('fixture')),e=join(root,'envelope.json'),k=join(root,'trust.json'),s=join(root,'statement.json');
  for(const [path,value] of [[e,f.envelope],[k,f.trust],[s,f.envelope.statement]])writeFileSync(path,JSON.stringify(value));
  assert.equal(call('canonicalize',s),selectionJson(f.envelope.statement));
  assert.deepEqual(JSON.parse(call('verify',e,k)),verifyReleaseReceipt(f.envelope,f.trust));
  const fail=fixture(p=>{p.rows[0].usage=null;});
  writeFileSync(e,JSON.stringify(fail.envelope));writeFileSync(k,JSON.stringify(fail.trust));
  let p=spawnSync(process.execPath,[cli,'receipt','verify',e,k],{encoding:'utf8'});
  assert.equal(p.status,2);assert.equal(JSON.parse(p.stdout).policySatisfied,false);
  fail.trust.publicKeyPem=f.trust.publicKeyPem;writeFileSync(k,JSON.stringify(fail.trust));
  p=spawnSync(process.execPath,[cli,'receipt','verify',e,k],{encoding:'utf8'});
  assert.equal(p.status,1);assert.equal(p.stdout,'');assert.match(p.stderr,/RECEIPT_SIGNATURE_INVALID/);
});

test('wire duplicate keys (including escaped aliases), nonfinite and type-mixed numbers fail closed',t=>{
  const root=mkdtempSync(join(tmpdir(),'receipt-wire-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const f=releaseReceiptFixture(),e=join(root,'envelope.json'),k=join(root,'trust.json'),s=join(root,'statement.json');
  const eText=JSON.stringify(f.envelope),kText=JSON.stringify(f.trust),sText=JSON.stringify(f.envelope.statement);
  const invoke=(mode,...files)=>spawnSync(process.execPath,[cli,'receipt',mode,...files],{encoding:'utf8'});
  for(const [file,raw] of [
    [e,eText.replace('"qualified":27','"qualified":0,"qualified":27')],
    [e,eText.replace('"qualified":27','"qu\\u0061lified":0,"qualified":27')],
    [k,kText.replace('"verificationTime":130','"verificationTime":1,"verificationTime":130')],
    [s,sText.replace('"questionCount":30','"questionCount":1,"questionCount":30')],
  ]){
    writeFileSync(e,eText);writeFileSync(k,kText);writeFileSync(s,sText);writeFileSync(file,raw);
    const p=file===s?invoke('canonicalize',s):invoke('verify',e,k);
    assert.equal(p.status,1);assert.equal(p.stdout,'');assert.match(p.stderr,/RECEIPT_DUPLICATE_JSON_KEY/);
  }
  for(const raw of [eText.replace('"qualified":27','"qualified":1e999'),eText.replace('"qualified":27','"qualified":"27"'),eText.replace('"qualified":27','"qualified":9007199254740992')]){
    writeFileSync(e,raw);writeFileSync(k,kText);
    const p=invoke('verify',e,k);assert.equal(p.status,1);assert.equal(p.stdout,'');
  }
  // Arbitrary object order, escaped unique keys and harmless whitespace still
  // verify against the same canonical statement and independent trust.
  writeFileSync(e,JSON.stringify(Object.fromEntries(Object.entries(f.envelope).reverse()),null,4).replace('"qualified"','"qu\\u0061lified"'));
  writeFileSync(k,kText);assert.equal(invoke('verify',e,k).status,0);
  const badTrust=structuredClone(f.trust);badTrust.publicKeyPem+='\n';
  assert.throws(()=>verifyReleaseReceipt(f.envelope,badTrust),/RECEIPT_SIGNATURE_INVALID/);
});

test('delivery evidence freezes the complete plan before activation and verifies the original signed plan after launch',async()=>{
  const {preactivationPlanSha256,verifyDeliveryReceipt}=await import('../custody/release-receipt.mjs');
  const {envelope,trust}=fixture();
  const s=envelope.statement,plan=s.plan;
  const pendingPlan={...plan,environment:{...plan.environment,activationSha256:null}};
  const pin=preactivationPlanSha256(pendingPlan);
  assert.match(pin,/^[a-f0-9]{64}$/);
  assert.notEqual(pin,s.planSha256);
  assert.equal(pin,digest({schema:'fundlix-eval-preactivation-plan@1',plan:pendingPlan}));
  assert.throws(()=>preactivationPlanSha256(plan),/RECEIPT_PLAN_INVALID/);
  assert.throws(()=>canonicalReleaseReceipt({...s,plan:pendingPlan,planSha256:digest(pendingPlan)}),/RECEIPT_PLAN_INVALID/);

  // Same casebook and policy, a different observed child identity. The existing
  // signed full-plan digest must change, but the independently pre-frozen
  // digest must not. The verifier still requires the new actual activation.
  const next=fixture(p=>{p.plan.environment.activationSha256=newHash('new-activation');});
  assert.notEqual(next.envelope.statement.planSha256,s.planSha256);
  assert.equal(preactivationPlanSha256({...next.trust.plan,environment:{...next.trust.plan.environment,activationSha256:null}}),pin);
  const first=verifyDeliveryReceipt(envelope,trust,pin),second=verifyDeliveryReceipt(next.envelope,next.trust,pin);
  assert.deepEqual(first,{
    schema:'deploy-evidence-verification@1',
    binding:{namespace:'synthetic-fixture',issuer:{id:s.signer.id,keyId:s.signer.keyId},
      candidate:{revision:plan.candidate.commit,tree:plan.candidate.tree,artifactSha256:plan.candidate.artifactSha256},
      environment:'stage',activationSha256:plan.environment.activationSha256,planSha256:pin,
      rowsSha256:digest(s.rows),ledgerSha256:s.ledgerAfter.sha256,statementSha256:digest(s)},
    observedAt:s.observedAt,signatureVerified:true,bindingsVerified:true,policySatisfied:true,
    providerExecution:'unverified',releaseEligible:false,counts:{total:plan.policy.questionCount,...s.counts}
  });
  assert.equal(second.binding.planSha256,first.binding.planSha256);
  assert.notEqual(second.binding.activationSha256,first.binding.activationSha256);
  assert.notEqual(second.binding.statementSha256,first.binding.statementSha256);
  assert.throws(()=>verifyDeliveryReceipt(next.envelope,{...next.trust,currentActivationSha256:trust.currentActivationSha256},pin),/RECEIPT_EXPECTED_PLAN_OR_ACTIVATION/);
  assert.throws(()=>verifyDeliveryReceipt(envelope,trust,s.planSha256),/RECEIPT_PREACTIVATION_PLAN_MISMATCH/);
});

test('delivery bridge refuses changed freeze, original rows, signer and usage even with a valid new signature',async()=>{
  const {preactivationPlanSha256,verifyDeliveryReceipt}=await import('../custody/release-receipt.mjs');
  const {envelope,trust,privateKey}=fixture();
  const pending=structuredClone(trust.plan);pending.environment.activationSha256=null;
  const pin=preactivationPlanSha256(pending);
  for(const edit of [
    p=>{p.candidate.commit=newHash('commit').slice(0,40);},
    p=>{p.candidate.tree=newHash('tree').slice(0,40);},
    p=>{p.candidate.artifactSha256=newHash('artifact');},
    p=>{p.casebookSha256=newHash('book');},p=>{p.selectionSha256=newHash('selection');},
    p=>{p.tasksSha256=newHash('tasks');},p=>{p.evalRevision='changed-eval';},
    p=>{p.dataRevision='changed-data';},p=>{p.modelRevision='changed-model';},
    p=>{p.policy.minimumQualified--;},p=>{p.policy.maxRequestsPerVersion++;},
    p=>{p.ledgerBefore.sent++;},p=>{p.ledgerBefore.unknown++;},p=>{p.ledgerBefore.sha256=newHash('ledger');},
    p=>{p.slots[0].rubricSha256=newHash('rubric');},p=>{p.slots[0].runId='another-run';},
    p=>{p.validUntil++;},p=>{p.validFrom--;},p=>{p.batchId='another-batch';},p=>{p.version='0.0.2';}
  ]){
    const changed=structuredClone(pending);edit(changed);
    assert.notEqual(preactivationPlanSha256(changed),pin);
  }
  const changed=fixture(p=>{p.plan.tasksSha256=newHash('other frozen tasks');});
  const signed=verifyReleaseReceipt(changed.envelope,changed.trust);
  assert.equal(signed.policySatisfied,true);
  assert.throws(()=>verifyDeliveryReceipt(changed.envelope,changed.trust,pin),/RECEIPT_PREACTIVATION_PLAN_MISMATCH/);
  for(const edit of [
    s=>{s.rows[0].answerSha256=newHash('other answer');},
    s=>{s.rows[0].usage.receiptSha256=newHash('other usage');},
    s=>{s.ledgerAfter.sha256=newHash('other ledger');}
  ]){
    const updated=structuredClone(envelope.statement);edit(updated);
    const reSigned=signReleaseReceipt(updated,b=>sign(null,b,privateKey));
    assert.throws(()=>verifyDeliveryReceipt(reSigned,trust,pin),/RECEIPT_EXPECTED_EVIDENCE/);
  }
  assert.throws(()=>verifyDeliveryReceipt(envelope,{...trust,publicKeyPem:changed.trust.publicKeyPem},pin),/RECEIPT_SIGNATURE_INVALID/);
  assert.throws(()=>verifyDeliveryReceipt(envelope,trust,null),/RECEIPT_PREACTIVATION_PIN_INVALID/);
  const unresolved=fixture(p=>{p.rows[0].usage=null;});
  const observed=verifyDeliveryReceipt(unresolved.envelope,unresolved.trust,pin);
  assert.equal(observed.counts.usageUnknown,1);
  assert.equal(observed.policySatisfied,false);assert.equal(observed.releaseEligible,false);
  assert.equal(observed.providerExecution,'unverified');
  const lost=fixture(p=>{
    Object.assign(p.rows[0],{dispatch:'unknown',captureSha256:null,answerSha256:null,evidenceSha256:null,score:null,usage:null});
    p.ledgerAfter.sent--;p.ledgerAfter.unknown++;
  });
  const unknown=verifyDeliveryReceipt(lost.envelope,lost.trust,pin);
  assert.equal(unknown.counts.unknown,1);assert.equal(unknown.counts.total,30);
  assert.equal(unknown.policySatisfied,false);assert.equal(unknown.releaseEligible,false);
});
