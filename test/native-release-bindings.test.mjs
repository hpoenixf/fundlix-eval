import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync,readdirSync,symlinkSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {prepare} from '../src/prepare-cli-smoke.mjs';
import {fingerprint,grade} from '../integrations/candidate.mjs';
import {freezeSelection,selectionJson} from '../src/frozen-selection.mjs';
import {buildReleaseReceipt,signReleaseReceipt,verifyReleaseReceipt,rebuildNativeReceiptBindings} from '../custody/release-receipt.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>hash(selectionJson(x));
const json=x=>JSON.stringify(x)+'\n';
const save=(p,x)=>writeFileSync(p,json(x));
const fixtureBytes=n=>readFileSync(new URL('../examples/native/'+n,import.meta.url));
async function setup(t){
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'native-receipt-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const batch=join(dir,'batch'),bankBytes=fixtureBytes('v1.4-cli-cases-v2.json'),book=JSON.parse(bankBytes);
  const {tasks}=await prepare(batch,'fixture-native',undefined,'2','synthetic-fixture');
  mkdirSync(join(dir,'project'));save(join(dir,'project/project.json'),{synthetic:true});
  writeFileSync(join(dir,'bank.json'),bankBytes);writeFileSync(join(batch,'release-casebook.json'),bankBytes);
  const selection=freezeSelection(book,{schema:'fundlix-eval-strata@1',strata:[{id:'all',count:book.cases.length,candidates:book.cases.map(c=>c.id)}]},'receipt-independent');
  const candidateSha=hash('synthetic commit').slice(0,40),candidateTree=hash('synthetic tree').slice(0,40);
  const nativePlan={schema:'fundlix-release-preflight-plan@3',version:'9.0.1',candidateSha,candidateTree,
    questionCount:10,minPassRateBps:9000,minQualified:9,profile:{model:'fixture-model',maxRequestsPerCase:1,maxRequestsPerVersion:150},
    eval:{sourceCommit:hash('fixture eval').slice(0,40),casebookSha256:hash(bankBytes),selectionSha256:digest(selection)},
    selection,cases:book.cases.map(c=>({caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,promptSha256:hash(c.prompt),rubricSha256:digest(c.rubric)}))};
  save(join(dir,'plan.json'),nativePlan);
  const nativeFrozenSha256=fingerprint(dir),requestSha256=hash('independently frozen fixture request');
  save(join(dir,'freeze.json'),{candidateSha,request:requestSha256,frozen:nativeFrozenSha256});
  const plan={schema:'fundlix-eval-release-plan@1',namespace:'synthetic-fixture',batchId:'fixture-native-batch',version:nativePlan.version,
    candidate:{commit:candidateSha,tree:candidateTree,artifactSha256:hash('fixture artifact external')},
    environment:{id:'stage',activationSha256:hash('fixture activation external')},
    casebookSha256:hash(bankBytes),selectionSha256:digest(selection),tasksSha256:hash(readFileSync(join(batch,'tasks.json'))),
    evalRevision:nativePlan.eval.sourceCommit,dataRevision:'fixture-data',modelRevision:'fixture-model',
    policy:{questionCount:10,minimumQualified:9,maxRequestsPerVersion:150},ledgerBefore:{sha256:hash('prior fixture ledger'),sent:12,unknown:1},
    validFrom:100,validUntil:200,slots:book.cases.map((c,i)=>({caseId:c.id,runId:tasks[i].runId,rubricSha256:digest(c.rubric),
      passPoints:c.rubric.passPoints,maximum:c.rubric.criteria.reduce((n,x)=>n+x.points,0)}))};
  const context={plan,nativeFrozenSha256,requestSha256};
  const marker=(i,name)=>join(dir,tasks[i].caseId+'.'+name);
  const reportPath=i=>join(batch,tasks[i].reportFile);
  function dispatch(i,ack=true){
    for(const suffix of ['reserved','submitted','attempt',...(ack?['sent']:[])])save(marker(i,suffix),tasks[i].runId);
  }
  function arrive(i,{text=book.cases[i].rubric.criteria[0].acceptedLines[0],runId=tasks[i].runId,fakeUsage=false}={}){
    const r=JSON.parse(fixtureBytes('lantern.report.json'));
    r.runId=runId;r.publication.content={type:'text',text};Object.assign(r.publication.receipt,{runId,rootId:runId,
      payloadHash:hash(JSON.stringify({type:'text',text}))});
    Object.assign(r.answer,{text,sha256:hash(text),bytes:Buffer.byteLength(text)});
    if(fakeUsage)r.usage={inputTokens:1,outputTokens:1,costMicrosUsd:0,receiptSha256:hash('untrusted self-report')};
    save(reportPath(i),r);save(marker(i,'readback'),hash(readFileSync(reportPath(i))));
  }
  return {dir,batch,book,context,tasks,marker,reportPath,dispatch,arrive};
}
function bytes(root){
  return readdirSync(root,{recursive:true}).sort().flatMap(n=>{
    try{return [[n,hash(readFileSync(join(root,n)))]];}catch(e){if(e.code==='EISDIR')return [];throw e;}
  });
}

