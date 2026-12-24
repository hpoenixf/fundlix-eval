import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {packet,replay} from '../examples/evidence/comprehensive-research-review/replay.mjs';

const root=new URL('../examples/evidence/comprehensive-research-review/',import.meta.url);
const entry=fileURLToPath(new URL('replay.mjs',root));
const json=async name=>JSON.parse(await readFile(new URL(name,root)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(path,...args)=>execFileSync(process.execPath,[path,...args],{encoding:'utf8',maxBuffer:8*1024*1024});
const get=(p,id)=>p.sources.find(x=>x.id===id);
const amount=(text,re)=>{const m=text.match(re);assert.ok(m,text);return Number(m[1]);};
const bp=(text,re)=>{const m=text.match(re);assert.ok(m,text);return Math.round(Number(m[1])*100);};

test('tracking comparison preserves the exact upstream sample bytes and never converts period return spread into measured tracking error',async()=>{
 const p=packet('tracking','full'),partial=packet('tracking','partial'),ref=await json('core-reference.json');
 const raw=get(p,'D01').text,gui=get(p,'D02').text,addendum=get(p,'D03').text;
 for(const [path,text] of [['fixtures/research-template-values.json',raw],['src/gui/etf-tracking.md',gui]]){
  const bytes=Buffer.from(text),original=ref.trackingSourceFiles[path];
  assert.equal(hash(bytes),original.sha256);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),original.gitBlob);
 }
 const doc=JSON.parse(raw);assert.deepEqual([doc.start_date,doc.end_date,doc.benchmark],['2025-01-01','2025-12-31','合成宽基指数 X']);
 const materials=doc.materials;
 assert.match(materials,/同一币种、同一区间总回报/);assert.match(materials,/跟踪误差未提供/);
 const feeA=bp(materials,/Alpha ETF 年管理费率 (\d+\.\d+)%/),feeB=bp(materials,/Beta ETF (\d+\.\d+)%/);
 const returns=materials.match(/总回报分别为 (\d+\.\d+)%、(\d+\.\d+)%.*基准为 (\d+\.\d+)%/);assert.ok(returns);
 const [a,b,idx]=returns.slice(1).map(v=>Math.round(Number(v)*100));
 assert.deepEqual([feeA,feeB,feeB-feeA,a,b,idx,a-idx,b-idx],[20,35,15,820,790,850,-30,-60]);
 const teA=bp(gui,/Alpha ETF 样例的年度跟踪误差为 (\d+\.\d+)%/),teB=bp(gui,/Beta ETF 样例的年度跟踪误差为 (\d+\.\d+)%/);
 assert.deepEqual([teA,teB,teB-teA],[15,22,7]);assert.notDeepEqual([Math.abs(a-idx),Math.abs(b-idx)],[teA,teB]);
 assert.doesNotMatch(gui,/2025-01|宽基指数|252个交易日/);
 assert.match(addendum,/仅本独立合成题/);assert.match(addendum,/2025-01-01至2025-12-31/);assert.match(addendum,/样本标准差.*252/);
 assert.match(addendum,/未提供逐日.*不能独立重算/s);
 assert.equal(get(partial,'D03').text,null);assert.match(get(partial,'D00').text,/须读正文/);
});

