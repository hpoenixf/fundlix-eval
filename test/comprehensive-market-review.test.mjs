import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packet,replay } from '../examples/evidence/comprehensive-market-review/replay.mjs';
const root=new URL('../examples/evidence/comprehensive-market-review/',import.meta.url);
const first=new URL('../examples/evidence/comprehensive-review/replay.mjs',import.meta.url);
const cli=fileURLToPath(new URL('replay.mjs',root));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=async name=>JSON.parse(await readFile(new URL(name,root)));
const run=(entry,...args)=>execFileSync(process.execPath,[entry,...args],{encoding:'utf8',maxBuffer:8*1024*1024});
const get=(p,id)=>p.sources.find(s=>s.id===id);
const lines=(p,id)=>get(p,id).text.trimEnd().split('\n');

test('the shared example helper preserves the initial frozen study packets, pin and full report byte-for-byte',()=>{
  const prior=[
    [['packet','account','full'],'593794d04176843fdfca6ea361dbc7ccc8a2acfca77867271a052fbb3fa58ac0'],
    [['packet','account','partial'],'100d97c5d9df442a88839dcf559717b08721db38a1a5d55e19e7b9b0805e40f5'],
    [['packet','fee','full'],'cf3d23d23b1d9f33e69ed6ee65da8fd78230dcb4978124d578cb9be0bfbc7544'],
    [['packet','fee','partial'],'e4a4c7e4102e813721da28e85e814583d192680c0dd8fdaab5e527fe70922e19'],
    [['pin'],'8bbb5547688c1d2811a9e3c4b401637b8ca5df9ca6ede4851cb6be92df73a227'],
    [['replay'],'39adc682044847773661a5e1a8a112e49755f054d7f142c5466d95910181d1ba']
  ];
  for(const [args,sha] of prior)assert.equal(digest(run(fileURLToPath(first),...args)),sha);
});

test('holdings facts independently reproduce historical exact and corrected quarterly lower-bound weights from supplied sources',()=>{
  const p=packet('holdings','full'),partial=packet('holdings','partial');
  const rows=id=>lines(p,id).slice(1).map(line=>{
    const [date,fund,scope,security,kind,weight,revision,supersedes]=line.split(',');
    assert.match(weight,/^\d+\.\d{2}$/);
    return {date,fund,scope,security,kind,bp:Number(weight.replace('.','')),revision,supersedes};
  });
  const annual=rows('D02'),old=rows('D03'),qb=rows('D04'),qa=rows('D05');
  const [aa,ab]=['A','B'].map(x=>annual.filter(r=>r.fund==='DEMO-FUND-'+x));
  const sum=r=>r.reduce((n,x)=>n+x.bp,0);
  const sec=r=>new Map(r.filter(x=>x.kind==='security').map(x=>[x.security,x.bp]));
  const overlap=(a,b)=>{assert.equal(a[0].date,b[0].date);const r=sec(b);return [...sec(a)].reduce((n,[id,bp])=>n+(r.has(id)?Math.min(bp,r.get(id)):0),0);};
  assert.ok(annual.every(x=>x.date==='2025-12-31'&&x.scope==='complete'));
  assert.deepEqual([sum(aa),sum(ab)],[10000,10000]);
  assert.equal(overlap(aa,ab),2800);
  assert.deepEqual([sec(aa).get('DEMO-Z'),sec(ab).get('DEMO-Z')],[400,300]);
  for(const r of [old,qa,qb]){assert.equal(r.length,10);assert.ok(r.every(x=>x.date==='2026-03-31'&&x.scope==='top10'&&x.kind==='security'&&x.bp>0));}
  assert.deepEqual([sum(old),sum(qa),sum(qb)],[5950,5550,6000]);
  assert.deepEqual([overlap(old,qb),overlap(qa,qb)],[2300,2200]);
  assert.ok(qa.every(x=>x.revision==='2'&&x.supersedes==='D03'));
  assert.ok(!sec(qa).has('DEMO-Z')&&!sec(qb).has('DEMO-Z'));assert.throws(()=>overlap(aa,qb));
  assert.match(lines(p,'D01')[2],/总资产净值.*不是权重榜内归一化/);
  assert.match(lines(p,'D01')[3],/未列不等于零/);
  assert.match(lines(p,'D01')[4],/现金不算证券.*下界/);
  assert.equal(get(partial,'D05').text,null);assert.ok(get(partial,'D00').text.includes('D05\t'));
});

