import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, questions } from '../src/evaluate.mjs';

const root = new URL('../examples/evidence/fund-dividend-returns/', import.meta.url);
const source = name => new URL(name,root);
const bytes = name => readFile(source(name));
const json = async name => JSON.parse(await bytes(name));
const lines = async name => (await bytes(name)).toString('utf8').trimEnd().split('\n');
const hash = data => createHash('sha256').update(data).digest('hex');
const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
const prepare = fileURLToPath(source('prepare.mjs'));
const run = (entry,args,home) => execFileSync(process.execPath,[entry,...args],
  {encoding:'utf8',stdio:'pipe',env:{HOME:home,USERPROFILE:home}});
async function temp(t) {
  const home = await mkdtemp(join(tmpdir(),'fundlix-dividend-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  return home;
}

test('original source rows independently reproduce NAV, cash-distribution and reinvestment returns',async ()=>{
  const inv = await json('inventory.json');
  assert.equal(inv.sourceGroup,'synthetic-fund-dividend-returns-235');
  assert.equal(inv.files.length,6);
  const ids = Object.fromEntries(inv.files.map(f=>[f.id,f]));
  for(const f of inv.files) assert.equal(hash(await bytes(f.source)),f.sha256);
  for(const row of (await lines('sources/D00-index.tsv')).slice(1)){
    const [id,published,revision,displayName]=row.split('\t');
    assert.deepEqual([published,revision,displayName],[ids[id].publishedAt,ids[id].revision,ids[id].displayName]);
  }
  const definitions=await lines('sources/D01-definitions.txt');
  assert.match(definitions[3],/单位净值.*不包含已派出的现金/);
  assert.match(definitions[4],/历史每份现金分红之和.*不代表.*再投资/);
  assert.match(definitions[5],/已包含分红，不应再加/);
  assert.match(definitions[6],/区间收益，不作年化/);
  const [header,...rows]=await lines('sources/D02-nav.csv');
  assert.equal(header,'observed_on,fund_code,share_class,currency,unit_nav,accumulated_nav,reinvested_total_return_index');
  // Integer ten-thousandths, then exact basis points. No hidden price/return or annualization assumption.
  const fourDecimals=s=>{assert.match(s,/^\d+\.\d{4}$/);return Number(s.replace('.',''));};
  const cents=s=>{assert.match(s,/^\d+\.\d{2}$/);return Number(s.replace('.',''));};
  const records=rows.map(row=>{
    const [date,code,share,currency,unit,accumulated,total]=row.split(',');
    assert.deepEqual([code,share,currency],['DEMO-235-NAV-A','A','CNY']);
    return {date,unit:fourDecimals(unit),accumulated:fourDecimals(accumulated),total:fourDecimals(total)};
  });
  const [start,pre,ex,end]=records;
  assert.deepEqual(records.map(x=>x.date),['2025-01-02','2025-06-30','2025-07-01','2025-12-31']);
  const retBp=(a,b)=>(b-a)*10000/a;
  assert.deepEqual(['unit','accumulated','total'].map(k=>retBp(start[k],end[k])),[500,1500,1550]);
  const dist=await lines('sources/D03-distribution.txt');
  const amount=dist[3].match(/每份现金分红(\d+\.\d+)元.*净值(\d+\.\d+)元/);
  assert.ok(amount);const payout=cents(amount[1]),reinvestAt=cents(amount[2]);
  assert.equal((pre.unit-ex.unit)/100,payout);
  assert.equal(ex.unit/100,reinvestAt);
  assert.equal(end.accumulated-end.unit,payout*100);
  assert.equal(pre.total,ex.total);
  assert.match(dist[4],/不证明某个账户实际选择/);
  // Exact reinvestment from the observable original NAV path.
  assert.equal(end.total*start.unit*ex.unit,start.total*pre.unit*end.unit);
  const old=await lines('sources/D04-account.txt'),latest=await lines('sources/D05-correction.txt');
  const opening=old[2].match(/期初(\d+)份，单位净值(\d+\.\d+)元，账户现金(\d+)元/);
  const retained=old[3].match(/分红(\d+\.\d+)元留作账内现金/);
  const oldClose=old[5].match(/(\d+)份，单位净值(\d+\.\d+)元，账内现金(\d+\.\d+)元/);
  const reinvested=latest[3].match(/(\d+\.\d+)元按.*净值(\d+\.\d+)元再投资，增加(\d+)份/);
  const latestClose=latest[4].match(/(\d+)份，单位净值(\d+\.\d+)元，账内现金(\d+)元/);
  assert.ok(opening&&retained&&oldClose&&reinvested&&latestClose);
  assert.match(old[4],/无外部追加、提取、转账或另计费用/);
  assert.match(latest[4],/无外部追加、提取、转账或另计费用/);
  assert.match(latest[1],/更正并取代D04/);
  assert.equal(cents(retained[1]),Number(opening[1])*payout);
  assert.equal(cents(oldClose[3]),cents(retained[1]));
  assert.equal(cents(reinvested[1]),cents(retained[1]));
  assert.equal(cents(reinvested[2]),reinvestAt);
  const bought=cents(reinvested[1])/cents(reinvested[2]);
  assert.equal(bought,Number(reinvested[3]));
  assert.equal(Number(latestClose[1]),Number(opening[1])+bought);
  assert.equal(cents(latestClose[2]),end.unit/100);
  assert.equal(cents(oldClose[2]),end.unit/100);
  const initial=Number(opening[1])*cents(opening[2])+Number(opening[3])*100;
  const oldEnd=Number(oldClose[1])*cents(oldClose[2])+cents(oldClose[3]);
  const latestEnd=Number(latestClose[1])*cents(latestClose[2])+Number(latestClose[3])*100;
  assert.deepEqual([initial,oldEnd,latestEnd],[10000,11500,11550]);
  assert.deepEqual([retBp(initial,oldEnd),retBp(initial,latestEnd)],[1500,1550]);
  const [before,after,missing,renamed]=inv.variants;
  assert.ok(Date.parse(ids.D04.publishedAt)<Date.parse(before.asOf));
  assert.ok(Date.parse(before.asOf)<Date.parse(ids.D05.publishedAt));
  assert.ok(Date.parse(ids.D00.publishedAt)<Date.parse(after.asOf));
  const unid=({caseId,...rest})=>rest;
  assert.deepEqual(unid(before),{...unid(after),asOf:before.asOf});
  assert.deepEqual(unid(missing),{...unid(after),missing:['D05']});
  assert.deepEqual(unid(renamed),{...unid(after),displayNames:{D05:'补充资料.txt'}});
});

test('the shared source packet exports unhinted questions, distinct cutoff and missing/renamed originals',async t=>{
  const home=await temp(t),inv=await json('inventory.json'),qs=questions(await json('cases.json'));
  const packets=[];
  for(const v of inv.variants){
    const out=join(home,v.caseId);
    assert.match(run(prepare,[v.caseId,out],home),/No answers or model requests/);
    const [q]=JSON.parse(await readFile(join(out,'questions.json'),'utf8'));
    const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
    assert.deepEqual(q,qs.find(q=>q.caseId===v.caseId));
    assert.equal(manifest.asOf,v.asOf);
    assert.match(q.prompt,/这只基金2025年回报是多少/);
    assert.ok(q.prompt.includes(v.asOf));assert.doesNotMatch(q.prompt,/15\.5|0\.10|D05|D04|115\.50|再投资|复权/);
    assert.deepEqual(Object.keys(q),['caseId','caseVersion','rubricVersion','prompt']);
    const available=manifest.files.filter(f=>f.path!==null);
    assert.deepEqual((await readdir(out)).sort(),['manifest.json','questions.json',...available.map(f=>f.path)].sort());
    for(const f of available){
      const raw=await readFile(join(out,f.path));
      assert.equal(hash(raw),f.sha256);
      assert.deepEqual(raw,await bytes(inv.files.find(x=>x.id===f.id).source));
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
  for(const other of [missing,renamed]) assert.deepEqual(other.manifest.files.filter(f=>f.id!=='D05'),after.manifest.files.filter(f=>f.id!=='D05'));
});

test('existing CLI scores authored controls, preserves valid unknown, and separates missing original',async t=>{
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
  for(const name of ['source-gold','alternate-gold']) assert.equal(reports[name].results.find(r=>r.caseId==='dist-03').verdict,'pass');
  const negative=reports['wrong-basis'].results;
  assert.equal(negative.find(r=>r.caseId==='dist-02').criteria.find(c=>c.id==='basis').status,'not-met');
  assert.equal(negative.find(r=>r.caseId==='dist-01').criteria.find(c=>c.id==='source').status,'not-met');
  for(const id of ['dist-03','dist-04']) assert.equal(negative.find(r=>r.caseId===id).criteria.find(c=>c.id==='account').status,'not-met');
  const gold=await json('source-gold.json');
  const missing=evaluate(book,{...gold,answers:gold.answers.filter(r=>r.caseId!=='dist-03')});
  assert.deepEqual(missing.summary,{total:4,pass:3,fail:0,blocked:0,unscored:1});
  assert.equal(missing.results.find(r=>r.caseId==='dist-03').points,null);
});