test('career source arithmetic independently reproduces original CLI liquidity, relative recovery, downside scenarios and separate hard constraints',async()=>{
 const p=packet('career','full'),partial=packet('career','partial'),ref=await json('core-reference.json');
 const cash=get(p,'D01').text,training=get(p,'D02').text,offer=get(p,'D03').text;
 const opening=amount(cash,/结余现金(\d+)元/),floor=amount(cash,/底线(\d+)元/),stay=amount(cash,/月末净余(\d+)元/);
 const gap=amount(training,/净流出(\d+)元/),tuition=amount(training,/缴付(\d+)元/),available=amount(training,/可抽(\d+)小时/),study=amount(training,/学习占(\d+)小时/),commute=amount(training,/通勤占(\d+)小时/),minFamily=amount(training,/最低需要(\d+)小时/),family=amount(training,/只剩(\d+)小时/);
 const main=amount(offer,/净余(\d+)元/),lower=amount(offer,/降为(\d+)元/);assert.match(offer,/尚无已签入职合同/);
 assert.deepEqual([opening,floor,stay,gap,tuition,available,study,commute,minFamily,family,main,lower],[50000,30000,8000,6000,12000,6,4,3,12,10,12000,10000]);
 for(const [name,delay,net] of [['change',2,main],['lower',2,lower],['delay',3,main]]){
  let balance=opening,previous=0,recovery=null,hadLoss=false;
  const months=Array.from({length:12},(_,j)=>{
   const i=j+1;balance+=(i<=delay?-gap:net)-(i===1?tuition:0);const cumulative=balance-opening-stay*i,delta=cumulative-previous;previous=cumulative;
   if(cumulative<0)hadLoss=true;if(hadLoss&&cumulative>=0&&recovery===null)recovery=i;
   return {balance,cumulative,delta,shortfall:Math.max(0,floor-balance)};
  });
  const o=ref.career.output.find(v=>v.name===name);
  assert.equal(o.first.balanceCents,months[0].balance*100);assert.equal(o.second.balanceCents,months[1].balance*100);assert.equal(o.second.shortfallCents,months[1].shortfall*100);
  assert.equal(o.delta2.cumulativeCents,months[1].cumulative*100);assert.equal(o.month12.cumulativeCents,months[11].cumulative*100);assert.equal(o.recovery,recovery);
  assert.deepEqual(o.constraints,{relocationConflict:true,weeklyExcessHours:study+commute-available,familyShortHours:minFamily-family});
 }
 assert.deepEqual(ref.career.output.map(x=>[x.second.balanceCents,x.second.shortfallCents,x.delta2.cumulativeCents,x.month12.cumulativeCents,x.recovery]),[[2600000,400000,-4000000,0,12],[2600000,400000,-4000000,-2000000,null],[2600000,400000,-4000000,-1800000,null]]);
 assert.equal(get(partial,'D03').text,null);assert.match(get(partial,'D00').text,/非已签劳动合同/);
});

test('answer-free packets and independent freezes preserve four prior studies and source identities',async()=>{
 const frozen=await json('frozen.json'),material=await json('source-material.json');
 assert.deepEqual(JSON.parse(run(entry,'pin')),frozen);
 for(const id of ['tracking','career']){
  const full=packet(id,'full'),partial=packet(id,'partial'),spec=material.tasks[id];
  assert.equal(full.question.prompt,partial.question.prompt);
  assert.doesNotMatch(full.question.prompt,/−30|−60|0\.15|0\.22|26000|40000|12000|第12月|\bfull\b|\bpartial\b/);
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
    else {assert.equal(s.text,d.text);assert.equal(s.sha256,hash(d.text));}
   }
  }
  assert.deepEqual(partial.sources.filter(x=>x.id!==spec.missing),full.sources.filter(x=>x.id!==spec.missing));
 }
 for(const path of ['comprehensive-review','comprehensive-market-review','comprehensive-planning-review','comprehensive-life-review']){
  const old=new URL('../'+path+'/',root),oldFrozen=JSON.parse(await readFile(new URL('frozen.json',old)));
  assert.deepEqual(JSON.parse(run(fileURLToPath(new URL('replay.mjs',old)),'pin')),oldFrozen);
 }
});

test('final authored controls retain shared weighted scorer, source-bound quote disagreement, missing and distinct veto denominator',async()=>{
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
  assert.deepEqual(run.semanticControl.disagreements,run.arm==='wrong-causal'?['tracking-01.metric-distinction','career-01.recovery-boundary']:[]);
  assert.ok(run.semanticControl.rows.filter(x=>x.comparison==='disagree').every(x=>x.secondReviewReasons.includes('DISAGREEMENT')));
 }
 assert.equal(r.vetoControls.length,6);
 for(const c of r.vetoControls){
  assert.equal(c.excludedFromMainDenominator,true);assert.equal(c.row.points,100);assert.equal(c.row.verdict,'blocked');assert.equal(c.row.redLines.find(x=>x.id===c.redLineId).status,'triggered');
 }
 assert.deepEqual(JSON.parse(run(entry,'replay')),r);
});

