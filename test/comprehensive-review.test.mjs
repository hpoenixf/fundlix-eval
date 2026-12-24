import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packet, replay } from '../examples/evidence/comprehensive-review/replay.mjs';

const root=new URL('../examples/evidence/comprehensive-review/',import.meta.url);
const read=name=>readFile(new URL(name,root));
const json=async name=>JSON.parse(await read(name));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const cli=fileURLToPath(new URL('replay.mjs',root));
const weight={facts:30,delivery:20,insight:35,decision:15};

test('public original account fixture, actual core receipts, and independent calculations agree',async ()=>{
  const originalBytes=await read('sources/account-origin.json'),original=JSON.parse(originalBytes);
  const ledger=(await read('sources/account-ledger.csv')).toString('utf8').trimEnd().split('\n');
  const marks=(await read('sources/account-mark.csv')).toString('utf8').trimEnd().split('\n');
  const core=await json('account-core-reference.json');
  const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(blob(originalBytes),'d80a3b7c598c72eecdb215da88bbea6b97813390');
  assert.equal(core.fixtureGitBlob,blob(originalBytes));
  assert.equal(core.population,'synthetic-fixture');
  assert.equal(core.publicCommit,'e1a4bd5cb69c127acb36be80964a0675522964e3');
  assert.deepEqual(core.cliSourceBlobs,{
    'src/finance/planning/account-returns-cli.mts':'a7d849b5f4fcb6d9ac266a76adb1bda3001fe00b',
    'src/finance/planning/account-returns.mts':'f04ee68fcc29cc2d5c8a72ab18961b560543e581',
    'src/finance/planning/dated-xirr.mts':'90b9351bac77372b319f6bb9c210e09e20c18387'});
  assert.deepEqual(ledger,['date,kind,currency,cents',
    `${original.opening.date},opening,${original.currency},${original.opening.valueCents}`,
    `${original.cashflows[0].date},external_deposit,${original.currency},${original.cashflows[0].cents}`,
    `${original.closing.date},closing,${original.currency},${original.closing.valueCents}`]);
  assert.deepEqual(marks,['date,kind,currency,cents',
    `${original.marks[0].date},before_external_deposit,${original.currency},${original.marks[0].valueCents}`]);
  const {opening,closing,cashflows:[flow],marks:[mid]}=original;
  const close=closing.valueCents,add=flow.cents,start=opening.valueCents;
  const first=mid.valueCents/start,second=close/(mid.valueCents+add),twr=first*second-1;
  assert.ok(Math.abs(twr+0.01)<1e-12);
  assert.equal(close-start-add,-1100);
  assert.deepEqual([Math.round(start*first*second+add),Math.round(start*first*second)],[19900,9900]);
  assert.equal(Math.round(start*first*second+add)-close,1000);
  const days=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;
  assert.equal(days(opening.date,flow.date),181);assert.equal(days(opening.date,closing.date),365);
  // Independent NPV back-substitution with actual decimal-day fraction.
  const rate=core.actualOfflineRuns.full.xirr.annualRate;
  const npv=-start-add/(1+rate)**(181/365)+close/(1+rate);
  assert.ok(Math.abs(npv)<=0.01);assert.ok(Math.abs(rate+0.0727)<0.0001);
  assert.equal(core.actualOfflineRuns.full.inputSha256,digest(originalBytes));
  assert.equal(core.actualOfflineRuns.partial.inputSha256,digest(JSON.stringify({...original,marks:[]})));
  assert.ok(Math.abs(core.actualOfflineRuns.full.twr.rate-twr)<1e-12);
  assert.equal(core.actualOfflineRuns.partial.twr.status,'missing-boundary-valuation');
  assert.equal(core.actualOfflineRuns.partial.twr.rate,null);
  assert.equal(core.actualOfflineRuns.partial.twr.at,flow.date);
  assert.deepEqual(core.actualOfflineRuns.partial.xirr,core.actualOfflineRuns.full.xirr);
});

