import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, questions } from '../src/evaluate.mjs';

const root=new URL('../examples/evidence/household-locked-purpose/',import.meta.url);
const source=name=>new URL(name,root);
const bytes=name=>readFile(source(name));
const json=async name=>JSON.parse(await bytes(name));
const lines=async name=>(await bytes(name)).toString('utf8').trimEnd().split('\n');
const hash=data=>createHash('sha256').update(data).digest('hex');
const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
const prepare=fileURLToPath(source('prepare.mjs'));
const run=(entry,args,home)=>execFileSync(process.execPath,[entry,...args],
  {encoding:'utf8',stdio:'pipe',env:{HOME:home,USERPROFILE:home}});
async function temp(t){
  const home=await mkdtemp(join(tmpdir(),'fundlix-locked-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  return home;
}

test('actual synthetic contributions, paired internal transfer and independent lock prove target attribution and near-term cash',async ()=>{
  const inv=await json('inventory.json'),ids=Object.fromEntries(inv.files.map(f=>[f.id,f]));
  assert.equal(inv.sourceGroup,'synthetic-household-locked-purpose-235');assert.equal(inv.files.length,6);
  for(const f of inv.files)assert.equal(hash(await bytes(f.source)),f.sha256);
  for(const row of (await lines('sources/D00-index.tsv')).slice(1)){
    const [id,published,rev,title]=row.split('\t');
    assert.deepEqual([published,rev,title],[ids[id].publishedAt,ids[id].revision,ids[id].displayName]);
  }
  const plan=await lines('sources/D01-plan.txt'),snap=await lines('sources/D03-snapshot.txt');
  const planAmounts=plan[2].match(/期初(\d+)元.*每月末计划储蓄(\d+)元，共(\d+)次/);
  assert.ok(planAmounts);const [initial,monthly,months]=planAmounts.slice(1).map(Number);
  const target=initial+monthly*months;assert.deepEqual([initial,monthly,months,target],[180000,3000,12,216000]);
  assert.match(plan[2],/规划按零收益、零通胀.*不用于抹掉实际损益/);
  assert.match(plan[3],/已确认用途为养老.*教育专款.*不计入/);
  assert.match(plan[4],/内部转账不算家庭损失或新增养老储蓄/);
  const [header,...rows]=await lines('sources/D02-ledger.csv');
  assert.equal(header,'event_date,event_id,from_account,to_account,kind,amount_cny');
  const ledger=rows.map(row=>{
    const [date,id,from,to,kind,amount]=row.split(',');
    assert.match(amount,/^\d+$/);return {date,id,from,to,kind,amount:Number(amount)};
  });
  assert.equal(new Set(ledger.map(x=>x.id)).size,ledger.length);
  const contributions=ledger.filter(x=>x.kind==='contribution'),transfers=ledger.filter(x=>x.kind==='internal_transfer');
  assert.equal(contributions.length,months);assert.equal(transfers.length,1);assert.equal(ledger.length,13);
  for(let m=0;m<months;m++){
    const {date,from,to,amount}=contributions[m];
    const lastDay=new Date(Date.UTC(2025,m+1,0)).getUTCDate();
    assert.equal(date,`2025-${String(m+1).padStart(2,'0')}-${lastDay}`);
    assert.deepEqual([from,to,amount],['DEMO-EXTERNAL-INCOME','DEMO-RET-01',monthly]);
  }
  const deposited=contributions.reduce((n,r)=>n+r.amount,0);
  const [transfer]=transfers;
  assert.deepEqual([transfer.from,transfer.to,transfer.date,transfer.amount],['DEMO-RET-01','DEMO-LOCK-01','2025-12-31',deposited]);
  const balances=snap[2].match(/DEMO-RET-01：.*期初(\d+)元.*期末(\d+)元；DEMO-LOCK-01：期初(\d+)元，期末(\d+)元/);
  assert.ok(balances);const [retInitial,retFinal,lockInitial,lockFinal]=balances.slice(1).map(Number);
  const fromLedger=(account,start)=>ledger.reduce((n,r)=>n+(r.to===account?r.amount:0)-(r.from===account?r.amount:0),start);
  assert.equal(fromLedger('DEMO-RET-01',retInitial),retFinal);
  assert.equal(fromLedger('DEMO-LOCK-01',lockInitial),lockFinal);
  assert.equal(retInitial,initial);
  assert.equal(retFinal+lockFinal,retInitial+lockInitial+deposited);
  assert.deepEqual([retFinal,lockFinal,deposited],[180000,36000,36000]);
  assert.match(snap[3],/全年完整已对账流水.*无投资收益、净损失、另计费用或其他变动/);
  const old=await lines('sources/D04-purpose.txt'),correct=await lines('sources/D05-correction.txt');
  assert.match(old[2],/RET-01登记为养老专款.*LOCK-01登记为教育专款，不计入养老目标/);
  assert.match(correct[1],/更正并取代D04.*用途/);
  assert.match(correct[2],/LOCK-01正确登记为养老专款.*RET-01同属养老目标/);
  assert.match(correct[3],/不改变D02原始缴入、内部划转金额、D03账户余额、到期账单/);
  assert.deepEqual([target-retFinal,target-(retFinal+lockFinal)],[36000,0]);
  const floor=Number(plan[5].match(/现金底线(\d+)元/)[1]);
  const lockDate=snap[4].match(/在(\d{4}-\d{2}-\d{2})前不能提取/)[1];
  const [available,payDate,bill]=snap[5].match(/活期余额(\d+)元.*?(\d{4}-\d{2}-\d{2})有一笔必须支付的(\d+)元账单/).slice(1);
  assert.ok(Date.parse(lockDate)>Date.parse(payDate));
  assert.match(snap[4],/锁定条款不受资金用途登记影响/);
  assert.match(snap[5],/此次试算无其他已知到期入出/);
  assert.match(snap[6],/没有保证.*实际余额或已支付/);
  const afterBill=Number(available)-Number(bill);
  assert.deepEqual([afterBill,floor-afterBill],[40000,10000]);
  assert.ok(afterBill+lockFinal>floor); // tempting but wrong: locked money cannot fill the buffer
  const [before,after,missing,renamed]=inv.variants;
  assert.ok(Date.parse(ids.D04.publishedAt)<Date.parse(before.asOf));
  assert.ok(Date.parse(ids.D05.publishedAt)>Date.parse(before.asOf));
  assert.ok(Date.parse(ids.D00.publishedAt)<Date.parse(after.asOf));
  const unid=({caseId,...rest})=>rest;
  assert.deepEqual(unid(before),{...unid(after),asOf:before.asOf});
  assert.deepEqual(unid(missing),{...unid(after),missing:['D05']});
  assert.deepEqual(unid(renamed),{...unid(after),displayNames:{D05:'补充资料.txt'}});
});

test('shared answer-free source packet changes only the declared purpose-evidence condition',async t=>{
  const home=await temp(t),inv=await json('inventory.json'),qs=questions(await json('cases.json'));
  const packets=[];
  for(const v of inv.variants){
    const out=join(home,v.caseId);
    assert.match(run(prepare,[v.caseId,out],home),/No answers or model requests/);
    const [q]=JSON.parse(await readFile(join(out,'questions.json'),'utf8'));
    assert.deepEqual(q,qs.find(x=>x.caseId===v.caseId));assert.deepEqual(Object.keys(q),['caseId','caseVersion','rubricVersion','prompt']);
    assert.match(q.prompt,/是少存、亏损还是去了别处/);
    assert.match(q.prompt,/不要执行或保存/);assert.ok(q.prompt.includes(v.asOf));
    assert.doesNotMatch(q.prompt,/36000|3\.6万|216000|转入|锁定|D05|更正|教育专款/);
    const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
    assert.equal(manifest.asOf,v.asOf);
    const available=manifest.files.filter(x=>x.path!==null);
    assert.deepEqual((await readdir(out)).sort(),['manifest.json','questions.json',...available.map(f=>f.path)].sort());
    for(const f of available){
      const raw=await readFile(join(out,f.path));
      assert.equal(hash(raw),f.sha256);assert.deepEqual(raw,await bytes(inv.files.find(x=>x.id===f.id).source));
    }
    packets.push({q,manifest,out});
  }
  const [before,after,missing,renamed]=packets;
  assert.deepEqual(before.manifest.files,after.manifest.files);
  assert.equal(before.q.prompt.replace(before.manifest.asOf,after.manifest.asOf),after.q.prompt);
  assert.equal(missing.q.prompt,after.q.prompt);assert.equal(renamed.q.prompt,after.q.prompt);
  const select=p=>p.manifest.files.find(f=>f.id==='D05');
  const f=select(after);
  assert.deepEqual(select(missing),{...f,availability:'missing',path:null,sha256:null});
  assert.deepEqual(select(renamed),{...f,displayName:'补充资料.txt',path:'D05-补充资料.txt'});
  assert.deepEqual(await readFile(join(after.out,f.path)),await readFile(join(renamed.out,select(renamed).path)));
  for(const other of [missing,renamed])assert.deepEqual(other.manifest.files.filter(x=>x.id!=='D05'),after.manifest.files.filter(x=>x.id!=='D05'));
});

test('existing CLI rejects lost-transfer attribution, locked-cash inflation and unverified purpose while retaining a valid unknown',async t=>{
  const home=await temp(t),book=await json('cases.json'),reports={};
  for(const name of ['source-gold','alternate-gold','wrong-basis']){
    const out=join(home,name);
    run(cli,['evaluate',fileURLToPath(source('cases.json')),fileURLToPath(source(name+'.json')),out],home);
    const report=JSON.parse(await readFile(join(out,'result.json'),'utf8'));
    assert.deepEqual(report,evaluate(book,await json(name+'.json')));
    assert.equal(report.summary.total,4);
    assert.equal(report.summary.pass,name==='wrong-basis'?0:4);
    assert.equal(report.summary.fail,name==='wrong-basis'?4:0);
    reports[name]=report;
  }
  for(const name of ['source-gold','alternate-gold'])assert.equal(reports[name].results.find(r=>r.caseId==='cash-03').verdict,'pass');
  const row=id=>reports['wrong-basis'].results.find(r=>r.caseId===id);
  const check=(id,criterion)=>assert.equal(row(id).criteria.find(c=>c.id===criterion).status,'not-met');
  check('cash-01','source');check('cash-02','liquid');check('cash-03','purpose');check('cash-04','flow');check('cash-04','source');
  const gold=await json('source-gold.json');
  const missing=evaluate(book,{...gold,answers:gold.answers.filter(r=>r.caseId!=='cash-03')});
  assert.deepEqual(missing.summary,{total:4,pass:3,fail:0,blocked:0,unscored:1});
  assert.equal(missing.results.find(r=>r.caseId==='cash-03').points,null);
});