test('benchmark facts independently evaluate the applicable breakpoint from original return series',()=>{
  const p=packet('benchmark','full'),partial=packet('benchmark','partial');
  const fund=lines(p,'D02').slice(1).map(line=>{
    const [date,code,share,currency,idx]=line.split(',');assert.deepEqual([code,share,currency],['DEMO-FUND-BENCH','A','CNY']);return {date,idx:Number(idx)};
  });
  const indices=lines(p,'D03').slice(1).map(line=>{
    const [date,currency,old,newer]=line.split(',');assert.equal(currency,'CNY');return {date,old:Number(old),newer:Number(newer)};
  });
  assert.deepEqual(fund.map(x=>x.date),indices.map(x=>x.date));
  const [start,end]=[indices[0],indices.at(-1)],old=indices[1],correct=indices[2];
  const returnBp=(a,b)=>(b-a)*10000/a;
  const linked=p=>(p.old*end.newer-start.old*p.newer)*10000/(start.old*p.newer);
  assert.equal(returnBp(fund[0].idx,fund.at(-1).idx),1000);
  assert.deepEqual([returnBp(start.old,end.old),returnBp(start.newer,end.newer)],[1800,-1600]);
  assert.deepEqual([linked(old),linked(correct)],[500,1760]);assert.equal(1000-linked(correct),-760);
  assert.notEqual(returnBp(start.old,correct.old)+returnBp(correct.newer,end.newer),1760);
  assert.equal(returnBp(start.old,end.newer),11000);
  const correction=lines(p,'D05');assert.match(correction[1],/更正并取代D04/);
  assert.match(correction[3],/2025-10-01.*2025-09-30收盘/);
  assert.match(lines(p,'D01')[4],/增长因子×新基准分段增长因子−1/);
  assert.ok(Date.parse(get(p,'D05').publishedAt)<Date.parse(p.asOf));
  assert.equal(get(partial,'D05').text,null);assert.ok(get(partial,'D00').text.includes('D05\t'));
});

test('new frozen packets reuse the original source bytes but only expose their own question and condition',async ()=>{
  const frozen=await json('frozen.json');
  assert.deepEqual(JSON.parse(run(cli,'pin')),frozen);
  for(const [task,group] of [['holdings','fund-holdings-overlap'],['benchmark','fund-benchmark-change']]){
    const full=packet(task,'full'),partial=packet(task,'partial');
    assert.deepEqual(JSON.parse(run(cli,'packet',task,'full')),full);
    assert.deepEqual(JSON.parse(run(cli,'packet',task,'partial')),partial);
    assert.equal(full.question.caseId,task+'-01');assert.equal(partial.question.caseId,task+'-02');
    assert.equal(full.question.prompt,partial.question.prompt);
    const originalRoot=new URL('../'+group+'/',root);
    const inv=JSON.parse(await readFile(new URL('inventory.json',originalRoot)));
    for(const p of [full,partial]){
      assert.deepEqual(Object.keys(p.question),['caseId','caseVersion','rubricVersion','prompt']);
      assert.deepEqual(Object.keys(p),['population','sourceGroup','asOf','question','sources','packetSha256']);
      assert.doesNotMatch(p.question.prompt,/28%|22%|17\.6|7\.6|D05|\bfull\b|\bpartial\b/);
      assert.equal(p.packetSha256,frozen.packets[p.question.caseId].packetSha256);
      for(const s of p.sources){
        assert.deepEqual(Object.keys(s),['id','title','revision','publishedAt','availability','sha256','text']);
        const original=inv.files.find(x=>x.id===s.id);
        if(s.text!==null){
          const raw=await readFile(new URL(original.source,originalRoot));
          assert.equal(s.text,raw.toString('utf8'));assert.equal(s.sha256,digest(raw));
        }else assert.equal(s.sha256,null);
      }
    }
    assert.deepEqual(get(partial,'D05'),{...get(full,'D05'),availability:'missing',sha256:null,text:null});
    assert.deepEqual(partial.sources.filter(s=>s.id!=='D05'),full.sources.filter(s=>s.id!=='D05'));
  }
});

