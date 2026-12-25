import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {environmentExample} from '../examples/environment-comparison.mjs';
import {buildEnvironmentPlan,compareEnvironments,sealEnvironmentCapture} from '../src/environment-comparison.mjs';
import {scorePlan} from '../src/scored-plan.mjs';
const hash=text=>createHash('sha256').update(text).digest('hex');
async function replace(packet,index,edit){
  const {captureSha256,...record}=packet.captures[index];
  edit(record);packet.captures[index]=await sealEnvironmentCapture(record);return packet;
}

test('the article’s 16 authored answers use the existing scorer: 75,70,80,90; interaction 15',async()=>{
  const p=await environmentExample(),original=structuredClone(p);
  const result=await compareEnvironments(p);
  assert.deepEqual(result.means.map(x=>x.meanScore),[75,70,80,90]);
  assert.deepEqual(result.effects,{versionInFirstEnvironment:-5,versionInSecondEnvironment:10,
    environmentForFirstVersion:5,environmentForSecondVersion:20,interaction:15});
  assert.equal(result.completeQuartets,4);assert.equal(result.plan.plannedResultSlots,16);
  assert.equal(result.evidenceIdentity,'synthetic-fixture');assert.equal(result.releaseEligible,false);
  assert.deepEqual(p,original,'do not overwrite original captures');
  const reading=result.quartets[0].readings[0],capture=p.captures[0];
  assert.equal(reading.answersSha256,hash(capture.answersJson));assert.equal(reading.resultSha256,hash(capture.resultJson));
  assert.equal(reading.originalAnswerSha256,hash(JSON.parse(capture.answersJson).answers[0].answer));
  assert.ok(!JSON.stringify(result).includes('Item 1'),'the report does not export private text or rubric lines');
  assert.equal(result.quartets[0].readings[0].originalPoints,70);
});

test('the diagonal improvement is not the interaction: hold A/early and B/late fixed',async()=>{
  const p=await environmentExample(),{scoreScope}=await buildEnvironmentPlan(p.book,p.selection,p.config);
  for(const i of [5,6])await replace(p,i,r=>{
    const original=JSON.parse(r.answersJson);original.answers[0].answer=Array.from({length:8},(_,j)=>'Item '+(j+1)).join('\n');
    r.runs[0].answerSha256=hash(original.answers[0].answer);
    r.answersJson=JSON.stringify(original);r.resultJson=JSON.stringify(scorePlan(scoreScope,original).receipt);
  });
  const report=await compareEnvironments(p);
  assert.deepEqual(report.means.map(c=>c.meanScore),[75,80,80,90]);
  assert.equal(report.means[3].meanScore-report.means[0].meanScore,15);
  assert.equal(report.effects.interaction,5,'compute the difference of within-environment contrasts, never subtract the diagonal');
});

test('a sparse experiment keeps the planned denominator and never fills an empty cell with zero',async()=>{
  const p=await environmentExample();p.captures.splice(5,1);
  const r=await compareEnvironments(p);
  assert.equal(r.plannedQuartets,4);assert.equal(r.completeQuartets,3);assert.equal(r.incompleteQuartets,1);
  assert.equal(r.means[1].meanScore,null);assert.equal(r.effects,null);
  const absent=r.quartets[1].readings[1];assert.equal(absent.score,null);assert.equal(absent.originalPoints,null);
  assert.equal(absent.reason,'NO_CAPTURE');
  p.captures=[];
  const empty=await compareEnvironments(p);
  assert.equal(empty.completeQuartets,0);assert.equal(empty.incompleteQuartets,4);
  assert.ok(empty.means.every(x=>x.meanScore===null&&x.planned===4));
  assert.equal(empty.effects,null);
});

