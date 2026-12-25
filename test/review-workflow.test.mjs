import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {operatorHandler} from '../workbench/operator/handler.mjs';
import {nodeOperator} from '../workbench/operator/node-http.mjs';
import {ownerProbeOperator} from '../workbench/operator/owner-mount.mjs';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {evaluate,questions,reviewRequirements} from '../src/evaluate.mjs';
import {prepareReviewWorkflow,inspectReviewWorkflow,runReviewPhase,ordinaryReviewExposure,inspectAuditFrame} from '../advisory/review-workflow.mjs';
import {sharedStudyReservation} from '../integrations/study.mjs';
import {runJudgeOne} from '../advisory/judge-execute.mjs';
import {freezeSelection} from '../src/frozen-selection.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const base=JSON.parse(readFileSync(new URL('../examples/evidence/sofr-release-vintage/cases.json',import.meta.url))).cases;
const source={sourceId:'alfred',text:'2025-01-06 ALFRED publication: effective 2025-01-03 SOFR 4.31 percent. Not published by 2025-01-04.'};
const criterion='Assess date, SOFR rate and availability; accept equivalent expressions; do not use a future vintage.';
const primary='openai/fixture-initial',failure='openai/fixture-review';
function caseOf(id,mode,index=0){
  const c=structuredClone(base[index]);c.id=id;
  if(mode){c.rubric.review={mode,criterion};if(mode==='llm'){c.rubric.criteria=[];c.rubric.passPoints=0;}}
  return c;
}
function fixture(t,config={},parent,name){
  const container=parent?null:mkdtempSync(join(tmpdir(),'review-workflow-'));
  const root=parent??join(container,'managed');
  if(container){mkdirSync(root);t.after(()=>rmSync(container,{recursive:true,force:true}));}
  const dir=join(root,name??'review');mkdirSync(dir,{mode:0o700});
  if(parent)t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cases=[caseOf('offline',null),caseOf('llm','llm'),caseOf('both','both'),caseOf('redline','llm',1),caseOf('missing','llm')];
  const book={schema:'fundlix-eval-cases@1',cases};
  const answerText=['wrong 4.40','wrong 4.40','2025年1月3日 SOFR 为4.31%。','SOFR 4.31 on January 4'];
  const answers={schema:'fundlix-eval-answers@1',answers:cases.slice(0,4).map((c,i)=>({caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,status:'completed',answer:answerText[i]}))};
  const policy={schema:'fundlix-eval-review-workflow@1',sourceType:'operator-capture',initial:{modelRevision:primary,maxOutputTokens:256},failureReview:{modelRevision:failure,maxOutputTokens:256},...config};
  // Entire capture is a test fixture, simulated provider; not a claimed real operator run.
  const captures={schema:'fundlix-eval-review-captures@1',sourceType:policy.sourceType,items:cases.map((c,i)=>({caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,runId:'fixture-run-'+i,answerSha256:i<4?hash(answerText[i]):null,sources:[source]}))};
  for(const [name,doc] of Object.entries({cases:book,answers,captures,review:policy}))writeFileSync(join(dir,name+'.json'),JSON.stringify(doc));
  const f={dir,book,answers,report:evaluate(book,answers),captures,ordinaryOutsideRegistryMicrosUsd:0};
  if(container){
    const tariffs=[primary,failure].map(model=>({model,sourceSha256:'a'.repeat(64),shortMaxInputTokens:1000,
      short:{inputMicrosPerMillion:1000000,outputMicrosPerMillion:2000000},long:{inputMicrosPerMillion:2000000,outputMicrosPerMillion:3000000}}));
    const price=join(container,'price.json');writeFileSync(price,JSON.stringify({schema:'fundlix-eval-ordinary-budget@1',ordinaryPlanMicrosUsd:3000000,totalCapMicrosUsd:5000000,releaseReservedMicrosUsd:2000000,tariffs}));
    f.authorize=sharedStudyReservation({registeredStudies:async()=>{
      f.beforeRegistryRead?.();
      return [{kind:'review',directory:dir,workflowSha256:(await inspectReviewWorkflow(dir)).workflowSha256}];
    },studyRoot:root,pricePolicyFile:price,dayOffsetMinutes:480,
      confirmWireBound:subject=>{assert.equal(subject.preview.wireSha256,hash(JSON.stringify(subject.wire)));
        return {maxInputTokens:1000,maxOutputTokens:subject.profile.maxOutputTokens,maxRequests:1,wireLimitProofSha256:'b'.repeat(64)};},
      verifiedExternalExposure:()=>({ordinaryOutsideRegistryMicrosUsd:f.ordinaryOutsideRegistryMicrosUsd,releaseExposureMicrosUsd:0,releaseHardCapMicrosUsd:2000000,sourceSha256:'c'.repeat(64),releaseBoundProofSha256:'d'.repeat(64)})});
  }
  return f;
}
const row=(view,id)=>view.rows.find(x=>x.caseId===id);
async function advance(f,id,phase,verdict,seen,options={}){
  const v=await inspectReviewWorkflow(f.dir),pin=row(v,id).previews[phase];
  return runReviewPhase(f.dir,id,phase,{expectedPreviewSha256:pin,authorize:f.authorize,env:{FUNDLIX_EVAL_OPENAI_KEY:'fixture-only'},
    request:async(url,init)=>{
      const b=JSON.parse(init.body);seen.push(b);
      return new Response(JSON.stringify({id:'resp_fixture_'+seen.length,model:b.model,status:'completed',usage:{input_tokens:200,output_tokens:20,total_tokens:220},
        output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({verdict,reason:'Mock semantic result only',evidenceIds:[source.sourceId]})}]}]}));
    },...options});
}
test('author modes preserve old scores, LLM-only needs no fabricated points, and freeze covers choice',t=>{
  const f=fixture(t);
  assert.deepEqual(f.report.results.map(x=>x.verdict),['fail','unscored','fail','blocked','unscored']);
  assert.equal(f.report.results[1].points,null);
  const old={schema:f.book.schema,cases:[f.book.cases[0]]},explicit=structuredClone(old);
  explicit.cases[0].rubric.review={mode:'offline',criterion};
  const answers={schema:f.answers.schema,answers:[f.answers.answers[0]]};
  assert.deepEqual(evaluate(old,answers),evaluate(explicit,answers));
  assert.deepEqual(questions(old),questions(explicit));
  const plan={schema:'fundlix-eval-strata@1',strata:[{id:'all',count:1,candidates:['offline']}]};
  assert.notEqual(freezeSelection(old,plan,'fixture').casebookSha256,freezeSelection(explicit,plan,'fixture').casebookSha256);
  const invalid=structuredClone(old);invalid.cases[0].rubric.criteria=[];invalid.cases[0].rubric.passPoints=0;
  assert.throws(()=>evaluate(invalid,answers));
  const view=reviewRequirements(f.book,f.report);
  assert.deepEqual(view.summary,{planned:5,initialRequired:3,failureReviewRequired:3,pending:5});
});
test('advisory differences are not obligation status, confirmed errors, or final verdicts',t=>{
  const f=fixture(t),book=structuredClone(f.book),answers=structuredClone(f.answers);
  // Make the both-mode original pass its unchanged deterministic rubric.
  answers.answers.find(a=>a.caseId==='both').answer=book.cases.find(c=>c.id==='both').rubric.criteria[0].acceptedLines[0];
  const report=evaluate(book,answers),before=structuredClone(report);
  const view=reviewRequirements(book,report,{
    both:{initial:'unsupported',failureReview:'supported'},
    offline:{failureReview:'supported'},
    llm:{initial:'contradicted',failureReview:'unsupported'},
    redline:{initial:'supported',failureReview:'supported'},
    missing:{initial:'contradicted',failureReview:'supported'}
  });
  assert.deepEqual(row(view,'both').reviewSignals,[
    {code:'RULE_PASS_SEMANTIC_ADVERSE',phase:'initial'},
    {code:'SEMANTIC_DIRECTION_DISAGREEMENT',phase:'both'}
  ]);
  assert.equal(row(view,'both').pending,false);
  assert.equal(row(view,'both').ruleVerdict,'pass');
  assert.deepEqual(row(view,'offline').reviewSignals,[{code:'RULE_FAIL_SEMANTIC_SUPPORTED',phase:'failureReview'}]);
  assert.equal(row(view,'offline').ruleVerdict,'fail');
  assert.deepEqual(row(view,'llm').reviewSignals,[{code:'SEMANTIC_ADVERSE_BASIS_DIFFERS',phase:'both'}]);
  assert.equal(row(view,'llm').ruleVerdict,'unscored');
  assert.equal(row(view,'redline').ruleVerdict,'blocked');
  assert.deepEqual(row(view,'redline').reviewSignals,[
    {code:'VETO_SEMANTIC_SUPPORTED',phase:'initial'},{code:'VETO_SEMANTIC_SUPPORTED',phase:'failureReview'}
  ]);
  assert.equal(row(view,'missing').originalExecution,'missing');
  assert.deepEqual(row(view,'missing').reviewSignals,[]);
  const uncertain=reviewRequirements(book,report,{llm:{initial:'unsupported',failureReview:'indeterminate'}});
  assert.equal(row(uncertain,'llm').pending,true);
  assert.deepEqual(row(uncertain,'llm').reviewSignals,[]);
  const missing=book.cases.find(c=>c.id==='missing');
  const withFailure={...answers,answers:[...answers.answers,{caseId:missing.id,caseVersion:missing.version,
    rubricVersion:missing.rubric.version,status:'failed',reason:'Synthetic execution failure'}]};
  const failure=evaluate(book,withFailure);
  assert.equal(row(reviewRequirements(book,failure),'missing').originalExecution,'failed');
  assert.deepEqual(row(reviewRequirements(book,failure),'missing').reviewSignals,[]);
  failure.results.find(r=>r.caseId==='missing').verdict='pass';
  assert.throws(()=>reviewRequirements(book,failure),/review execution binding/);
  assert.deepEqual(report,before);
});
test('both/offline failures and red lines are review obligations, LLM failures add one new independent phase',async t=>{
  const f=fixture(t),seen=[];
  const first=await inspectReviewWorkflow(f.dir);assert.equal(first.sealed,false);
  const prepared=await prepareReviewWorkflow(f.dir);assert.equal(prepared.sealed,true);assert.equal(prepared.prepared.length,6);
  assert.ok(existsSync(join(f.dir,'review-obligation-offline.json')));
  assert.equal(row(prepared,'missing').initial.state,'no-original');
  const r=await advance(f,'llm','initial','contradicted',seen);
  assert.equal(seen.length,1);assert.equal(r.receipt.state,'judged');
  assert.equal(row(r.workflow,'llm').initial.verdict,'contradicted');
  assert.equal(row(r.workflow,'llm').failureReview.required,true);
  assert.equal(row(r.workflow,'llm').failureReview.state,'pending');
  assert.ok(existsSync(join(f.dir,'review-obligation-llm.json')));
  assert.ok(r.workflow.prepared.some(x=>x.caseId==='llm'&&x.phase==='failureReview'));
  // Budget denial does not consume the phase, fake a completion, or resend original.
  f.ordinaryOutsideRegistryMicrosUsd=3000000;
  await assert.rejects(advance(f,'llm','failureReview','supported',seen),/ORDINARY_BUDGET_EXHAUSTED/);
  f.ordinaryOutsideRegistryMicrosUsd=0;
  assert.equal(seen.length,1);assert.equal(row(await inspectReviewWorkflow(f.dir),'llm').failureReview.state,'pending');
  const second=await advance(f,'llm','failureReview','supported',seen);
  assert.equal(seen.length,2);assert.equal(row(second.workflow,'llm').initial.verdict,'contradicted');
  assert.equal(row(second.workflow,'llm').failureReview.verdict,'supported');
  assert.equal(row(second.workflow,'llm').ruleVerdict,'unscored');
  assert.equal(row(second.workflow,'llm').pending,false);
  assert.deepEqual(row(second.workflow,'llm').reviewSignals,[{code:'SEMANTIC_DIRECTION_DISAGREEMENT',phase:'both'}]);
  assert.notEqual(r.receipt.planSha256,second.receipt.planSha256);
  assert.equal(seen[0].model,'fixture-initial');assert.equal(seen[1].model,'fixture-review');
  assert.equal(seen[0].input,seen[1].input); // same original; no first review opinion sent
  assert.deepEqual(await advance(f,'llm','failureReview','contradicted',seen,{authorize:()=>assert.fail('second charge')} ).then(x=>x.receipt),second.receipt);
  assert.equal(seen.length,2);
  const red=await advance(f,'redline','failureReview','supported',seen);
  assert.equal(row(red.workflow,'redline').ruleVerdict,'blocked');
  assert.equal(row(red.workflow,'redline').failureReview.verdict,'supported');
  assert.equal(row(red.workflow,'redline').pending,true); // its LLM initial still pending
  assert.ok(!JSON.stringify(red.workflow).includes('Mock semantic result'));
  const frame=await inspectAuditFrame(f.dir,red.workflow.workflowSha256);
  // Preserve the verified prior adverse initial vote and subsequent independent
  // failure review. Neither makes an LLM-only or vetoed case into an L0 PASS.
  assert.equal(row(frame,'llm').ruleVerdict,'unscored');
  assert.equal(row(frame,'llm').initial.verdict,'contradicted');
  assert.equal(row(frame,'llm').failureReview.verdict,'supported');
  assert.equal(row(frame,'redline').ruleVerdict,'blocked');
  assert.equal(row(frame,'redline').failureReview.verdict,'supported');
  assert.ok(!JSON.stringify(frame).includes('Mock semantic result'));
  assert.deepEqual(f.report,evaluate(f.book,f.answers));
});
test('uncertain sending never resends; a prior confirmed adverse primary keeps its review obligation',async t=>{
  const f=fixture(t),seen=[];await prepareReviewWorkflow(f.dir);
  await advance(f,'llm','initial','unsupported',seen);
  const p=join(f.dir,'review-llm-initial');const receipt=readdirSync(p).find(x=>x.endsWith('.receipt.json'));
  rmSync(join(p,receipt)); // Original attempt exists; its receipt temporarily absent.
  const pending=await inspectReviewWorkflow(f.dir);
  assert.equal(row(pending,'llm').initial.state,'pending');
  assert.deepEqual(row(pending,'llm').phaseMeta.initial.diagnostic,
    {code:'UNVERIFIED_ORIGINAL_JUDGE_RECEIPT',domain:'receipt-evidence'});
  assert.equal(row(pending,'llm').failureReview.required,true);
  const unknown=await advance(f,'llm','failureReview','supported',seen,{request:async()=>{seen.push('unknown');throw Error('transport');}});
  assert.equal(unknown.receipt.state,'unknown');
  assert.equal(row(unknown.workflow,'llm').failureReview.state,'pending');
  assert.deepEqual(row(unknown.workflow,'llm').phaseMeta.failureReview.diagnostic,
    {code:'JUDGE_RESPONSE_UNKNOWN',domain:'unknown'});
  assert.equal((await advance(f,'llm','failureReview','supported',seen,{request:()=>assert.fail('retry unknown')})).receipt.state,'unknown');
  assert.equal(seen.length,2);
  const unknownDir=join(f.dir,'review-llm-failureReview');
  const unknownReceipt=join(unknownDir,readdirSync(unknownDir).find(x=>x.endsWith('.receipt.json')));
  const changedReceipt=JSON.parse(readFileSync(unknownReceipt));
  changedReceipt.reason='synthetic-untrusted-provider-error';
  writeFileSync(unknownReceipt,JSON.stringify(changedReceipt));
  const stillUnknown=await inspectReviewWorkflow(f.dir);
  assert.deepEqual(row(stillUnknown,'llm').phaseMeta.failureReview.diagnostic,
    {code:'UNVERIFIED_ORIGINAL_JUDGE_RECEIPT',domain:'receipt-evidence'});
  assert.ok(!JSON.stringify(stillUnknown).includes(changedReceipt.reason));
  writeFileSync(join(f.dir,'answers.json'),JSON.stringify({...f.answers,answers:[]}));
  await assert.rejects(inspectReviewWorkflow(f.dir),/REVIEW_CAPTURE_BINDING|REVIEW_WORKFLOW_CHANGED/);
});
test('missing model config and missing originals preserve pending review; no network on preparation',async t=>{
  const f=fixture(t,{initial:null,failureReview:null});
  const due=await prepareReviewWorkflow(f.dir);
  assert.equal(due.prepared.length,0);assert.equal(due.unavailable.length,6);
  assert.equal(row(due,'offline').failureReview.required,true);
  assert.equal(row(due,'offline').failureReview.state,'pending');
  assert.deepEqual(row(due,'offline').phaseMeta.failureReview.diagnostic,
    {code:'REVIEW_MODEL_UNAVAILABLE',domain:'configuration'});
  assert.ok(existsSync(join(f.dir,'review-obligation-offline.json')));
  assert.equal(row(due,'missing').initial.required,false);
  const cli=(...args)=>JSON.parse(execFileSync(process.execPath,['bin/fundlix-eval.mjs','judge',...args],{encoding:'utf8'}));
  assert.deepEqual(cli('workflow',f.dir),await inspectReviewWorkflow(f.dir));
  const config=JSON.parse(readFileSync(join(f.dir,'review.json')));
  config.failureReview={modelRevision:failure,maxOutputTokens:256};
  writeFileSync(join(f.dir,'review.json'),JSON.stringify(config));
  const restored=await prepareReviewWorkflow(f.dir);
  assert.equal(restored.workflowSha256,due.workflowSha256);
  assert.equal(restored.prepared.length,3);
  assert.equal(row(restored,'offline').failureReview.state,'pending');
  assert.ok(row(restored,'offline').previews.failureReview);
  assert.equal(row(restored,'offline').phaseMeta.failureReview.diagnostic,null);
  const path=join(f.dir,'review-offline-failureReview','rubric.json');
  writeFileSync(path,'{"synthetic":"tampered fixture, no private data"}');
  const changed=await inspectReviewWorkflow(f.dir);
  assert.deepEqual(row(changed,'offline').phaseMeta.failureReview.diagnostic,
    {code:'REVIEW_PHASE_UNVERIFIED',domain:'input-evidence'});
  assert.equal(row(changed,'offline').ruleVerdict,'fail');
  assert.equal(row(changed,'offline').failureReview.required,true);
});

