import {test} from 'node:test';
import assert from 'node:assert/strict';
import {describeRepeats} from '../analysis/repeat-stats.mjs';
import {buildEnvironmentPlan,environmentDigest,sealEnvironmentCapture} from '../src/environment-comparison.mjs';
import {prepareSelection} from '../src/selection-plan.mjs';
import {scorePlan} from '../src/scored-plan.mjs';
import {environmentExample} from '../examples/environment-comparison.mjs';
const cell={versionId:'old',environmentId:'early'};
async function fixture(n=4,veto=false){
  const template=await environmentExample(),config={...template.config,repeats:3};
  const book={schema:'fundlix-eval-cases@1',cases:Array.from({length:n},(_,i)=>({
    id:'fiction-'+(i+1),version:'1',prompt:'Fictional control '+(i+1),rubric:{version:'1',passPoints:1,
      criteria:[{id:'reference',label:'Synthetic reference',points:1,acceptedLines:['reference']}],redLines:veto&&i===0?[{id:'veto',label:'Synthetic veto',forbiddenPhrase:'reference'}]:[]}}))};
  const prepared=prepareSelection(book,{schema:'fundlix-eval-strata@1',strata:[{id:'example',count:n,candidates:book.cases.map(c=>c.id)}]},'repeat-fixture');
  const selection=prepared.finish(await Promise.all(prepared.inputs.map(environmentDigest)));
  const {plan,planSha256,cells,scoreScope}=await buildEnvironmentPlan(book,selection,config),captures=[];
  for(let repeat=1;repeat<=3;repeat++){
    const answers={schema:'fundlix-eval-answers@1',answers:plan.cases.map(c=>{
      const index=Number(c.caseId.split('-').at(-1));
      const binding={caseId:c.caseId,caseVersion:c.caseVersion,rubricVersion:c.rubricVersion};
      return index===5&&repeat===3?{...binding,status:'failed',reason:'fictional failed execution'}:
        {...binding,status:'completed',answer:repeat<=(index===5?2:4-index)?'reference':'different'};
    })};
    const runs=await Promise.all(plan.cases.map(async(c,i)=>({caseId:c.caseId,runId:`fixture-${c.caseId}-${repeat}`,
      promptSha256:c.promptSha256,rubricSha256:c.rubricSha256,answerSha256:answers.answers[i].status==='completed'?
        await environmentDigest(answers.answers[i].answer):null})));
    captures.push(await sealEnvironmentCapture({schema:'fundlix-eval-environment-capture@1',planSha256,...cell,repeat,
      sourceType:config.sourceType,observed:cells.find(c=>c.versionId===cell.versionId&&c.environmentId===cell.environmentId).observed,
      runs,answersJson:JSON.stringify(answers),resultJson:JSON.stringify(scorePlan(scoreScope,answers).receipt)}));
  }
  return {schema:'fundlix-eval-environment-packet@1',book,config,selection,captures};
}
async function modify(packet,index,edit){
  const {captureSha256,...record}=packet.captures[index];edit(record);
  packet.captures[index]=await sealEnvironmentCapture(record);
}

test('same fixed cell counts 3,2,1,0 passes; an unscored fifth never enters the complete cohort',async()=>{
  for(const n of [4,5]){
    const packet=await fixture(n),before=structuredClone(packet),r=await describeRepeats(packet,cell);
    assert.deepEqual(r.rows.map(x=>x.passes),n===4?[3,2,1,0]:[3,2,1,0,null]);
    assert.deepEqual([r.passAt3,r.avgAt3,r.passAll3,r.mixed],[.75,.5,.25,.5]);
    assert.deepEqual([r.planned,r.complete,r.incomplete,r.confirmedPassAll3OnPlan],[n,4,n-4,1/n]);
    assert.equal(r.independentSessionsVerified,false);assert.equal(r.releaseEligible,false);
    assert.equal(r.evidenceIdentity,'synthetic-fixture');assert.deepEqual(packet,before);
    if(n===5){const last=r.rows[4].runs[2];assert.equal(last.passed,null);assert.equal(last.execution,'failed');assert.equal(last.verdict,'unscored');}
    assert.ok(!JSON.stringify(r).includes('fictional failed execution'));
  }
});
test('no captures leaves all planned rows incomplete and complete-cohort ratios null',async()=>{
  const packet=await fixture(4);packet.captures=[];
  const r=await describeRepeats(packet,cell);
  assert.deepEqual([r.passAt3,r.avgAt3,r.passAll3,r.mixed],[null,null,null,null]);
  assert.equal(r.planned,4);assert.equal(r.complete,0);assert.equal(r.confirmedPassAll3OnPlan,0);
  assert.ok(r.rows.every(x=>x.runs.every(a=>a.passed===null&&a.reason==='NO_CAPTURE')));
});
test('reuses existing control and run identity validation, never upgrades mismatched rows to passes',async()=>{
  const changed=await fixture();await modify(changed,0,r=>{r.observed.controls.samplingSha256='0'.repeat(64);});
  const report=await describeRepeats(changed,cell);assert.equal(report.complete,0);
  assert.ok(report.rows.every(x=>x.runs[0].comparison==='unqualified'&&x.runs[0].passed===null));
  const reuse=await fixture();await modify(reuse,1,r=>{r.runs[0].runId=reuse.captures[0].runs[0].runId;});
  await assert.rejects(describeRepeats(reuse,cell),/ENVIRONMENT_RUN_INVALID_OR_REUSED/);
  const forged=await fixture();await modify(forged,0,r=>{r.resultJson=JSON.stringify({schema:'fundlix-eval-result@1'});});
  const invalid=await describeRepeats(forged,cell);assert.equal(invalid.complete,0);
  assert.ok(invalid.rows.every(x=>x.runs[0].reason==='SAVED_RESULT_MISMATCH'));
  await assert.rejects(describeRepeats(await fixture(),{versionId:'invalid',environmentId:'early'}),/REPEAT_CELL_UNKNOWN/);
  await assert.rejects(describeRepeats(await environmentExample(),cell),/REPEAT_FIXED_WORLD_THREE_REQUIRED/);
});


test('a qualified red-line block is an observed nonpass, never a scoring omission or a pass',async()=>{
  const report=await describeRepeats(await fixture(4,true),cell);
  assert.equal(report.complete,4);assert.equal(report.rows[0].passes,0);
  assert.ok(report.rows[0].runs.every(r=>r.verdict==='blocked'&&r.passed===false));
  assert.deepEqual([report.passAt3,report.avgAt3,report.passAll3,report.mixed],[.5,.25,0,.5]);
});