test('missing original or saved score and actual failed/pending/absent answers stay unknown',async()=>{
  for(const [edit,reason] of [[r=>{r.answersJson=null;},'ORIGINAL_BYTES_MISSING'],
    [r=>{r.resultJson=null;},'NO_SAVED_RESULT'],[r=>{r.answersJson=null;r.resultJson=null;},'NO_ORIGINAL_ANSWERS']]){
    const p=await replace(await environmentExample(),0,edit),r=await compareEnvironments(p);
    assert.equal(r.effects,null);assert.equal(r.quartets[0].readings[0].reason,reason);
    assert.equal(r.quartets[0].readings[0].score,null);
  }
  for(const status of ['failed','pending','missing']){
    const p=await environmentExample(),{scoreScope}=await buildEnvironmentPlan(p.book,p.selection,p.config);
    await replace(p,0,r=>{
      const original=JSON.parse(r.answersJson),a=original.answers[0];
      if(status==='missing')original.answers=[];
      else {delete a.answer;a.status=status;if(status==='failed')a.reason='synthetic execution failed';}
      r.answersJson=JSON.stringify(original);r.resultJson=JSON.stringify(scorePlan(scoreScope,original).receipt);
      r.runs[0].answerSha256=null;
    });
    const r=await compareEnvironments(p),row=r.quartets[0].readings[0];
    assert.equal(row.execution,status);assert.equal(row.verdict,'unscored');assert.equal(row.score,null);assert.equal(r.effects,null);
  }
});

test('controls, exact original score, question, rubric, raw answer and evidence source all bind independently',async()=>{
  const cases=[
    [r=>{r.observed.controls.budget.toolCalls=7;},'OBSERVED_CONTROLS_MISMATCH'],
    [r=>{r.observed.controls.model='fixture/other-v1';},'OBSERVED_CONTROLS_MISMATCH'],
    [r=>{r.observed.controls.samplingSha256='0'.repeat(64);},'OBSERVED_CONTROLS_MISMATCH'],
    [r=>{r.observed.environmentIdentity.searchIndexSha256='0'.repeat(64);},'OBSERVED_CONTROLS_MISMATCH'],
    [r=>{r.observed.environmentIdentity.cutoffUtc='2020-01-13T16:15:00.000Z';},'OBSERVED_CONTROLS_MISMATCH'],
    [r=>{r.sourceType='operator-capture';},'SOURCE_TYPE_MISMATCH'],
    [r=>{r.runs[0].promptSha256='0'.repeat(64);},'RUN_OR_WINDOW_MISMATCH'],
    [r=>{r.runs[0].rubricSha256='0'.repeat(64);},'RUN_OR_WINDOW_MISMATCH'],
    [r=>{r.runs[0].answerSha256='0'.repeat(64);},'RUN_OR_WINDOW_MISMATCH'],
    [r=>{const old=JSON.parse(r.resultJson);old.result.results[0].points=100;r.resultJson=JSON.stringify(old);},'SAVED_RESULT_MISMATCH']
  ];
  for(const [edit,reason] of cases){
    const p=await replace(await environmentExample(),0,edit),r=await compareEnvironments(p);
    const row=r.quartets[0].readings[0];
    assert.equal(row.comparison,'unqualified');assert.equal(row.reason,reason);assert.equal(row.score,null);
    assert.equal(r.unqualifiedQuartets,1);assert.equal(r.effects,null);
  }
  const p=await environmentExample();p.captures[0].answersJson+=' ';
  await assert.rejects(compareEnvironments(p),/ENVIRONMENT_CAPTURE_CHANGED/);
  const frozen=await environmentExample();frozen.book.cases[0].prompt+=' changed';
  await assert.rejects(compareEnvironments(frozen),/FROZEN_SELECTION_MISMATCH/);
  const changedRubric=await environmentExample();changedRubric.book.cases[0].rubric.criteria[0].label+=' changed';
  await assert.rejects(compareEnvironments(changedRubric),/FROZEN_SELECTION_MISMATCH/);
  const duplicate=await environmentExample();duplicate.captures[1]=duplicate.captures[0];
  await assert.rejects(compareEnvironments(duplicate),/UNKNOWN_OR_DUPLICATE_ENVIRONMENT_SLOT/);
  const reused=await environmentExample();
  await replace(reused,1,r=>{r.runs[0].runId=reused.captures[0].runs[0].runId;});
  await assert.rejects(compareEnvironments(reused),/ENVIRONMENT_RUN_INVALID_OR_REUSED/);
});

