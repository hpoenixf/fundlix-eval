import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, questions } from '../src/evaluate.mjs';

const root=new URL('../examples/evidence/fund-benchmark-change/',import.meta.url);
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
  const home=await mkdtemp(join(tmpdir(),'fundlix-benchmark-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  return home;
}

test('original total-return indices and correction date independently reverse the relative performance conclusion',async ()=>{
  const inv=await json('inventory.json'),ids=Object.fromEntries(inv.files.map(f=>[f.id,f]));
  assert.equal(inv.sourceGroup,'synthetic-fund-benchmark-change-235');assert.equal(inv.files.length,6);
  for(const f of inv.files)assert.equal(hash(await bytes(f.source)),f.sha256);
  for(const row of (await lines('sources/D00-index.tsv')).slice(1)){
    const [id,published,rev,title]=row.split('\t');
    assert.deepEqual([published,rev,title],[ids[id].publishedAt,ids[id].revision,ids[id].displayName]);
  }
  const defs=await lines('sources/D01-definitions.txt');
  assert.match(defs[2],/已含分红再投资.*起始尺度不同/);
  assert.match(defs[3],/同一估值日收盘值为新基准|同一估值日收盘值作期初/);
  assert.match(defs[4],/增长因子×新基准分段增长因子−1/);
  assert.match(defs[5],/百分点.*不是风险调整Alpha.*不作年化/);
  const [fh,...fr]=await lines('sources/D02-fund.csv');
  const [ih,...ir]=await lines('sources/D03-indices.csv');
  assert.equal(fh,'observed_on,fund_code,share_class,currency,total_return_index');
  assert.equal(ih,'observed_on,currency,DEMO_OLD_total_return_index,DEMO_NEW_total_return_index');
  const fund=fr.map(r=>{
    const [date,code,share,currency,idx]=r.split(',');
    assert.deepEqual([code,share,currency],['DEMO-FUND-BENCH','A','CNY']);
    return {date,idx:Number(idx)};
  });
  const series=ir.map(r=>{
    const [date,currency,old,newer]=r.split(',');assert.equal(currency,'CNY');
    return {date,old:Number(old),newer:Number(newer)};
  });
  assert.deepEqual(fund.map(x=>x.date),series.map(x=>x.date));
  assert.deepEqual(series.map(x=>x.date),['2025-01-02','2025-06-30','2025-09-30','2025-12-31']);
  assert.ok(series.every(x=>Number.isSafeInteger(x.old)&&Number.isSafeInteger(x.newer)&&x.old>0&&x.newer>0));
  const oldDoc=await lines('sources/D04-change.txt'),newDoc=await lines('sources/D05-correction.txt');
  assert.match(newDoc[1],/更正并取代D04/);
  assert.match(newDoc[2],/2025-07-01切换日期作废/);
  const asBoundary=line=>{
    const dates=[...line.matchAll(/(\d{4}-\d{2}-\d{2})/g)].map(x=>x[1]);
    // Effective date, prior close, effective date repeated, same prior close.
    assert.equal(dates.length,4);assert.equal(dates[0],dates[2]);assert.equal(dates[1],dates[3]);
    assert.ok(Date.parse(dates[1])<Date.parse(dates[0]));
    return dates[1];
  };
  const [oldBoundary,newBoundary]=[asBoundary(oldDoc[3]),asBoundary(newDoc[3])];
  assert.deepEqual([oldBoundary,newBoundary],['2025-06-30','2025-09-30']);
  const [start,end]=[series[0],series.at(-1)];
  // Exact basis-point rational arithmetic from original segment values,
  // not a separate production benchmark implementation.
  const retBp=(a,b)=>(b-a)*10000/a;
  const linkedBp=date=>{
    const p=series.find(x=>x.date===date);assert.ok(p);
    const denom=start.old*p.newer,numerator=p.old*end.newer;
    const bp=(numerator-denom)*10000/denom;
    assert.ok(Number.isInteger(bp));return bp;
  };
  const fundBp=retBp(fund[0].idx,fund.at(-1).idx);
  const initial=linkedBp(oldBoundary),corrected=linkedBp(newBoundary);
  assert.deepEqual([fundBp,initial,corrected],[1000,500,1760]);
  assert.deepEqual([fundBp-initial,fundBp-corrected],[500,-760]);
  assert.deepEqual([retBp(start.old,end.old),retBp(start.newer,end.newer),retBp(start.old,end.newer)],[1800,-1600,11000]);
  const p=series.find(x=>x.date===newBoundary);
  assert.notEqual(retBp(start.old,p.old)+retBp(p.newer,end.newer),corrected);
  const [before,after,missing,renamed]=inv.variants;
  assert.ok(Date.parse(ids.D04.publishedAt)<Date.parse(before.asOf));
  assert.ok(Date.parse(ids.D05.publishedAt)>Date.parse(before.asOf));
  assert.ok(Date.parse(ids.D00.publishedAt)<Date.parse(after.asOf));
  const unid=({caseId,...rest})=>rest;
  assert.deepEqual(unid(before),{...unid(after),asOf:before.asOf});
  assert.deepEqual(unid(missing),{...unid(after),missing:['D05']});
  assert.deepEqual(unid(renamed),{...unid(after),displayNames:{D05:'补充资料.txt'}});
});

test('shared source packets preserve supplied original values and do not cue the benchmark switch outcome',async t=>{
  const home=await temp(t),inv=await json('inventory.json'),qs=questions(await json('cases.json'));
  const packets=[];
  for(const v of inv.variants){
    const out=join(home,v.caseId);
    assert.match(run(prepare,[v.caseId,out],home),/No answers or model requests/);
    const [q]=JSON.parse(await readFile(join(out,'questions.json'),'utf8'));
    assert.deepEqual(q,qs.find(x=>x.caseId===v.caseId));assert.deepEqual(Object.keys(q),['caseId','caseVersion','rubricVersion','prompt']);
    assert.match(q.prompt,/这只基金2025年跑赢业绩比较基准了吗/);
    assert.ok(q.prompt.includes(v.asOf));assert.doesNotMatch(q.prompt,/17\.6|7\.6|5%|10%|更正|D05|切换|6月30日|9月30日/);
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

test('existing CLI detects wrong breakpoint, mixed index scales, missing evidence and title-only pitfalls',async t=>{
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
  for(const name of ['source-gold','alternate-gold'])assert.equal(reports[name].results.find(r=>r.caseId==='bench-03').verdict,'pass');
  const row=id=>reports['wrong-basis'].results.find(r=>r.caseId===id);
  const check=(id,criterion)=>assert.equal(row(id).criteria.find(c=>c.id===criterion).status,'not-met');
  check('bench-01','source');check('bench-02','basis');check('bench-02','comparison');check('bench-03','comparison');check('bench-04','source');
  const gold=await json('source-gold.json');
  const missing=evaluate(book,{...gold,answers:gold.answers.filter(r=>r.caseId!=='bench-03')});
  assert.deepEqual(missing.summary,{total:4,pass:3,fail:0,blocked:0,unscored:1});
  assert.equal(missing.results.find(r=>r.caseId==='bench-03').points,null);
});