test('independent native originals rebuild expected hashes and verify only synthetic policy failure',async t=>{
  const f=await setup(t);
  for(let i=0;i<f.tasks.length;i++){f.dispatch(i);f.arrive(i,{fakeUsage:i===0});}
  assert.equal(fingerprint(f.dir,{bounded:true}),f.context.nativeFrozenSha256);
  const before=bytes(f.dir),p=await rebuildNativeReceiptBindings(f.dir,f.context);
  assert.deepEqual(bytes(f.dir),before,'no capture/score materialization or ledger mutation');
  assert.equal(p.rows.length,10);assert.ok(p.rows.every(r=>r.dispatch==='sent'&&r.captureSha256&&r.answerSha256&&r.score&&r.evidenceSha256));
  assert.equal(p.rows[0].answerSha256,hash(f.book.cases[0].rubric.criteria[0].acceptedLines[0]));
  assert.ok(p.rows.every(r=>r.usage===null&&r.runtimeHealthy===false),'native report self-declared usage cannot establish usage or behavior');
  assert.equal(p.ledgerAfter.sent,22);assert.equal(p.ledgerAfter.unknown,1);
  assert.deepEqual([p.ledgerScope,p.historicalLedgerVerified,p.providerExecution,p.usageVerified,p.runtimeHealthVerified,p.flowEvidence,p.externalArtifactActivationVerified,p.releaseEligible],
    ['synthetic-native-marker-projection',false,'unverified',false,false,'local-marker-continuity-only',false,false]);
  assert.equal(p.rowsSha256,digest(p.rows));
  assert.ok(!JSON.stringify(p).includes(f.book.cases[0].prompt)&&!JSON.stringify(p).includes(f.book.cases[0].rubric.criteria[0].acceptedLines[0]));
  // Independently derived expected digests come from the native source, not
  // the envelope; the ephemeral synthetic signer only signs a separate copy.
  const signer={id:'fixture-signer',keyId:'fixture-key',algorithm:'Ed25519'},keys=generateKeyPairSync('ed25519');
  const s=buildReleaseReceipt({plan:f.context.plan,signer,observedAt:120,rows:p.rows,ledgerAfter:p.ledgerAfter});
  const e=signReleaseReceipt(s,b=>sign(null,b,keys.privateKey));
  const trust={schema:'fundlix-eval-release-trust@1',namespace:'synthetic-fixture',signer,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}),
    plan:f.context.plan,currentActivationSha256:f.context.plan.environment.activationSha256,ledgerAfterSha256:p.ledgerAfterSha256,rowsSha256:p.rowsSha256,verificationTime:130};
  const r=verifyReleaseReceipt(e,trust);
  assert.equal(r.signatureVerified,true);assert.equal(r.policySatisfied,false);assert.equal(r.releaseEligible,false);
  assert.ok(r.reasons.includes('USAGE_UNKNOWN')&&r.reasons.includes('HARD_FAULT'));
  const changed=structuredClone(s);changed.rows[0].answerSha256=hash('changed answer'); // sign again, same independent expectations
  assert.throws(()=>verifyReleaseReceipt(signReleaseReceipt(changed,b=>sign(null,b,keys.privateKey)),trust),/RECEIPT_EXPECTED_EVIDENCE/);
  assert.deepEqual(await rebuildNativeReceiptBindings(f.dir,f.context),p);
});

test('partial originals, lost ack and untouched slots retain conservative exposure',async t=>{
  const f=await setup(t);f.dispatch(0);f.arrive(0);f.dispatch(1,false);f.arrive(1);f.dispatch(2);
  const p=await rebuildNativeReceiptBindings(f.dir,f.context);
  assert.deepEqual(p.rows.slice(0,4).map(x=>x.dispatch),['sent','unknown','sent','not_sent']);
  assert.equal(p.rows[1].captureSha256,null,'same-run original without confirmed send remains unknown in this contract');
  assert.equal(p.rows[2].score,null);assert.equal(p.rows[3].attemptSha256,null);
  assert.deepEqual([p.ledgerAfter.sent,p.ledgerAfter.unknown],[14,2]);
});

