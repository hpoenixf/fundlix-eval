import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {evaluate,questions,reviewRequirements} from '../src/evaluate.mjs';
import {prepareReviewWorkflow,inspectReviewWorkflow,runReviewPhase,ordinaryReviewExposure} from '../advisory/review-workflow.mjs';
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
    f.authorize=sharedStudyReservation({registeredStudies:async()=>[{kind:'review',directory:dir,workflowSha256:(await inspectReviewWorkflow(dir)).workflowSha256}],studyRoot:root,pricePolicyFile:price,dayOffsetMinutes:480,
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
  assert.deepEqual(f.report,evaluate(f.book,f.answers));
});
test('uncertain sending never resends; a prior confirmed adverse primary keeps its review obligation',async t=>{
  const f=fixture(t),seen=[];await prepareReviewWorkflow(f.dir);
  await advance(f,'llm','initial','unsupported',seen);
  const p=join(f.dir,'review-llm-initial');const receipt=readdirSync(p).find(x=>x.endsWith('.receipt.json'));
  rmSync(join(p,receipt)); // Original attempt exists; its receipt temporarily absent.
  const pending=await inspectReviewWorkflow(f.dir);
  assert.equal(row(pending,'llm').initial.state,'pending');
  assert.equal(row(pending,'llm').failureReview.required,true);
  const unknown=await advance(f,'llm','failureReview','supported',seen,{request:async()=>{seen.push('unknown');throw Error('transport');}});
  assert.equal(unknown.receipt.state,'unknown');
  assert.equal(row(unknown.workflow,'llm').failureReview.state,'pending');
  assert.equal((await advance(f,'llm','failureReview','supported',seen,{request:()=>assert.fail('retry unknown')})).receipt.state,'unknown');
  assert.equal(seen.length,2);
  writeFileSync(join(f.dir,'answers.json'),JSON.stringify({...f.answers,answers:[]}));
  await assert.rejects(inspectReviewWorkflow(f.dir),/REVIEW_CAPTURE_BINDING|REVIEW_WORKFLOW_CHANGED/);
});
test('missing model config and missing originals preserve pending review; no network on preparation',async t=>{
  const f=fixture(t,{initial:null,failureReview:null});
  const due=await prepareReviewWorkflow(f.dir);
  assert.equal(due.prepared.length,0);assert.equal(due.unavailable.length,6);
  assert.equal(row(due,'offline').failureReview.required,true);
  assert.equal(row(due,'offline').failureReview.state,'pending');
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
