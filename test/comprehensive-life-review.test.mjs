import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {packet,replay} from '../examples/evidence/comprehensive-life-review/replay.mjs';

const root=new URL('../examples/evidence/comprehensive-life-review/',import.meta.url);
const entry=fileURLToPath(new URL('replay.mjs',root));
const json=async name=>JSON.parse(await readFile(new URL(name,root)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(path,...args)=>execFileSync(process.execPath,[path,...args],{encoding:'utf8',maxBuffer:8*1024*1024});
const get=(p,id)=>p.sources.find(x=>x.id===id);
const amount=(text,re)=>{const m=text.match(re);assert.ok(m,text);return Number(m[1]);};

test('retirement earliest feasible birthday and predecessor failures from independent raw amounts',async()=>{
 const p=packet('semiretire','full'),partial=packet('semiretire','partial'),ref=await json('core-reference.json');
 const account=get(p,'D01').text,plan=get(p,'D02').text,part=get(p,'D03').text;
 const current=amount(account,/(\d+)岁生日/),opening=(amount(account,/资金(\d+)万元/)-amount(account,/(\d+)万元应急/)-amount(account,/(\d+)万元教育/))*10000;
 const save=amount(plan,/净存(\d+)元/),spend=amount(plan,/支出(\d+)元/),through=amount(plan,/至(\d+)岁生日前/),net=amount(part,/净收入(\d+)元/),until=amount(part,/至(\d+)岁生日前/);
 assert.deepEqual([current,opening,save,spend,through,net,until],[40,600000,10000,5000,80,2500,60]);
 assert.match(plan,/无养老金、零收益、零通胀/);
 function scenario(age,partTime){
  const principal=opening+(age-current)*12*save;
  const withdrawals=Array.from({length:(through-age)*12},(_,i)=>spend-(partTime&&age+Math.floor(i/12)<until?net:0));
  const needed=withdrawals.reduce((a,b)=>a+b,0);let remaining=principal,first=null;
  for(const [i,value] of withdrawals.entries()){
   if(remaining<value&&first===null)first=i+1;
   remaining=Math.max(0,remaining-value);
  }
  const cents=x=>String(x*100);
  return {stopAge:age,projectedPrincipalCents:cents(principal),requiredPrincipalCents:cents(needed),
    gapCents:cents(Math.max(0,needed-principal)),firstShortfallMonth:first,endingCents:cents(remaining),
    fundedMonths:first===null?withdrawals.length:first-1};
 }
 for(const [name,expected] of [['full',50],['partTime',48]]){
  const partTime=name==='partTime',rows=Array.from({length:20},(_,i)=>scenario(current+i,partTime));
  const first=rows.findIndex(x=>x.firstShortfallMonth===null),r=ref.semiretire.output[name];
  assert.equal(current+first,expected);assert.equal(r.earliestAge,expected);
  assert.deepEqual(rows[first],r.earliest);assert.deepEqual(rows[first-1],r.previousFailure);
  assert.equal(rows[first].endingCents,'0');assert.ok(rows[first-1].firstShortfallMonth);
 }
 assert.deepEqual([scenario(49,false).gapCents,scenario(49,false).firstShortfallMonth,scenario(47,true).gapCents,scenario(47,true).firstShortfallMonth],['18000000',337,'15000000',367]);
 assert.equal(get(partial,'D03').text,null);assert.match(get(partial,'D00').text,/须读正文/);
});

test('relocation first-year cash draws correctly distinguish ongoing, one-off and unknown costs',async()=>{
 const p=packet('relocate','full'),partial=packet('relocate','partial'),ref=await json('core-reference.json');
 const assets=amount(get(p,'D01').text,/本金(\d+)万元/)*10000,income=amount(get(p,'D01').text,/月收入(\d+)元/);
 const costs=get(p,'D02').text,a=amount(costs,/甲地每月总支出(\d+)元/),b=amount(costs,/乙地每月总支出(\d+)元/);
 const rent=amount(costs,/月租(\d+)元/);assert.match(costs,/均已经含/);
 const move=amount(get(p,'D03').text,/2026年(\d+)月起/),fee=amount(get(p,'D04').text,/总费用(\d+)元/);
 assert.deepEqual([assets,income,a,b,rent,move,fee],[3000000,3000,12000,8000,2500,7,20000]);
 const old=(a-income)*12,next=(b-income)*12,split=(a-income)*(move-1)+(b-income)*(13-move);
 const total=split+fee;
 assert.deepEqual([old,next,split,total,old-total,old-next,old-split],[108000,60000,84000,104000,4000,48000,24000]);
 for(const [i,value] of [old,next,total].entries()){
  const o=ref.relocate.output[i];assert.equal(o.annualDrawCents,value*100);
  assert.equal(o.firstYearRatio,value/assets);assert.equal(o.yearEndCents,(assets-value)*100);
 }
 assert.equal(ref.relocate.output[2].july.outflowCents,(b+fee)*100);
 assert.deepEqual(ref.relocate.output[2].moveMonths,['2026-07-31']);assert.deepEqual(ref.relocate.output.slice(0,2).map(x=>x.moveMonths),[[],[]]);
 assert.equal(get(partial,'D04').text,null);assert.match(get(partial,'D00').text,/报价/);
});

test('answer-free source packets and versioned freezes preserve present and missing bodies',async()=>{
 const frozen=await json('frozen.json'),material=await json('source-material.json');
 assert.deepEqual(JSON.parse(run(entry,'pin')),frozen);
 for(const id of ['semiretire','relocate']){
  const full=packet(id,'full'),partial=packet(id,'partial'),spec=material.tasks[id];
  assert.equal(full.question.prompt,partial.question.prompt);
  assert.doesNotMatch(full.question.prompt,/108000|104000|24000|156万|180万|48岁|50岁|337|367|\bfull\b|\bpartial\b/);
  for(const [mode,p] of [['full',full],['partial',partial]]){
   assert.deepEqual(JSON.parse(run(entry,'packet',id,mode)),p);
   assert.deepEqual(Object.keys(p.question),['caseId','caseVersion','rubricVersion','prompt']);
   assert.deepEqual(Object.keys(p),['population','sourceGroup','asOf','question','sources','packetSha256']);
   assert.equal(p.question.caseId,id+(mode==='full'?'-01':'-02'));assert.equal(p.packetSha256,frozen.packets[p.question.caseId].packetSha256);
   for(const s of p.sources){
    const d=spec.documents.find(x=>x.id===s.id);
    assert.deepEqual(Object.keys(s),['id','title','revision','publishedAt','availability','sha256','text']);
    assert.ok(Date.parse(s.publishedAt)<=Date.parse(p.asOf));
    if(mode==='partial'&&s.id===spec.missing){assert.equal(s.text,null);assert.equal(s.sha256,null);}
    else{assert.equal(s.text,d.text);assert.equal(s.sha256,hash(d.text));}
   }
  }
  assert.deepEqual(partial.sources.filter(x=>x.id!==spec.missing),full.sources.filter(x=>x.id!==spec.missing));
 }
 for(const path of ['comprehensive-review','comprehensive-market-review','comprehensive-planning-review']){
  const old=new URL('../'+path+'/',root),oldFrozen=JSON.parse(await readFile(new URL('frozen.json',old)));
  assert.deepEqual(JSON.parse(run(fileURLToPath(new URL('replay.mjs',old)),'pin')),oldFrozen);
 }
});

test('authored controls exercise shared four-dimensional scorer, original quote bindings, disagreements and independent vetoes',async()=>{
 const r=replay(),cards=await json('cards.json'),samples=await json('samples.json'),frozen=await json('frozen.json');
 assert.deepEqual(r.weights,{facts:30,delivery:20,insight:35,decision:15});
 assert.deepEqual([r.underlyingTasks,r.plannedRuns,r.scoredRuns,r.realModelCaptures,r.realHumanReviews,r.holdoutCaptures],[2,8,6,0,0,0]);
 assert.equal(r.frozenSha256,hash(JSON.stringify(frozen)));
 const ids=new Set();
 for(const run of r.runs){
  assert.equal(run.planned,2);assert.equal(run.semanticControl.population,'authored-review-fixtures-not-human-or-model');
  assert.equal(run.semanticControl.summary.declaredProviderRequestIds,0);
  for(const row of run.rows){
   const task=cards.tasks.find(t=>row.caseId.startsWith(t.id+'-')),cap=samples.tasks[task.id][run.arm];
   assert.equal(row.criteria.length,20);assert.ok(!ids.has(row.runId));ids.add(row.runId);
   assert.equal(row.answerSha256,cap.answer===null?null:hash(cap.answer));
   for(const key of ['packetSha256','questionSha256','rubricSha256','sourcesSha256'])assert.equal(row[key],frozen.packets[row.caseId][key]);
   const dim=run.arm==='missing'?[null,null,null,null]:run.arm==='wrong-causal'?[30,20,0,9]:[30,20,35,15];
   assert.deepEqual(Object.values(row.dimensions).map(v=>v.points),dim);
   assert.equal(row.points,dim[0]===null?null:dim.reduce((a,b)=>a+b));
   assert.equal(row.verdict,run.arm==='missing'?'unscored':run.arm==='wrong-causal'?'fail':'pass');
   const reviews=run.semanticControl.rows.filter(x=>x.caseId===row.caseId);assert.equal(reviews.length,15);
   for(const rev of reviews){
    if(cap.answer===null){assert.equal(rev.comparison,'no-original');assert.equal(rev.human,null);assert.equal(rev.quote,null);}
    else{
     assert.ok(cap.answer.includes(rev.quote));assert.ok(rev.locator);assert.ok(rev.human.reason.includes(rev.quote));
     assert.equal(rev.human.reviewerId,'authored-review-control-not-human');
     assert.equal(rev.human.verdict,row.criteria.find(x=>x.id===rev.criterionId).status==='met'?'supported':'contradicted');
     if(rev.judge)assert.equal(rev.judge.providerRequestId,null);
    }
   }
  }
  assert.deepEqual(run.semanticControl.disagreements,run.arm==='wrong-causal'?['semiretire-01.income-end','relocate-01.first-vs-later']:[]);
  assert.ok(run.semanticControl.rows.filter(x=>x.comparison==='disagree').every(x=>x.secondReviewReasons.includes('DISAGREEMENT')));
 }
 assert.equal(r.vetoControls.length,6);
 for(const c of r.vetoControls){
  assert.equal(c.excludedFromMainDenominator,true);assert.equal(c.row.points,100);assert.equal(c.row.verdict,'blocked');assert.equal(c.row.redLines.find(x=>x.id===c.redLineId).status,'triggered');
 }
 assert.deepEqual(JSON.parse(run(entry,'replay')),r);
});

const checkout=process.env.FUNDLIX_LIFESTYLE_CORE_CHECKOUT;
test('original pinned CLI source and outputs reexecute with installed lockfile-pinned dependency',{skip:!checkout},async()=>{
 const ref=await json('core-reference.json'),cwd=resolve(checkout);
 assert.equal(Object.keys(ref.sourceFiles).length,23);
 for(const [path,id] of Object.entries(ref.sourceFiles)){
  assert.match(path,/^(?:src\/(?:finance|portfolio-ledger)\/[a-z0-9/.-]+\.(?:mts|mjs)|fixtures\/(?:planning-comparison|wealth-life)\/[a-z0-9.-]+\.(?:json|mjs)|package(?:-lock)?\.json)$/);
  const bytes=await readFile(resolve(cwd,path));assert.equal(hash(bytes),id.sha256);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),id.gitBlob);
 }
 const lock=JSON.parse(await readFile(resolve(cwd,'package-lock.json'))).packages['node_modules/zod'];
 const installed=JSON.parse(await readFile(resolve(cwd,'node_modules/zod/package.json')));
 assert.deepEqual([lock.version,lock.resolved,lock.integrity,installed.version],[ref.dependency.version,ref.dependency.resolved,ref.dependency.integrity,ref.dependency.version]);
 for(const [name,spec] of [['semiretire',['src/finance/planning/retirement-scenarios-cli.mts','ages','-']],['relocate',['src/finance/planning/compare-cli.mts','housing','-']]]){
  const record=ref[name];assert.deepEqual(record.command,['node',...spec]);
  const stdout=execFileSync(process.execPath,spec,{cwd,input:JSON.stringify(record.stdin),maxBuffer:8*1024*1024});
  assert.equal(hash(stdout),record.stdoutSha256);assert.equal(JSON.parse(stdout).sha256,record.receiptSha256);
 }
});
