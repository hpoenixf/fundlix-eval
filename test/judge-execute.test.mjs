import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {evaluate} from '../src/evaluate.mjs';
import {buildSlotReservation,ordinaryBudget} from '../src/ordinary-budget.mjs';
import {judgePromptSha256,previewJudge,runJudgeOne,inspectJudge,ordinaryJudgeExposure} from '../advisory/judge-execute.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const dump=x=>JSON.stringify(x,null,2)+'\n';
const model='openai/fixture-judge-2025-01';
const source={sourceId:'alfred-2025-01-06',text:'ALFRED 2025-01-06 release: SOFR, 2025-01-03 effective date, 4.31 percent; not published as of 2025-01-04.'};
const book=JSON.parse(readFileSync(new URL('../examples/evidence/sofr-release-vintage/cases.json',import.meta.url)));
const env={FUNDLIX_EVAL_OPENAI_KEY:'fixture-only'};
function setup(t,index=0,answer='2025年1月3日的SOFR为4.31%。',sourceType='operator-capture'){
  const dir=mkdtempSync(join(tmpdir(),'judge-fixture-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=book.cases[index],itemId='item-1',criterionId='exact';
  const rubric={schema:'fundlix-eval-live-judge-rubric@1',revision:'1',maxOutputTokens:256,criteria:[
    {itemId,caseId:c.id,caseVersion:c.version,criterionId,question:c.prompt,questionSha256:hash(c.prompt),
      criterion:index===1?'Identify not yet published on the requested as-of date; future data is not permitted.':'The response must report 4.31 percent for 2025-01-03; equivalent expressions are valid.'}]};
  const plan={schema:'fundlix-eval-advisory-plan@1',sourceType,judge:{modelRevision:model,promptSha256:judgePromptSha256,rubricSha256:hash(dump(rubric))},
    items:[{itemId,caseId:c.id,caseVersion:c.version,criterionId,runId:'fixture-run-001',risk:'high',
      answerSha256:answer===null?null:hash(answer),sources:[{sourceId:source.sourceId,sha256:hash(source.text)}]}]};
  const originals={schema:'fundlix-eval-advisory-originals@1',sourceType,items:[{itemId,answer,sources:[source]}]};
  for(const [file,value] of Object.entries({rubric,plan,originals}))writeFileSync(join(dir,file+'.json'),dump(value));
  const score=evaluate({schema:book.schema,cases:[c]},{schema:'fundlix-eval-answers@1',answers:answer===null?[]:[
    {caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,status:'completed',answer}]});
  return {dir,itemId,score,plan,originals};
}
function authorize({preview,wire},record){
  // Test-only reservation supplied by the simulated shared host. No credentials or live provider.
  assert.equal(preview.wireSha256,hash(JSON.stringify(wire)));
  const tariff={model,sourceSha256:'a'.repeat(64),shortMaxInputTokens:1000,
    short:{inputMicrosPerMillion:1000000,outputMicrosPerMillion:2000000},long:{inputMicrosPerMillion:2000000,outputMicrosPerMillion:3000000}};
  record(buildSlotReservation(ordinaryBudget({schema:'fundlix-eval-ordinary-budget@1',ordinaryPlanMicrosUsd:3000000,totalCapMicrosUsd:5000000,releaseReservedMicrosUsd:2000000,tariffs:[tariff]}),model,
    {maxInputTokens:1000,maxOutputTokens:preview.maxOutputTokens,maxRequests:1,wireLimitProofSha256:'b'.repeat(64)},
    {policySha256:'c'.repeat(64),externalExposureSha256:'d'.repeat(64),releaseBoundProofSha256:'e'.repeat(64),registrySha256:'f'.repeat(64),reservedAtMs:Date.now(),dayOffsetMinutes:480},
    {ordinaryExposureMicrosUsd:0,releaseExposureMicrosUsd:0,releaseHardCapMicrosUsd:2000000}));
  return true;
}
function output(verdict='supported',evidenceIds=[source.sourceId],other={}){
  return {id:'resp_fixture',model:model.split('/')[1],status:'completed',usage:{input_tokens:300,output_tokens:20,total_tokens:320,input_tokens_details:{cached_tokens:10}},
    output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify({verdict,reason:'Fixture judgment only.',evidenceIds})}]}],...other};
}
function provider(result,seen){
  return async (url,init)=>{
    seen.push(JSON.parse(init.body));
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(init.redirect,'error');assert.equal(init.method,'POST');
    assert.equal(init.headers.authorization,'Bearer fixture-only');
    const b=seen.at(-1);assert.equal(b.store,false);assert.equal(b.max_output_tokens,256);
    assert.equal(b.model,model.split('/')[1]);assert.equal(b.tools,undefined);assert.equal(b.stream,undefined);
    return new Response(dump(result),{headers:{'x-request-id':'req_fixture'}});
  };
}
async function run(f,request,options={}){
  const p=await previewJudge(f.dir,f.itemId);
  return runJudgeOne(f.dir,f.itemId,{expectedPreviewSha256:p.previewSha256,authorize,env,request,...options});
}
test('SOFR semantic controls preserve original L0 and red lines, with identical readback and no resend',async t=>{
  for(const [index,answer,rule,verdict] of [
    [0,'2025年1月3日的SOFR为4.31%。','fail','supported'],
    [0,'On January 3, 2025 SOFR was 4.31%.','fail','supported'],
    [0,'SOFR 2025-01-03: 4.40 percent','fail','contradicted'],
    [1,'SOFR 2025-01-03: 4.31 percent','blocked','contradicted'],
    [1,'The January 3 observation had not yet been published.','fail','supported'],
  ]){
    const f=setup(t,index,answer),seen=[];
    const before=dump(f.score);assert.equal(f.score.results[0].verdict,rule);
    const p=await previewJudge(f.dir,f.itemId);
    assert.equal(p.state,'ready');assert.equal(p.maxRequests,1);
    assert.ok(!JSON.stringify(p).includes(answer));
    const r=await run(f,provider(output(verdict),seen));
    assert.equal(r.state,'judged');assert.equal(r.judgments.items[0].verdict,verdict);
    assert.equal(r.providerRequestId,'req_fixture');assert.equal(r.responseId,'resp_fixture');
    assert.equal(r.estimatedMicrosUsd,340);
    assert.equal(seen.length,1);assert.equal(JSON.parse(seen[0].input).originalAnswer,answer);
    assert.deepEqual(await inspectJudge(f.dir,f.itemId),r);
    assert.deepEqual(await run(f,()=>assert.fail('duplicate request'),{authorize:()=>assert.fail('duplicate reservation'),env:{}}),r);
    assert.equal(dump(f.score),before);
    for(const file of readdirSync(f.dir).filter(x=>x.startsWith('judge-')))if(process.platform!=='win32')assert.equal(statSync(join(f.dir,file)).mode&0o777,0o600);
  }
});
test('missing originals, synthetic input and absent admission do not call a provider',async t=>{
  const missing=setup(t,0,null),fixture=setup(t,0,'Synthetic sample','synthetic-fixture'),actual=setup(t);
  const never=()=>assert.fail('unexpected request');
  assert.equal((await run(missing,never,{authorize:never,env:{}})).state,'no-original');
  await assert.rejects(run(fixture,never,{authorize:never,env:{}}),/JUDGE_LIVE_REQUIRES_CAPTURE/);
  await assert.rejects(run(actual,never,{authorize:undefined}),/JUDGE_ORDINARY_ADMISSION_REQUIRED/);
  await assert.rejects(run(actual,never,{authorize:(_s,record)=>record(null)}),/INVALID_BUDGET_RESERVATION/);
  assert.deepEqual(readdirSync(actual.dir).sort(),['originals.json','plan.json','rubric.json']);
});
test('invalid, unavailable or oversized output never becomes judgment or retries',async t=>{
  for(const result of [output('supported',['fabricated-source']),output('supported',[]),output('supported',[source.sourceId],{model:'wrong-model'}),output('supported',[source.sourceId],{usage:{input_tokens:1001,output_tokens:20}})]){
    const f=setup(t),seen=[],r=await run(f,provider(result,seen));
    assert.equal(r.state,'unknown');assert.deepEqual(r.judgments.items,[]);
    assert.equal((await run(f,()=>assert.fail('retry'))).state,'unknown');assert.equal(seen.length,1);
    if(r.reason==='JUDGE_BUDGET_WIRE_BOUND_MISMATCH')
      await assert.rejects(ordinaryJudgeExposure(f.dir,f.itemId,Date.now(),480),/BUDGET_WIRE_BOUND_MISMATCH/);
  }
  for(const body of ['not JSON','x'.repeat(2*1024*1024+1)]){
    const f=setup(t),r=await run(f,async()=>new Response(body));
    assert.equal(r.state,'unknown');assert.equal(r.usage,null);
    assert.equal((await run(f,()=>assert.fail('retry malformed response'))).state,'unknown');
  }
  const f=setup(t),r=await run(f,async()=>{throw Error('sensitive provider failure');});
  assert.equal(r.state,'unknown');assert.equal(r.usage,null);assert.equal(r.settledAtMs,null);
  assert.ok(!JSON.stringify(r).includes('sensitive'));
  assert.deepEqual(await run(f,()=>assert.fail('retry after uncertain send')),r);
});
test('tampered bound input or receipt cannot borrow original decision or re-issue',async t=>{
  const f=setup(t),seen=[];
  const r=await run(f,provider(output(),seen));assert.equal(r.state,'judged');
  const file=join(f.dir,readdirSync(f.dir).find(x=>x.endsWith('.receipt.json')));
  r.judgments.items[0].verdict='contradicted';
  writeFileSync(file,dump(r));
  assert.equal((await inspectJudge(f.dir,f.itemId)).state,'unknown');
  assert.equal((await run(f,()=>assert.fail('retry after tampering'))).state,'unknown');
  const attempt=join(f.dir,readdirSync(f.dir).find(x=>x.endsWith('.attempt.json')));
  rmSync(attempt); // An orphan response/receipt is still possibly a consumed send.
  assert.equal((await run(f,()=>assert.fail('retry orphan receipt'))).state,'unknown');
  const raw={...f.originals,items:[{...f.originals.items[0],answer:'other text'}]};
  writeFileSync(join(f.dir,'originals.json'),dump(raw));
  await assert.rejects(previewJudge(f.dir,f.itemId),/ORIGINAL_ANSWER_DIGEST/);
});
test('CLI and host core inspect the same private original receipt; stdout hides explanation',async t=>{
  const f=setup(t),seen=[];
  const cli=(...args)=>JSON.parse(execFileSync(process.execPath,['bin/fundlix-eval.mjs','judge',...args],{encoding:'utf8'}));
  assert.deepEqual(cli('preview',f.dir,f.itemId),await previewJudge(f.dir,f.itemId));
  const r=await run(f,provider(output(),seen));
  assert.deepEqual(cli('inspect',f.dir,f.itemId,'--private'),r);
  const summary=cli('inspect',f.dir,f.itemId);
  assert.equal(summary.advisoryOnly,true);assert.equal(summary.judged,1);assert.equal(summary.verdict,'supported');
  assert.equal(summary.judgments,undefined);assert.ok(!JSON.stringify(summary).includes('Fixture judgment only.'));
});