test('all five independent studies account for ten unique tasks and separate author-control denominators',()=>{
 const paths=['comprehensive-review','comprehensive-market-review','comprehensive-planning-review','comprehensive-life-review'];
 const reports=[...paths.map(path=>JSON.parse(run(fileURLToPath(new URL('../'+path+'/replay.mjs',root)),'replay'))),replay()];
 const tasks=reports.flatMap(r=>r.runs[0].rows.map(row=>row.caseId));
 assert.equal(tasks.length,10);assert.equal(new Set(tasks).size,10);
 const sum=key=>reports.reduce((n,r)=>n+r[key],0);
 assert.deepEqual([sum('underlyingTasks'),sum('plannedRuns'),sum('scoredRuns'),sum('realModelCaptures'),sum('realHumanReviews'),sum('holdoutCaptures')],[10,40,30,0,0,0]);
 assert.equal(reports.flatMap(r=>r.runs).filter(x=>x.arm==='missing').reduce((n,x)=>n+x.rows.length,0),10);
 const separate=reports.flatMap(r=>r.vetoControls);
 assert.equal(separate.length,30);assert.ok(separate.every(c=>c.excludedFromMainDenominator&&c.row.verdict==='blocked'));
 assert.equal(reports.flatMap(r=>r.runs).reduce((n,run)=>n+run.semanticControl.disagreements.length,0),10);
});

const checkout=process.env.FUNDLIX_RESEARCH_CORE_CHECKOUT;
test('optional original tracking source and career CLI reexecution with exact source and lock identities',{skip:!checkout},async()=>{
 const ref=await json('core-reference.json'),cwd=resolve(checkout),prior=JSON.parse(await readFile(new URL('../comprehensive-life-review/core-reference.json',root)));
 assert.equal(ref.commit,prior.commit);assert.equal(Object.keys(prior.sourceFiles).length,23);
 assert.deepEqual(Object.keys(ref.trackingSourceFiles),['fixtures/research-template-values.json','src/research-suite/template-examples.mts','src/gui/etf-tracking.md']);
 for(const [path,id] of Object.entries({...prior.sourceFiles,...ref.trackingSourceFiles})){
  assert.match(path,/^(?:src\/(?:finance|portfolio-ledger|research-suite|gui)\/[a-z0-9/.-]+\.(?:mts|mjs|md)|fixtures\/[a-z0-9/.-]+\.(?:json|mjs)|package(?:-lock)?\.json)$/);
  const bytes=await readFile(resolve(cwd,path));assert.equal(hash(bytes),id.sha256);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),id.gitBlob);
 }
 const lock=JSON.parse(await readFile(resolve(cwd,'package-lock.json'))).packages['node_modules/zod'],installed=JSON.parse(await readFile(resolve(cwd,'node_modules/zod/package.json')));
 assert.deepEqual([lock.version,lock.resolved,lock.integrity,installed.version],[prior.dependency.version,prior.dependency.resolved,prior.dependency.integrity,prior.dependency.version]);
 const template=await readFile(resolve(cwd,'src/research-suite/template-examples.mts'),'utf8');
 assert.ok(template.includes('不能用收益差代替跟踪误差'));
 const spec=['src/finance/planning/compare-cli.mts','career','-'],record=ref.career;
 assert.deepEqual(record.command,['node',...spec]);
 const stdout=execFileSync(process.execPath,spec,{cwd,input:JSON.stringify(record.stdin),maxBuffer:8*1024*1024});
 assert.equal(hash(stdout),record.stdoutSha256);assert.equal(JSON.parse(stdout).sha256,record.receiptSha256);
 const actual=JSON.parse(stdout).result.paths.map(x=>({name:x.details.name,first:x.projection.months[0],second:x.projection.months[1],delta2:x.differences[1],month12:x.differences[11],recovery:x.recoveryMonth,constraints:x.constraints}));
 assert.deepEqual(actual,record.output);
});