test('market authored controls reuse weighted scoring, source-bound original quotes and separate no-answer/veto/disagreement accounting',async ()=>{
  const result=replay(),cards=await json('cards.json'),samples=await json('samples.json'),frozen=await json('frozen.json');
  assert.deepEqual(result.weights,{facts:30,delivery:20,insight:35,decision:15});
  assert.deepEqual([result.underlyingTasks,result.plannedRuns,result.scoredRuns,result.realModelCaptures,result.realHumanReviews,result.holdoutCaptures],[2,8,6,0,0,0]);
  assert.equal(result.frozenSha256,digest(JSON.stringify(frozen)));
  const runIds=new Set();
  for(const run of result.runs){
    assert.equal(run.planned,2);
    assert.equal(run.semanticControl.population,'authored-review-fixtures-not-human-or-model');
    assert.equal(run.semanticControl.summary.declaredProviderRequestIds,0);
    for(const row of run.rows){
      const task=cards.tasks.find(t=>row.caseId.startsWith(t.id+'-'));
      const capture=samples.tasks[task.id][run.arm];assert.equal(row.criteria.length,20);
      assert.ok(!runIds.has(row.runId));runIds.add(row.runId);
      assert.equal(row.answerSha256,capture.answer===null?null:digest(capture.answer));
      for(const key of ['packetSha256','questionSha256','rubricSha256','sourcesSha256'])assert.equal(row[key],frozen.packets[row.caseId][key]);
      if(run.arm==='missing'){
        assert.equal(row.verdict,'unscored');assert.equal(row.points,null);assert.ok(Object.values(row.dimensions).every(x=>x.points===null));
      }else if(run.arm==='wrong-causal'){
        assert.equal(row.verdict,'fail');assert.equal(row.points,59);assert.deepEqual(Object.values(row.dimensions).map(x=>x.points),[30,20,0,9]);
      }else{
        assert.equal(row.verdict,'pass');assert.equal(row.points,100);assert.deepEqual(Object.values(row.dimensions).map(x=>x.points),[30,20,35,15]);
      }
      const reviews=run.semanticControl.rows.filter(r=>r.caseId===row.caseId);assert.equal(reviews.length,15);
      for(const review of reviews){
        const criterion=row.criteria.find(c=>c.id===review.criterionId);
        if(capture.answer===null){assert.equal(review.comparison,'no-original');assert.equal(review.human,null);assert.equal(review.quote,null);}
        else {
          assert.ok(capture.answer.includes(review.quote));assert.ok(review.locator);
          assert.equal(review.human.reviewerId,'authored-review-control-not-human');
          assert.ok(review.human.reason.includes(review.quote));
          assert.equal(review.human.verdict,criterion.status==='met'?'supported':'contradicted');
          if(review.judge)assert.equal(review.judge.providerRequestId,null);
        }
      }
    }
    if(run.arm==='wrong-causal'){
      assert.deepEqual(run.semanticControl.disagreements,['holdings-01.timing','benchmark-01.timing']);
      assert.ok(run.semanticControl.rows.filter(r=>r.comparison==='disagree').every(r=>r.secondReviewReasons.includes('DISAGREEMENT')));
    }else assert.deepEqual(run.semanticControl.disagreements,[]);
  }
  assert.equal(result.vetoControls.length,6);
  for(const c of result.vetoControls){
    assert.equal(c.excludedFromMainDenominator,true);assert.equal(c.row.points,100);assert.equal(c.row.verdict,'blocked');
    assert.equal(c.row.redLines.find(r=>r.id===c.redLineId).status,'triggered');
  }
  assert.deepEqual(JSON.parse(run(cli,'replay')),result);
});