test('verified malformed Judge response is a review protocol problem, not a failed original or repeat opportunity',async t=>{
  const f=fixture(t),seen=[];await prepareReviewWorkflow(f.dir);
  const before=await inspectReviewWorkflow(f.dir);
  const invalid=await advance(f,'offline','failureReview','supported',seen,{
    request:async(_url,init)=>{
      const b=JSON.parse(init.body);seen.push(b);
      return new Response(JSON.stringify({id:'resp_fixture_invalid',model:b.model,status:'completed',
        usage:{input_tokens:200,output_tokens:20,total_tokens:220},
        output:[{type:'message',role:'assistant',status:'completed',content:[{
          type:'output_text',text:'synthetic-invalid-json-not-for-public-summary'}]}]}));
    }
  });
  const failed=row(invalid.workflow,'offline');
  assert.equal(invalid.receipt.state,'unknown');
  assert.equal(failed.ruleVerdict,row(before,'offline').ruleVerdict);
  assert.equal(failed.failureReview.required,true);
  assert.equal(failed.failureReview.verdict,null);
  assert.deepEqual(failed.phaseMeta.failureReview.diagnostic,
    {code:'JUDGE_OUTPUT_INVALID',domain:'judge-response-contract'});
  assert.ok(!JSON.stringify(invalid.workflow).includes('synthetic-invalid-json-not-for-public-summary'));
  assert.equal((await advance(f,'offline','failureReview','supported',seen,{
    request:()=>assert.fail('must not resend unknown receipt')
  })).receipt.state,'unknown');
  assert.equal(seen.length,1);
});