test('wrong independent plan, slot, source or actual native snapshot cannot produce matching expected inputs',async t=>{
  const f=await setup(t);f.dispatch(0);f.arrive(0);
  for(const edit of [
    c=>{c.plan.candidate.commit=hash('wrong').slice(0,40);},
    c=>{c.plan.candidate.tree=hash('wrong').slice(0,40);},
    c=>{c.plan.selectionSha256=hash('wrong selection');},
    c=>{c.plan.tasksSha256=hash('wrong tasks');},
    c=>{c.plan.slots[0].runId='other-run';},
    c=>{c.plan.slots[0].rubricSha256=hash('wrong rubric');},
    c=>{c.requestSha256=hash('wrong request');},
    c=>{c.nativeFrozenSha256=hash('wrong freeze');},
    c=>{c.plan.namespace='operator-capture';},
  ]){
    const c=structuredClone(f.context);edit(c);await assert.rejects(rebuildNativeReceiptBindings(f.dir,c),/NATIVE_RECEIPT_/);
  }
  const path=f.reportPath(0),original=readFileSync(path);writeFileSync(path,Buffer.concat([original,Buffer.from(' ')]));
  await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/NATIVE_RECEIPT_READBACK_CHANGED/);
  f.arrive(0,{runId:'other-run'});
  await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/REPORT_IDENTITY_OR_SHAPE/);
  f.arrive(0);const sc=await grade(f.dir,0,f.context.nativeFrozenSha256,{persist:false,sourceType:'synthetic-fixture'});
  const scorePath=join(f.dir,f.tasks[0].caseId+'.score.json');save(scorePath,{...sc,points:999});
  await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/ORIGINAL_OR_SCORE_CHANGED/);
  rmSync(scorePath);save(f.marker(0,'sent'),'other-run');
  await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/NATIVE_RECEIPT_MARKER_MISMATCH/);
});
test('writer or moved path is not an independent stable snapshot',async t=>{
  const f=await setup(t);mkdirSync(f.dir+'.writer');t.after(()=>rmSync(f.dir+'.writer',{recursive:true,force:true}));
  await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/NATIVE_RECEIPT_WRITER_OR_PATH/);
  rmSync(f.dir+'.writer',{recursive:true,force:true});
  if(process.platform!=='win32'){
    symlinkSync(join(f.dir,'nonexistent'),f.marker(0,'attempt'));
    await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/NATIVE_RECEIPT_INPUT_MOVED/);
  }
});
test('installed-command route emits only the same safe bindings, never reads envelope',async t=>{
  const f=await setup(t);f.dispatch(0);f.arrive(0);
  const expected=await rebuildNativeReceiptBindings(f.dir,f.context),ctx=join(f.dir,'independent-context.json');save(ctx,f.context);
  const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const out=execFileSync(process.execPath,[cli,'receipt','native-bindings',f.dir,ctx],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(out),expected);
  save(ctx,{...f.context,signature:'not a context'});
  const bad=spawnSync(process.execPath,[cli,'receipt','native-bindings',f.dir,ctx],{encoding:'utf8'});
  assert.equal(bad.status,1);assert.equal(bad.stdout,'');assert.match(bad.stderr,/NATIVE_RECEIPT_CONTEXT/);
});
test('non-synthetic source is rejected before reading its bank, and raw duplicate keys fail closed',async t=>{
  const f=await setup(t);
  const manifestPath=join(f.batch,'manifest.json'),original=readFileSync(manifestPath);
  save(manifestPath,{...JSON.parse(original),sourceType:'operator-capture'});
  // Deliberately absent bank: source type must fail before any other read.
  rmSync(join(f.dir,'bank.json'));
  await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/NATIVE_RECEIPT_SOURCE_TYPE/);
  writeFileSync(manifestPath,original);writeFileSync(join(f.dir,'bank.json'),fixtureBytes('v1.4-cli-cases-v2.json'));
  f.dispatch(0);f.arrive(0);
  const path=f.reportPath(0),raw=readFileSync(path,'utf8').replace('"status":"completed"','"status":"failed","st\\u0061tus":"completed"');
  writeFileSync(path,raw);save(f.marker(0,'readback'),hash(raw)); // even a matching self-authored marker cannot hide duplicate keys
  await assert.rejects(rebuildNativeReceiptBindings(f.dir,f.context),/INPUT_DUPLICATE_JSON_KEY/);
});

test('native receipt rejects nonregular or oversized frozen inputs without blocking',async t=>{
  const f=await setup(t),ctx=join(f.dir,'independent-context.json');save(ctx,f.context);
  const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const invoke=()=>spawnSync(process.execPath,[cli,'receipt','native-bindings',f.dir,ctx],{encoding:'utf8',timeout:2500});
  for(const input of [join(f.dir,'project/project.json'),join(f.batch,f.tasks[0].questionFile)]){
    const original=readFileSync(input);rmSync(input);
    if(process.platform!=='win32'){
      execFileSync('mkfifo',[input]);
      const fifo=invoke();
      assert.equal(fifo.error,undefined,'frozen input FIFO must not block the reader');
      assert.equal(fifo.status,1);assert.equal(fifo.stdout,'');
      assert.match(fifo.stderr,/NATIVE_RECEIPT_INPUT_UNBOUNDED/);
      rmSync(input);
    }
    writeFileSync(input,Buffer.alloc(2*1024*1024+1,32));
    const large=invoke();assert.equal(large.error,undefined);
    assert.equal(large.status,1);assert.equal(large.stdout,'');
    assert.match(large.stderr,/NATIVE_RECEIPT_INPUT_UNBOUNDED/);
    writeFileSync(input,original);
  }
  assert.equal(invoke().status,0);
});