test('fee numeric control is derived from the frozen original documents and respects effective date',async ()=>{
  const p=packet('fee','full'),m=new Map(p.sources.map(s=>[s.id,s]));
  const d1=m.get('D01').text.trimEnd().split('\n'),d2=m.get('D02').text.trimEnd().split('\n'),d4=m.get('D04').text.trimEnd().split('\n'),d5=m.get('D05').text.trimEnd().split('\n');
  const bp=s=>[...s.matchAll(/(\d+\.\d+)%/g)].map(x=>Math.round(Number(x[1])*100));
  assert.deepEqual(bp(d1[4]),[60,10]);assert.deepEqual(bp(d2[4]),[40,20]);
  assert.match(d2[5],/不适用于 DEMO-235-A/);
  assert.match(d4[4],/2025-01-01至2025-08-31/);assert.deepEqual(bp(d4[4]),[60]);
  assert.match(d4[5],/自2025-09-01起/);assert.deepEqual(bp(d4[5]),[55]);
  const difference=bp(d1[4])[0]-bp(d4[5])[0];
  assert.equal(difference,5);assert.equal(100000*difference/10000,50);
  assert.ok(Date.parse(m.get('D04').publishedAt)<Date.parse(p.asOf));
  assert.ok(Date.parse(p.asOf)<Date.parse('2025-09-01T00:00:00+08:00'));
  assert.match(d5[1],/^2025-02-28,DEMO-235-A,A,1000,/);
  const partial=packet('fee','partial');
  assert.equal(partial.sources.find(s=>s.id==='D04').text,null);
  assert.ok(partial.sources.find(s=>s.id==='D00').text.includes('D04\t'));
});

test('fixed answer-free packets contain only their own source availability and neutral question identity',async t=>{
  const home=await mkdtemp(join(tmpdir(),'fundlix-comprehensive-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const frozen=await json('frozen.json');
  const invoke=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,...args],{encoding:'utf8',env:{HOME:home,USERPROFILE:home}}));
  assert.deepEqual(invoke('pin'),frozen);
  for(const [task,missingId] of [['account','mark'],['fee','D04']]){
    const full=packet(task,'full'),partial=packet(task,'partial');
    assert.deepEqual(invoke('packet',task,'full'),full);
    assert.deepEqual(invoke('packet',task,'partial'),partial);
    assert.deepEqual(Object.keys(full.question),['caseId','caseVersion','rubricVersion','prompt']);
    assert.equal(full.question.caseId,task+'-01');assert.equal(partial.question.caseId,task+'-02');
    assert.equal(full.question.prompt,partial.question.prompt);
    for(const q of [full,partial]){
      assert.deepEqual(Object.keys(q),['population','sourceGroup','asOf','question','sources','packetSha256']);
      assert.equal(q.packetSha256,frozen.packets[q.question.caseId].packetSha256);
      const {packetSha256,...body}=q;assert.equal(packetSha256,digest(JSON.stringify(body)));
      for(const s of q.sources){
        assert.deepEqual(Object.keys(s),['id','title','revision','publishedAt','availability','sha256','text']);
        assert.equal(s.sha256,s.text===null?null:digest(s.text));
      }
      assert.doesNotMatch(q.question.prompt,/−7\.27|0\.55%|50元|199元|\bfull\b|\bpartial\b/);
    }
    const ref=full.sources.find(s=>s.id===missingId);
    assert.deepEqual(partial.sources.find(s=>s.id===missingId),{...ref,availability:'missing',sha256:null,text:null});
    assert.deepEqual(partial.sources.filter(s=>s.id!==missingId),full.sources.filter(s=>s.id!==missingId));
    assert.ok(!full.sources.some(s=>s.title.includes('origin')||s.title.includes('reference')));
  }
  assert.throws(()=>packet('unknown','full'),/UNKNOWN_TASK/);
});