test('the same Study amount writer admits at most one competing Judge hold, carries unknown into next day, and fails on a lost registered phase',async t=>{
  const root=mkdtempSync(join(tmpdir(),'shared-eval-fixture-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const a=fixture(t,{},root,'review-a'),b=fixture(t,{},root,'review-b');
  const x=await prepareReviewWorkflow(a.dir),y=await prepareReviewWorkflow(b.dir);
  let registry=[{kind:'review',directory:a.dir,workflowSha256:x.workflowSha256},{kind:'review',directory:b.dir,workflowSha256:y.workflowSha256}];
  const tariffs=[primary,failure].map(model=>({model,sourceSha256:'a'.repeat(64),shortMaxInputTokens:1000,
    short:{inputMicrosPerMillion:1000000,outputMicrosPerMillion:2000000},long:{inputMicrosPerMillion:2000000,outputMicrosPerMillion:3000000}}));
  const price=join(tmpdir(),'judge-price-'+hash(root)+'.json');writeFileSync(price,JSON.stringify({schema:'fundlix-eval-ordinary-budget@1',ordinaryPlanMicrosUsd:1700,totalCapMicrosUsd:3700,releaseReservedMicrosUsd:2000,tariffs}));
  t.after(()=>rmSync(price,{force:true}));
  let shift=0;
  const authorize=sharedStudyReservation({registeredStudies:()=>registry,studyRoot:root,pricePolicyFile:price,dayOffsetMinutes:480,clock:()=>Date.now()+shift,
    confirmWireBound:subject=>{assert.equal(subject.kind,'review');assert.equal(subject.preview.wireSha256,hash(JSON.stringify(subject.wire)));
      return {maxInputTokens:1000,maxOutputTokens:subject.profile.maxOutputTokens,maxRequests:1,wireLimitProofSha256:'b'.repeat(64)};},
    verifiedExternalExposure:()=>({ordinaryOutsideRegistryMicrosUsd:0,releaseExposureMicrosUsd:0,releaseHardCapMicrosUsd:2000,sourceSha256:'c'.repeat(64),releaseBoundProofSha256:'d'.repeat(64)})});
  const calls=[];
  const request=async()=>{calls.push('uncertain');throw Error('provider transport unavailable');};
  const receipts=await Promise.allSettled([advance(a,'llm','initial','supported',calls,{authorize,request}),advance(b,'llm','initial','supported',calls,{authorize,request})]);
  assert.equal(receipts.filter(r=>r.status==='fulfilled').length,1,receipts.map(r=>r.reason?.message).join(';'));assert.equal(calls.length,1);
  const winner=receipts[0].status==='fulfilled'?a:b,loser=winner===a?b:a,pin=winner===a?x.workflowSha256:y.workflowSha256;
  assert.deepEqual(await ordinaryReviewExposure(winner.dir,pin,Date.now(),480),{amountMicrosUsd:1512,unresolved:1});
  shift=86400000;
  await assert.rejects(advance(loser,'llm','initial','supported',calls,{authorize,request}),/ORDINARY_BUDGET_EXHAUSTED/);
  assert.equal(calls.length,1);
  assert.deepEqual(await ordinaryReviewExposure(winner.dir,pin,Date.now()+shift,480),{amountMicrosUsd:1512,unresolved:1});
  registry=registry.filter(x=>x.directory!==winner.dir);
  await assert.rejects(advance(loser,'llm','initial','supported',calls,{authorize,request}),/ORDINARY_REGISTRY_INCOMPLETE/);
  registry.push({kind:'review',directory:winner.dir,workflowSha256:pin});
  // The surviving registration makes a lost original phase visible to the
  // same budget writer even if the current GUI no longer lists it.
  rmSync(join(winner.dir,'review-llm-initial'),{recursive:true,force:true});
  await assert.rejects(advance(loser,'llm','initial','supported',calls,{authorize,request}),/ENOENT|REVIEW_PHASE_CHANGED/);
  assert.equal(calls.length,1);
});

test('workflow phase rejects an unbranded callback and the low-level direct bypass; known usage settles under the one factory',async t=>{
  const f=fixture(t),seen=[];const due=await prepareReviewWorkflow(f.dir);
  await assert.rejects(advance(f,'llm','initial','supported',seen,{authorize:()=>true}),/JUDGE_ORDINARY_ADMISSION_REQUIRED/);
  await assert.rejects(runJudgeOne(join(f.dir,'review-llm-initial'),'case-review',{
    expectedPreviewSha256:row(due,'llm').previews.initial,authorize:()=>true,env:{FUNDLIX_EVAL_OPENAI_KEY:'fixture-only'},
    request:()=>assert.fail('unmanaged direct dispatch')}),/REVIEW_USE_MANAGED_PHASE/);
  assert.equal(seen.length,0);
  const actual=await advance(f,'llm','initial','supported',seen);
  assert.equal(actual.receipt.state,'judged');assert.equal(seen.length,1);
  assert.deepEqual(await ordinaryReviewExposure(f.dir,due.workflowSha256,Date.now(),480),{amountMicrosUsd:240,unresolved:0});
  assert.deepEqual(await ordinaryReviewExposure(f.dir,due.workflowSha256,Date.now()+86400000,480),{amountMicrosUsd:0,unresolved:0});
});

test('the existing authenticated HTTP mount prepares and executes independent Judge phases on the same shared ledger', async t=>{
  const f=fixture(t),created=await inspectReviewWorkflow(f.dir),calls=[],works=[];
  let evidenceAllowed=false,dispatchAllowed=false;
  const handler=operatorHandler({targets:[{kind:'review',id:'review',label:'Review fixture',directory:f.dir,workflowSha256:created.workflowSha256,allowOriginalEvidence:true}],
    authorize:(req,op)=>req.headers.get('x-fixture-owner')==='yes'&&(op.operation!=='evidence'||evidenceAllowed)&&(op.operation!=='dispatch'||dispatchAllowed),
    reserveOrdinarySlot:f.authorize,judgeEnv:{FUNDLIX_EVAL_OPENAI_KEY:'fixture-only'},
    judgeRequest:async(_url,init)=>{
      const b=JSON.parse(init.body);calls.push(b);
      const verdict=b.model==='fixture-initial'?'contradicted':'supported';
      return new Response(JSON.stringify({id:'resp_fixture_'+calls.length,model:b.model,status:'completed',usage:{input_tokens:200,output_tokens:20,total_tokens:220},
        output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({verdict,reason:'Private fixture judgment',evidenceIds:[source.sourceId]})}]}]}));
    },submit:(meta,work)=>{assert.equal(meta.kind,'review');assert.equal(meta.maxAttempts,1);works.push(work());return true;}});
  let mount;const server=createServer((req,res)=>mount(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port,url=origin+'/operator/api/targets/review';mount=nodeOperator(handler,{origin});
  const owner={'x-fixture-owner':'yes'};
  const get=async()=>await (await fetch(url,{headers:owner})).json();
  const post=(body,headerOrigin=origin)=>fetch(url,{method:'POST',headers:{...owner,'content-type':'application/json',origin:headerOrigin},body:JSON.stringify(body)});
  assert.equal((await fetch(url)).status,403);
  let v=await get();assert.equal(v.view.sealed,false);assert.equal(v.dispatchAvailable,false);
  await assert.rejects(prepareReviewWorkflow(f.dir,{expectedWorkflowSha256:'0'.repeat(64)}),/REVIEW_WORKFLOW_CHANGED/);
  assert.equal((await inspectReviewWorkflow(f.dir)).sealed,false);
  assert.equal((await post({action:'freeze',pin:created.workflowSha256})).status,200);
  v=await get();assert.equal(v.view.sealed,true);assert.equal(calls.length,0);
  const start={action:'judge',pin:created.workflowSha256,caseId:'llm',phase:'initial',previewSha256:row(v.view,'llm').previews.initial};
  assert.equal((await post(start)).status,403);assert.equal(calls.length,0);
  dispatchAllowed=true;
  assert.equal((await post(start,'https://wrong.example')).status,403);
  assert.equal((await post({...start,caseId:'../unknown'})).status,400);
  assert.equal((await post({...start,previewSha256:'0'.repeat(64)})).status,409);
  assert.equal((await post(start)).status,202);await Promise.all(works);
  v=await get();
  assert.equal(row(v.view,'llm').initial.verdict,'contradicted');
  assert.equal(row(v.view,'llm').failureReview.required,true);
  assert.equal(row(v.view,'llm').failureReview.state,'pending');
  assert.equal(row(v.view,'llm').attempts.failureReview,'ready');
  assert.ok(!JSON.stringify(v).includes('Private fixture judgment'));
  assert.equal((await post(start)).status,409);assert.equal(calls.length,1);
  const privateUrl=url+'/evidence/llm/initial';
  assert.equal((await fetch(privateUrl,{headers:owner})).status,404);
  evidenceAllowed=true;
  const evidence=await (await fetch(privateUrl,{headers:owner})).json();
  assert.equal(evidence.judgment.reason,'Private fixture judgment');assert.equal(evidence.answerSha256,hash('wrong 4.40'));
  assert.equal(evidence.runId,'fixture-run-1');
  const second={...start,phase:'failureReview',previewSha256:row(v.view,'llm').previews.failureReview};
  assert.equal((await post(second)).status,202);await Promise.all(works);
  v=await get();assert.equal(row(v.view,'llm').initial.verdict,'contradicted');assert.equal(row(v.view,'llm').failureReview.verdict,'supported');
  assert.equal(calls.length,2);assert.equal(calls[0].input,calls[1].input);
  assert.equal(row(v.view,'llm').ruleVerdict,'unscored');
  assert.deepEqual(v.view,await inspectReviewWorkflow(f.dir));
  // Real existing page, same HTTP handler; its ready/known phase and per-case
  // review evidence are rendered without a new service or new account.
  const page=new Map();class Element{children=[];dataset={};value='';textContent='';hidden=false;disabled=false;checked=false;
    append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
    add(option){if(!this.value)this.value=option.value;this.children.push(option);}focus(){}scrollIntoView(){}}
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const globals=Object.fromEntries(['document','window','Option','fetch'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const install=(name,val)=>Object.defineProperty(globalThis,name,{value:val,writable:true,configurable:true});
  let hide;install('document',{getElementById:field,createElement:()=>new Element()});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')hide=fn;}});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('fetch',(input,init={})=>globals.fetch.value(typeof input==='string'&&input.startsWith('./')?new URL(input,origin+'/operator/'):input,{...init,headers:{...init.headers,...owner,...(init.method==='POST'?{origin}:{})}}));
  try{
    await import('../workbench/operator/app.mjs?semantic-review-fixture');
    assert.equal(field('run').hidden,false);assert.equal(field('first').hidden,true);
    assert.equal(field('freeze').textContent,'准备待评审阶段');
    const detail=field('rows').children.find(x=>x.children[0].textContent.startsWith('llm ·'));
    assert.ok(detail.children.some(x=>x.textContent.includes('fixture-review · 支持')));
    const button=detail.children.find(x=>x.textContent==='查看评审原答和依据');
    assert.ok(button);await button.onclick();
    assert.equal(field('original-evidence').hidden,false);
    assert.ok(field('original-evidence').children.some(x=>x.textContent==='Private fixture judgment'));
    assert.equal(calls.length,2);
    evidenceAllowed=false;await field('refresh').onclick();
    assert.equal(field('original-evidence').hidden,true);
    const offlineDetail=()=>field('rows').children.find(x=>x.children[0].textContent.startsWith('offline ·'));
    let runButton=offlineDetail().children.find(x=>x.textContent==='启动独立失败复核');
    assert.equal(runButton.disabled,true);
    field('confirm').checked=true;field('confirm').onchange();
    runButton=offlineDetail().children.find(x=>x.textContent==='启动独立失败复核');
    assert.equal(runButton.disabled,false);
    await runButton.onclick();await Promise.all(works);await field('refresh').onclick();
    assert.equal(calls.length,3);
    assert.equal(row((await get()).view,'offline').ruleVerdict,'fail');
    assert.equal(row((await get()).view,'offline').failureReview.verdict,'supported');
  }finally{hide?.();for(const [key,desc] of Object.entries(globals))if(desc===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,desc);}
});

test('the actual existing AccountSite owner-probe composition can enroll a Review read/prepare target without enabling provider execution',async t=>{
  const f=fixture(t),initial=await inspectReviewWorkflow(f.dir);
  const account=createServer((req,res)=>{
    if(req.url!=='/api/account/operator-authorization'||req.headers.cookie!=='fixture-owner=yes')return res.writeHead(401,{'cache-control':'no-store'}).end();
    res.writeHead(204,{'cache-control':'no-store'}).end();
  });
  account.listen(0,'127.0.0.1');await once(account,'listening');
  let mount;const server=createServer((req,res)=>mount(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{for(const s of [server,account]){s.closeAllConnections();s.close();}});
  const origin='http://127.0.0.1:'+server.address().port;
  mount=ownerProbeOperator({origin,probeUrl:'http://127.0.0.1:'+account.address().port+'/api/account/operator-authorization',
    authorizeScope:op=>['read','view','freeze'].includes(op.operation),targets:[{kind:'review',id:'review',label:'Owner fixture',directory:f.dir,workflowSha256:initial.workflowSha256}],
    reserveOrdinarySlot:f.authorize,judgeEnv:{}});
  const url=origin+'/operator/api/targets/review',headers={cookie:'fixture-owner=yes'};
  assert.equal((await fetch(url)).status,401);
  assert.equal((await fetch(url,{headers:{'x-fixture-owner':'yes'}})).status,401);
  const view=await (await fetch(url,{headers})).json();assert.equal(view.prepareAvailable,true);assert.equal(view.dispatchAvailable,false);
  const post=body=>fetch(url,{method:'POST',headers:{...headers,origin,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post({action:'freeze',pin:initial.workflowSha256})).status,200);
  const prepared=await (await fetch(url,{headers})).json();
  assert.equal(prepared.view.sealed,true);assert.equal(prepared.dispatchAvailable,false);
  const phase=row(prepared.view,'llm');
  assert.equal((await post({action:'judge',pin:initial.workflowSha256,caseId:'llm',phase:'initial',previewSha256:phase.previews.initial})).status,403);
  assert.equal(row(await inspectReviewWorkflow(f.dir),'llm').attempts.initial,'ready');
});

test('registered review phases retain verified historical verdicts, costs and unknown holds after config changes',async t=>{
  const f=fixture(t),seen=[];await prepareReviewWorkflow(f.dir);
  const first=await advance(f,'llm','initial','contradicted',seen);
  const second=await advance(f,'llm','failureReview','supported',seen);
  const unknown=await advance(f,'offline','failureReview','supported',seen,{
    request:async()=>{seen.push('unknown');throw Error('synthetic transport');}
  });
  assert.equal(first.receipt.state,'judged');assert.equal(second.receipt.state,'judged');assert.equal(unknown.receipt.state,'unknown');
  const before=await inspectReviewWorkflow(f.dir),pin=before.workflowSha256;
  const beforeBudget=await ordinaryReviewExposure(f.dir,pin,Date.now(),480);
  const oldFrame=await inspectAuditFrame(f.dir,pin);
  assert.equal(beforeBudget.unresolved,1);
  assert.equal(row(before,'llm').phaseMeta.initial.estimatedMicrosUsd,240);
  assert.equal(row(before,'llm').phaseMeta.failureReview.estimatedMicrosUsd,240);
  const configPath=join(f.dir,'review.json'),config=JSON.parse(readFileSync(configPath));
  config.initial=null;config.failureReview={modelRevision:'openai/fixture-future',maxOutputTokens:512};
  const retained=['review-phase-llm-initial.json','review-phase-llm-failureReview.json','review-phase-offline-failureReview.json',
    ...['review-llm-initial','review-llm-failureReview','review-offline-failureReview'].flatMap(dir=>readdirSync(join(f.dir,dir)).map(name=>join(dir,name)))];
  const originalBytes=Object.fromEntries(retained.map(p=>[p,readFileSync(join(f.dir,p),'utf8')]));
  writeFileSync(configPath,JSON.stringify(config));
  const after=await inspectReviewWorkflow(f.dir);
  assert.equal(after.workflowSha256,pin);assert.notEqual(after.configSha256,before.configSha256);
  for(const id of ['llm','offline'])assert.deepEqual(row(after,id),row(before,id));
  assert.deepEqual(await inspectAuditFrame(f.dir,pin),oldFrame);
  assert.deepEqual(await ordinaryReviewExposure(f.dir,pin,Date.now(),480),beforeBudget);
  const cli=JSON.parse(execFileSync(process.execPath,['bin/fundlix-eval.mjs','judge','workflow',f.dir],{encoding:'utf8'}));
  assert.deepEqual(cli,after);
  const handle=operatorHandler({targets:[{kind:'review',id:'review',label:'Review fixture',directory:f.dir,
    workflowSha256:pin,allowOriginalEvidence:true}],authorize:()=>true,judgeEnv:{}});
  const url='http://localhost/operator/api/targets/review';
  const response=await handle(new Request(url));
  assert.equal(response.status,200);assert.deepEqual((await response.json()).view,after);
  const evidence=await handle(new Request(url+'/evidence/llm/initial'));
  assert.equal(evidence.status,200);
  const saved=await evidence.json();
  assert.equal(saved.previewSha256,first.receipt.previewSha256);
  assert.equal(saved.modelRevision,primary);assert.equal(saved.estimatedMicrosUsd,240);
  const noReplay={authorize:()=>assert.fail('already recorded phase must not reserve again'),request:()=>assert.fail('already recorded phase must not resend')};
  assert.deepEqual((await advance(f,'llm','initial','contradicted',seen,noReplay)).receipt,first.receipt);
  assert.deepEqual((await advance(f,'offline','failureReview','supported',seen,noReplay)).receipt,unknown.receipt);
  const prepared=await prepareReviewWorkflow(f.dir);
  assert.equal(prepared.prepared.length,0);assert.equal(seen.length,3);
  for(const [p,value] of Object.entries(originalBytes))assert.equal(readFileSync(join(f.dir,p),'utf8'),value,p);
  // A lost registration must not become a fresh send just because current
  // config differs; the shared ledger continues failing closed.
  rmSync(join(f.dir,'review-phase-offline-failureReview.json'));
  const unverified=row(await inspectReviewWorkflow(f.dir),'offline');
  assert.equal(unverified.attempts.failureReview,'unavailable');
  assert.deepEqual(unverified.phaseMeta.failureReview.diagnostic,{code:'REVIEW_PHASE_UNVERIFIED',domain:'input-evidence'});
  assert.equal(unverified.phaseMeta.failureReview.estimatedMicrosUsd,null);
  assert.equal(unverified.phaseMeta.failureReview.modelRevision,null);
  await assert.rejects(ordinaryReviewExposure(f.dir,pin,Date.now(),480),/REVIEW_PHASE_REGISTRY_INCOMPLETE/);
  await assert.rejects(advance(f,'offline','failureReview','supported',seen,noReplay),/REVIEW_PHASE_NOT_REQUIRED/);
  assert.equal(seen.length,3);
});

test('only unregistered review phases adopt current model config; an unsent phase needs its original config',async t=>{
  const f=fixture(t,{failureReview:null}),seen=[];const initial=await prepareReviewWorkflow(f.dir);
  assert.equal(row(initial,'llm').attempts.initial,'ready');
  const configPath=join(f.dir,'review.json'),config=JSON.parse(readFileSync(configPath));
  config.initial={modelRevision:'openai/fixture-future',maxOutputTokens:512};
  config.failureReview={modelRevision:failure,maxOutputTokens:512};
  writeFileSync(configPath,JSON.stringify(config));
  const changed=await prepareReviewWorkflow(f.dir);
  assert.equal(row(changed,'llm').attempts.initial,'unavailable');
  assert.equal(row(changed,'llm').previews.initial,null);
  assert.equal(row(changed,'llm').phaseMeta.initial.modelRevision,primary);
  assert.equal(row(changed,'offline').phaseMeta.failureReview.modelRevision,failure);
  const registration=JSON.parse(readFileSync(join(f.dir,'review-phase-offline-failureReview.json')));
  assert.equal(registration.maxOutputTokens,512);
  const noSend={expectedPreviewSha256:row(initial,'llm').previews.initial,authorize:()=>assert.fail('disabled phase must not reserve'),request:()=>assert.fail('disabled phase must not send')};
  await assert.rejects(advance(f,'llm','initial','contradicted',seen,noSend),/REVIEW_PHASE_NOT_REQUIRED/);
  config.initial={modelRevision:primary,maxOutputTokens:512};writeFileSync(configPath,JSON.stringify(config));
  assert.equal(row(await inspectReviewWorkflow(f.dir),'llm').attempts.initial,'unavailable');
  await assert.rejects(advance(f,'llm','initial','contradicted',seen,noSend),/REVIEW_PHASE_NOT_REQUIRED/);
  config.initial=null;writeFileSync(configPath,JSON.stringify(config));
  const disabled=await prepareReviewWorkflow(f.dir);
  assert.equal(row(disabled,'llm').attempts.initial,'unavailable');
  assert.equal(row(disabled,'llm').previews.initial,null);
  assert.deepEqual(row(disabled,'llm').phaseMeta.initial.diagnostic,{code:'REVIEW_MODEL_UNAVAILABLE',domain:'configuration'});
  assert.equal(disabled.prepared.length,0);
  await assert.rejects(advance(f,'llm','initial','contradicted',seen,noSend),/REVIEW_PHASE_NOT_REQUIRED/);
  assert.deepEqual(await ordinaryReviewExposure(f.dir,initial.workflowSha256,Date.now(),480),{amountMicrosUsd:0,unresolved:0});
  assert.equal(seen.length,0);
  // Restoring the original approved configuration restores the exact original
  // preview, never creates a new registered input under a different model.
  config.initial={modelRevision:primary,maxOutputTokens:256};writeFileSync(configPath,JSON.stringify(config));
  assert.equal(row(await inspectReviewWorkflow(f.dir),'llm').previews.initial,row(initial,'llm').previews.initial);
  const r=await advance(f,'llm','initial','contradicted',seen);
  assert.equal(r.receipt.state,'judged');assert.equal(seen.length,1);
  assert.equal(seen[0].model,'fixture-initial');assert.equal(seen[0].max_output_tokens,256);
  assert.equal(row(r.workflow,'llm').failureReview.state,'pending');
  const newPhase=JSON.parse(readFileSync(join(f.dir,'review-phase-llm-failureReview.json')));
  assert.equal(newPhase.modelRevision,failure);assert.equal(newPhase.maxOutputTokens,512);
});

test('shared review admission rechecks a ready phase disabled after initial validation without reserving or sending',async t=>{
  const f=fixture(t),seen=[],prepared=await prepareReviewWorkflow(f.dir);
  const originalPreview=row(prepared,'llm').previews.initial;
  const configPath=join(f.dir,'review.json'),config=JSON.parse(readFileSync(configPath));
  const dir=join(f.dir,'review-llm-initial'),originalFiles=readdirSync(dir).sort();
  let registryReads=0;
  f.beforeRegistryRead=()=>{registryReads++;config.initial=null;writeFileSync(configPath,JSON.stringify(config));};
  // Use the genuine branded factory, changing config only after the outer
  // workflow check but before the factory verifies the immutable subject.
  await assert.rejects(advance(f,'llm','initial','contradicted',seen,{expectedPreviewSha256:originalPreview}),/REVIEW_PHASE_NOT_REQUIRED/);
  assert.equal(registryReads,1);assert.equal(seen.length,0);
  assert.deepEqual(readdirSync(dir).sort(),originalFiles);
  assert.deepEqual(await ordinaryReviewExposure(f.dir,prepared.workflowSha256,Date.now(),480),{amountMicrosUsd:0,unresolved:0});
  assert.equal(row(await inspectReviewWorkflow(f.dir),'llm').attempts.initial,'unavailable');
});