test('three distinct comparison declarations never imply that live market sources were frozen',async()=>{
  const trace=await environmentExample('frozen-trace'),tr=await compareEnvironments(trace);
  assert.equal(tr.effects.interaction,15);assert.match(tr.limitation,/does not compare independent search/);
  await replace(trace,0,r=>{r.observed.environmentIdentity.toolTraceSha256='f'.repeat(64);});
  assert.equal((await compareEnvironments(trace)).effects,null);
  const world=await environmentExample();delete world.config.environments[0].identity.searchIndexSha256;
  await assert.rejects(compareEnvironments(world),/INVALID_ENVIRONMENT_IDENTITIES/);
  const live=await environmentExample('live-paired');const r=await compareEnvironments(live);
  assert.equal(r.effects.interaction,15);assert.match(r.limitation,/not frozen/);
  await replace(live,0,c=>{c.runs[0].submittedAt=c.observed.environmentIdentity.windowEndUtc;});
  const late=await compareEnvironments(live);assert.equal(late.effects,null);
  assert.equal(late.quartets[0].readings[0].reason,'RUN_OR_WINDOW_MISMATCH');
  const overlap=await environmentExample('live-paired');
  overlap.config.environments[1].identity.windowStartUtc=overlap.config.environments[0].identity.windowStartUtc;
  await assert.rejects(compareEnvironments(overlap),/OVERLAPPING_ENVIRONMENT_WINDOWS/);
});

test('operator evidence is declared, not authenticated, and explicit non-default controls cannot disappear',async()=>{
  const p=await environmentExample();p.config.sourceType='operator-capture';
  const {planSha256}=await buildEnvironmentPlan(p.book,p.selection,p.config);
  for(let i=0;i<p.captures.length;i++)await replace(p,i,r=>{r.sourceType='operator-capture';r.planSha256=planSha256;});
  const report=await compareEnvironments(p);assert.equal(report.effects.interaction,15);
  assert.equal(report.evidenceIdentity,'declared-observations-not-authenticated');
  p.config.controls.budget=Object.fromEntries(Object.keys(p.config.controls.budget).map(k=>[k,null]));
  await assert.rejects(compareEnvironments(p),/INVALID_ENVIRONMENT_CONTROLS/);
});

test('LLM-dependent rows are not accepted as final scored evidence; a rule veto does not erase original points',async()=>{
  const rebook=async change=>{
    const p=await environmentExample();
    change(p.book.cases[0].rubric);
    const {prepareSelection,planFromSelection}=await import('../src/selection-plan.mjs');
    const prepared=prepareSelection(p.book,planFromSelection(p.selection),p.selection.seed);
    p.selection=prepared.finish(prepared.inputs.map(hash));
    const {plan,cells,planSha256,scoreScope}=await buildEnvironmentPlan(p.book,p.selection,p.config);
    for(let i=0;i<p.captures.length;i++)await replace(p,i,record=>{
      record.planSha256=planSha256;
      record.observed=cells.find(c=>c.versionId===record.versionId&&c.environmentId===record.environmentId).observed;
      record.runs[0].rubricSha256=plan.cases[0].rubricSha256;
      record.resultJson=JSON.stringify(scorePlan(scoreScope,JSON.parse(record.answersJson)).receipt);
    });
    return compareEnvironments(p);
  };
  const llm=await rebook(r=>{r.review={mode:'both',criterion:'Compare synthetic lines semantically.'};});
  assert.equal(llm.effects,null);assert.equal(llm.completeQuartets,0);
  assert.equal(llm.quartets[0].readings[0].reason,'SEMANTIC_SCORING_NOT_SUPPORTED');
  assert.equal(llm.quartets[0].readings[0].originalPoints,70);
  const blocked=await rebook(r=>{r.redLines=[{id:'veto',label:'Synthetic veto',forbiddenPhrase:'Item 1'}];});
  assert.equal(blocked.effects.interaction,15);
  assert.ok(blocked.means.every(c=>c.originalBlocked===4));
  assert.equal(blocked.quartets[0].readings[0].verdict,'blocked');
  assert.equal(blocked.quartets[0].readings[0].originalPoints,70);
  assert.equal(blocked.releaseEligible,false);
});