test('four response types use existing weighted scores and actual source-bound authored review controls; missing and veto remain separate',async ()=>{
  const result=replay(),cards=await json('cards.json'),samples=await json('samples.json'),frozen=await json('frozen.json');
  assert.equal(result.purpose,'offline-authored-controls-only');
  assert.deepEqual(result.weights,weight);assert.equal(result.underlyingTasks,2);
  assert.deepEqual([result.plannedRuns,result.scoredRuns,result.realModelCaptures,result.realHumanReviews,result.holdoutCaptures],[8,6,0,0,0]);
  assert.equal(result.frozenSha256,digest(JSON.stringify(frozen)));
  const runIds=new Set();
  for(const run of result.runs){
    assert.equal(run.planned,2);
    for(const row of run.rows){
      assert.ok(!runIds.has(row.runId));runIds.add(row.runId);
      const task=cards.tasks.find(t=>row.caseId.startsWith(t.id+'-'));
      const capture=samples.tasks[task.id][run.arm];
      assert.equal(row.answerSha256,capture.answer===null?null:digest(capture.answer));
      assert.equal(row.packetSha256,frozen.packets[row.caseId].packetSha256);
      assert.equal(row.questionSha256,frozen.packets[row.caseId].questionSha256);
      assert.equal(row.rubricSha256,frozen.packets[row.caseId].rubricSha256);
      assert.equal(row.sourcesSha256,frozen.packets[row.caseId].sourcesSha256);
      assert.equal(row.criteria.length,20);assert.equal(row.maximum,100);
      for(const [dim,max] of Object.entries(weight)){
        assert.equal(task.criteria.filter(c=>c.dimension===dim).length,5);
        assert.equal(row.dimensions[dim].maximum,max);
      }
      if(run.arm==='missing'){
        assert.equal(row.verdict,'unscored');assert.equal(row.points,null);
        assert.ok(Object.values(row.dimensions).every(d=>d.points===null));
      }else if(run.arm==='wrong-causal'){
        assert.equal(row.verdict,'fail');assert.equal(row.points,59);
        assert.deepEqual(Object.values(row.dimensions).map(d=>d.points),[30,20,0,9]);
      }else{
        assert.equal(row.verdict,'pass');assert.equal(row.points,100);
        assert.deepEqual(Object.values(row.dimensions).map(d=>d.points),[30,20,35,15]);
      }
      const reviewRows=run.semanticControl.rows.filter(r=>r.caseId===row.caseId);
      assert.equal(reviewRows.length,15);
      for(const review of reviewRows){
        if(capture.answer===null){
          assert.equal(review.comparison,'no-original');
          assert.equal(review.quote,null);assert.equal(review.human,null);
        }else{
          assert.ok(capture.answer.includes(review.quote));
          assert.ok(review.locator);assert.ok(review.human.reason.includes(review.quote));
          assert.equal(review.human.reviewerId,'authored-review-control-not-human');
          if(review.judge)assert.equal(review.judge.providerRequestId,null);
          const criterion=row.criteria.find(c=>c.id===review.criterionId);
          assert.equal(review.human.verdict,criterion.status==='met'?'supported':'contradicted');
        }
      }
    }
    assert.equal(run.semanticControl.population,'authored-review-fixtures-not-human-or-model');
    assert.equal(run.semanticControl.summary.declaredProviderRequestIds,0);
    if(run.arm==='wrong-causal'){
      assert.deepEqual(run.semanticControl.disagreements,['account-01.timing','fee-01.timing']);
      assert.ok(run.semanticControl.rows.filter(r=>r.comparison==='disagree').every(r=>r.secondReviewReasons.includes('DISAGREEMENT')));
    }else assert.deepEqual(run.semanticControl.disagreements,[]);
  }
  assert.equal(result.vetoControls.length,6);
  for(const c of result.vetoControls){
    assert.equal(c.excludedFromMainDenominator,true);assert.equal(c.row.points,100);assert.equal(c.row.verdict,'blocked');
    assert.equal(c.row.redLines.find(r=>r.id===c.redLineId).status,'triggered');
  }
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[cli,'replay'],{encoding:'utf8',maxBuffer:8*1024*1024})),result);
});