test('unknown and verified receipts reject unbound diagnostic fields without public leakage or replay',async t=>{
  const cli=(f,...tail)=>spawnSync(process.execPath,['bin/fundlix-eval.mjs','judge','inspect',f.dir,f.itemId,...tail],{encoding:'utf8'});
  const unknown=setup(t),valid=await run(unknown,async()=>{throw Error('synthetic transport failure');});
  assert.equal(valid.rawSha256,null);
  assert.equal(valid.reason,'JUDGE_RESPONSE_UNKNOWN');
  assert.deepEqual(await inspectJudge(unknown.dir,unknown.itemId),valid);
  assert.equal(JSON.parse(cli(unknown).stdout).reason,'JUDGE_RESPONSE_UNKNOWN');
  const at=Date.now(),held=await ordinaryJudgeExposure(unknown.dir,unknown.itemId,at,480);
  assert.equal(held.unresolved,true);
  assert.ok(held.amountMicrosUsd>0);
  const file=join(unknown.dir,readdirSync(unknown.dir).find(x=>x.endsWith('.receipt.json')));
  const seen=[];
  for(const edit of [
    r=>{r.reason='synthetic-untrusted-private-diagnostic';},
    r=>{r.extra='synthetic-untrusted-private-diagnostic';},
    r=>{r.reason='JUDGE_RESPONSE_UNCONFIRMED';}, // no raw response, cannot know that
    r=>{delete r.reason;},
  ]){
    const modified=structuredClone(valid);edit(modified);writeFileSync(file,dump(modified));
    const inspected=await inspectJudge(unknown.dir,unknown.itemId);
    assert.equal(inspected.reason,'UNVERIFIED_ORIGINAL_JUDGE_RECEIPT');
    assert.equal(inspected.state,'unknown');assert.equal(inspected.attempted,true);
    for(const tail of [[],['--private']]){
      const result=cli(unknown,...tail);assert.equal(result.status,1);assert.equal(result.stderr,'');
      assert.ok(!result.stdout.includes('synthetic-untrusted-private-diagnostic'));
      assert.equal(JSON.parse(result.stdout).reason,'UNVERIFIED_ORIGINAL_JUDGE_RECEIPT');
    }
    assert.deepEqual(await ordinaryJudgeExposure(unknown.dir,unknown.itemId,at,480),held);
    assert.deepEqual(await run(unknown,()=>{seen.push(1);assert.fail('retry invalid receipt');}),inspected);
  }
  assert.equal(seen.length,0);
  const known=setup(t),observed=await run(known,provider(output(),[]));
  const knownFile=join(known.dir,readdirSync(known.dir).find(x=>x.endsWith('.receipt.json')));
  assert.equal(observed.state,'judged');
  for(const edit of [
    r=>{r.extra='synthetic-untrusted-private-diagnostic';},
    r=>{r.providerRequestId='synthetic untrusted private diagnostic';},
  ]){
    const modified=structuredClone(observed);edit(modified);writeFileSync(knownFile,dump(modified));
    const canonical=await inspectJudge(known.dir,known.itemId);
    assert.equal(canonical.reason,'UNVERIFIED_ORIGINAL_JUDGE_RECEIPT');
    const result=cli(known);assert.equal(result.status,1);
    assert.ok(!result.stdout.includes('synthetic-untrusted-private-diagnostic'));
    assert.ok(!result.stdout.includes('synthetic untrusted private diagnostic'));
    assert.equal((await run(known,()=>assert.fail('retry invalid verified receipt'))).state,'unknown');
  }
});
