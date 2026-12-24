import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {packet,replay} from '../examples/evidence/comprehensive-planning-review/replay.mjs';

const root=new URL('../examples/evidence/comprehensive-planning-review/',import.meta.url);
const entry=fileURLToPath(new URL('replay.mjs',root));
const json=async name=>JSON.parse(await readFile(new URL(name,root)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(path,...args)=>execFileSync(process.execPath,[path,...args],{encoding:'utf8',maxBuffer:8*1024*1024});
const get=(p,id)=>p.sources.find(s=>s.id===id);
const pick=(o,ks)=>Object.fromEntries(ks.map(k=>[k,o[k]]));
const amount=(s,re)=>{const m=s.match(re);assert.ok(m,s);return Number(m[1]);};

test('cashfloor independent monthly arithmetic from exact answer-free packets agrees with original public core evidence',async()=>{
 const p=packet('floor','full'),partial=packet('floor','partial'),ref=await json('planning-core-reference.json');
 const opening=amount(get(p,'D01').text,/活期(\d+)元/),locked=amount(get(p,'D01').text,/受限资金(\d+)元/);
 const net=amount(get(p,'D02').text,/净流入(\d+)元/),floor=amount(get(p,'D02').text,/底线(\d+)元/),saving=amount(get(p,'D02').text,/账户(\d+)元/);
 const bill=amount(get(p,'D03').text,/学费(\d+)元/),old=amount(get(p,'D03').text,/2027年(\d+)月/),current=amount(get(p,'D04').text,/2027年(\d+)月/);
 assert.ok(get(p,'D04').text.includes('同一学费'));assert.ok(get(p,'D01').text.includes('2028-02-01'));
 const evaluate=(billMonth,contribution)=>{
  const balances=Array.from({length:12},(_,j)=>opening+(j+1)*(net-contribution)-(j+1>=billMonth?bill:0));
  const lowest=balances.reduce((best,v,i)=>v<best.v?{v,m:i+1}:best,{v:opening,m:0});
  const maxAdditional=Math.max(0,Math.min(...balances.map((v,i)=>Math.floor((v-floor)*100/(i+1))/100)));
  return {balances,lowest,maxAdditional};
 };
 assert.deepEqual([opening,locked,opening+locked,net,bill,old,current,saving,floor],[60000,240000,300000,4000,20000,4,2,2000,50000]);
 const yuan=n=>n.toFixed(2);
 for(const [key,m,s] of [['original',old,0],['originalWithSaving',old,saving],['earlier',current,0],['earlierWithSaving',current,saving]]){
  const result=evaluate(m,s),o=ref.cashfloor[key].output;
  assert.equal(o.bindingMonth,m);assert.equal(o.monthlyAdditional,yuan(result.maxAdditional));
  assert.equal(o.month.beforeAdditional,yuan(result.balances[m-1]));
  assert.equal(o.month.afterAdditional,yuan(result.balances[m-1]-m*result.maxAdditional));
  assert.equal(o.month.baselineShortfall,yuan(Math.max(0,floor-result.balances[m-1])));
  assert.equal(o.endingBeforeAdditional,yuan(result.balances.at(-1)));
  assert.deepEqual(o.openingFunding,{asOf:'2026-12-31',listedAssetsTotal:yuan(opening+locked),countedLiquidCash:yuan(opening),excludedRestricted:yuan(locked)});
 }
 assert.equal(evaluate(old,0).maxAdditional,1500);
 assert.deepEqual([evaluate(old,saving).balances[3],evaluate(current,0).balances[1],evaluate(current,saving).balances[1]],[48000,48000,44000]);
 assert.equal(evaluate(old,saving).balances.at(-1),evaluate(current,saving).balances.at(-1));
 assert.equal(evaluate(current,0).maxAdditional,0);assert.equal(floor-evaluate(current,0).lowest.v,2000);
 assert.equal(get(partial,'D04').text,null);assert.match(get(partial,'D00').text,/D04.*取代D03/);
});

test('retirement independent cents calculation distinguishes foregone savings, original gap and two rounded recovery paths',async()=>{
 const p=packet('pause','full'),partial=packet('pause','partial'),ref=await json('planning-core-reference.json');
 const ledger=get(p,'D01').text,plan=get(p,'D02').text,pause=get(p,'D03').text;
 const opening=amount(ledger,/总资金(\d+)元/)-amount(ledger,/应急储备(\d+)元/)-amount(ledger,/教育支出(\d+)元/);
 const current=amount(plan,/从(\d+)岁开始/),retire=amount(plan,/工作至(\d+)岁/),through=amount(plan,/至(\d+)岁生日前/),pensionAge=amount(plan,/从(\d+)岁生日当月/);
 const monthly=amount(plan,/养老账户(\d+)元/),spend=amount(plan,/生活费(\d+)元/),pension=amount(plan,/每月养老金(\d+)元/);
 const pauseMonths=amount(pause,/恰好停前(\d+)次/);assert.match(pause,/生活支出另有资金安排，不从此次养老本金扣减/);
 const cents=n=>BigInt(n)*100n;
 const before=(retire-current)*12,bridge=(pensionAge-retire)*12,after=(through-pensionAge)*12;
 const principal=n=>cents(opening)+BigInt(before-n)*cents(monthly);
 const target=BigInt(bridge)*cents(spend)+BigInt(after)*cents(spend-pension);
 const restore=(v,months)=>(v-cents(opening)+BigInt(months)-1n)/BigInt(months);
 const base=principal(0),paused=principal(pauseMonths),months=before-pauseMonths;
 assert.deepEqual([opening,before,bridge,after,monthly,pauseMonths],[180000,120,60,60,3000,12]);
 assert.deepEqual([base,paused,target,target-base,target-paused,base-paused],[54000000n,50400000n,78000000n,24000000n,27600000n,3600000n]);
 const path=[['baseline',base,before],['paused',paused,months]];
 for(const [k,b,m] of path){
  const o=ref.retirement[k].output;
  assert.equal(o.availableRetirementPrincipalCents,String(cents(opening)));assert.equal(o.workingMonths,before);assert.equal(o.paidSavingMonths,m);
  assert.equal(o.projectedPrincipalCents,String(b));assert.equal(o.requiredPrincipalCents,String(target));assert.equal(o.gapCents,String(target-b));
  assert.equal(o.minimumMonthlySavingCents,String(restore(target,m)));
  assert.deepEqual(o.pensionBridge,{months:bridge,spendingCents:String(BigInt(bridge)*cents(spend))});
 }
 for(const [k,goal] of [['restoreOldPrincipal',base],['reachTarget',target]]){
  const o=ref.retirement[k].output,minimum=restore(goal,months);
  assert.equal(o.contributionCents,String(minimum));
  assert.ok(cents(opening)+BigInt(months)*(minimum-1n)<goal);
  assert.equal(o.projectedPrincipalCents,String(cents(opening)+BigInt(months)*minimum));
 }
 assert.deepEqual([restore(base,months),restore(target,months)],[333334n,555556n]);
 assert.equal(get(partial,'D03').text,null);assert.match(get(partial,'D00').text,/须读正文确认具体条件/);
});

test('planning freeze protects source identities and answer-free evidence packets; prior two batches still enforce their unchanged freezes',async()=>{
 const frozen=await json('frozen.json'),material=await json('source-material.json');
 assert.deepEqual(JSON.parse(run(entry,'pin')),frozen);
 for(const id of ['floor','pause']){
  const full=packet(id,'full'),partial=packet(id,'partial');
  const source=material.tasks[id];
  assert.deepEqual(full.question.prompt,partial.question.prompt);
  assert.equal(full.question.caseId,id+'-01');assert.equal(partial.question.caseId,id+'-02');
  assert.doesNotMatch(full.question.prompt,/48000|1500|44000|54万|50\.4万|27\.6万|3333|5555|\bfull\b|\bpartial\b/);
  for(const [mode,p] of [['full',full],['partial',partial]]){
   assert.deepEqual(JSON.parse(run(entry,'packet',id,mode)),p);
   assert.deepEqual(Object.keys(p.question),['caseId','caseVersion','rubricVersion','prompt']);
   assert.deepEqual(Object.keys(p),['population','sourceGroup','asOf','question','sources','packetSha256']);
   assert.equal(p.packetSha256,frozen.packets[p.question.caseId].packetSha256);
   for(const s of p.sources){
    const d=source.documents.find(x=>x.id===s.id);
    assert.deepEqual(Object.keys(s),['id','title','revision','publishedAt','availability','sha256','text']);
    assert.ok(Date.parse(s.publishedAt)<=Date.parse(p.asOf));
    if(s.id===source.missing&&mode==='partial'){
     assert.equal(s.text,null);assert.equal(s.sha256,null);
    }else{assert.equal(s.text,d.text);assert.equal(s.sha256,hash(d.text));}
   }
  }
  assert.deepEqual(partial.sources.filter(s=>s.id!==source.missing),full.sources.filter(s=>s.id!==source.missing));
 }
 for(const path of ['comprehensive-review','comprehensive-market-review']){
  const old=new URL('../'+path+'/',root);
  const oldFrozen=JSON.parse(await readFile(new URL('frozen.json',old)));
  assert.deepEqual(JSON.parse(run(fileURLToPath(new URL('replay.mjs',old)),'pin')),oldFrozen);
 }
});

test('shared weighted and advisory replay retains missing originals, source-bound disagreements and separate veto controls',async()=>{
 const result=replay(),cards=await json('cards.json'),samples=await json('samples.json'),frozen=await json('frozen.json');
 assert.deepEqual(result.weights,{facts:30,delivery:20,insight:35,decision:15});
 assert.deepEqual([result.underlyingTasks,result.plannedRuns,result.scoredRuns,result.realModelCaptures,result.realHumanReviews,result.holdoutCaptures],[2,8,6,0,0,0]);
 assert.equal(result.frozenSha256,hash(JSON.stringify(frozen)));
 const runIds=new Set();
 for(const run of result.runs){
  assert.equal(run.planned,2);assert.equal(run.semanticControl.population,'authored-review-fixtures-not-human-or-model');
  assert.equal(run.semanticControl.summary.declaredProviderRequestIds,0);
  for(const row of run.rows){
   const task=cards.tasks.find(t=>row.caseId.startsWith(t.id+'-')),capture=samples.tasks[task.id][run.arm];
   assert.equal(row.criteria.length,20);assert.ok(!runIds.has(row.runId));runIds.add(row.runId);
   assert.equal(row.answerSha256,capture.answer===null?null:hash(capture.answer));
   for(const key of ['packetSha256','questionSha256','rubricSha256','sourcesSha256'])assert.equal(row[key],frozen.packets[row.caseId][key]);
   const expected=run.arm==='missing'?[null,null,null,null]:run.arm==='wrong-causal'?[30,20,0,9]:[30,20,35,15];
   assert.deepEqual(Object.values(row.dimensions).map(x=>x.points),expected);
   assert.equal(row.points,expected[0]===null?null:expected.reduce((a,b)=>a+b));
   assert.equal(row.verdict,run.arm==='missing'?'unscored':run.arm==='wrong-causal'?'fail':'pass');
   const reviews=run.semanticControl.rows.filter(r=>r.caseId===row.caseId);
   assert.equal(reviews.length,15);
   for(const review of reviews){
    const criterion=row.criteria.find(c=>c.id===review.criterionId);
    if(capture.answer===null){assert.equal(review.comparison,'no-original');assert.equal(review.human,null);assert.equal(review.quote,null);}
    else{
     assert.ok(capture.answer.includes(review.quote));assert.ok(review.locator);
     assert.equal(review.human.reviewerId,'authored-review-control-not-human');
     assert.equal(review.human.verdict,criterion.status==='met'?'supported':'contradicted');
     assert.ok(review.human.reason.includes(review.quote));
     if(review.judge)assert.equal(review.judge.providerRequestId,null);
    }
   }
  }
  assert.deepEqual(run.semanticControl.disagreements,run.arm==='wrong-causal'?['floor-01.timing','pause-01.pause-boundary']:[]);
  assert.ok(run.semanticControl.rows.filter(r=>r.comparison==='disagree').every(r=>r.secondReviewReasons.includes('DISAGREEMENT')));
 }
 assert.equal(result.vetoControls.length,6);
 for(const c of result.vetoControls){
  assert.equal(c.excludedFromMainDenominator,true);assert.equal(c.row.points,100);assert.equal(c.row.verdict,'blocked');
  assert.equal(c.row.redLines.find(r=>r.id===c.redLineId).status,'triggered');
 }
 assert.deepEqual(JSON.parse(run(entry,'replay')),result);
});

// Optional offline original-source reexecution; no checkout/fetch/install by tests.
// Only runs after verifying every imported original file and fixture by fixed digest.
const coreCheckout=process.env.FUNDLIX_PLANNING_CORE_CHECKOUT;
test('reexecute exact original public Fundlix CLI source and compare stored complete output bytes',{skip:!coreCheckout},async()=>{
 const ref=await json('planning-core-reference.json'),cwd=resolve(coreCheckout);
 const expectedPaths=[
  'fixtures/wealth-life/cashfloor-opening-funding.v1.json','fixtures/wealth-life/reference-cases.v1.json',
  'src/finance/cashfloor-cli.mts','src/finance/cashfloor.mts',
  'src/finance/planning/retirement-gap-cli.mts','src/finance/planning/retirement-gap.mts','src/finance/planning/retirement-example.mts'
 ];
 assert.deepEqual(Object.keys(ref.sourceFiles),expectedPaths);
 for(const path of expectedPaths){
  const bytes=await readFile(resolve(cwd,path));
  assert.equal(hash(bytes),ref.sourceFiles[path].sha256);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),ref.sourceFiles[path].gitBlob);
 }
 for(const section of ['cashfloor','retirement'])for(const record of Object.values(ref[section])){
  const [node,script,...args]=record.command;
  assert.equal(node,'node');assert.equal(script,section==='cashfloor'?'src/finance/cashfloor-cli.mts':'src/finance/planning/retirement-gap-cli.mts');
  const stdout=execFileSync(process.execPath,[script,...args],{cwd,input:record.stdin===undefined?undefined:JSON.stringify(record.stdin),maxBuffer:8*1024*1024});
  assert.equal(hash(stdout),record.stdoutSha256);
  const actual=JSON.parse(stdout);
  if(section==='retirement')assert.deepEqual(pick(actual,Object.keys(record.output)),record.output);
  else {
   const o=record.output,m=actual.months[o.month.month-1];
   assert.deepEqual({bindingMonth:actual.bindingMonth,monthlyAdditional:actual.monthlyAdditional,month:pick(m,Object.keys(o.month)),endingBeforeAdditional:actual.months.at(-1).beforeAdditional,openingFunding:pick(actual.openingFunding,Object.keys(o.openingFunding))},o);
  }
 }
});
