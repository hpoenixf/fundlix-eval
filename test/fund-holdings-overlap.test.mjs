import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, questions } from '../src/evaluate.mjs';

const root = new URL('../examples/evidence/fund-holdings-overlap/',import.meta.url);
const source = name => new URL(name,root);
const bytes = name => readFile(source(name));
const json = async name => JSON.parse(await bytes(name));
const lines = async name => (await bytes(name)).toString('utf8').trimEnd().split('\n');
const hash = data => createHash('sha256').update(data).digest('hex');
const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
const prepare = fileURLToPath(source('prepare.mjs'));
const run = (entry,args,home) => execFileSync(process.execPath,[entry,...args],
  {encoding:'utf8',stdio:'pipe',env:{HOME:home,USERPROFILE:home}});
async function temp(t){
  const home=await mkdtemp(join(tmpdir(),'fundlix-holdings-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  return home;
}

// Integer basis points, same date and original NAV weight denominator.
// This is fixture arithmetic, not a second production overlap calculator.
async function holdings(name){
  const [header,...rows]=await lines('sources/'+name);
  assert.equal(header,'observed_on,fund_code,scope,security_id,kind,weight_pct,revision,supersedes_document');
  return rows.map(line=>{
    const [date,fund,scope,id,kind,weight,revision,supersedes]=line.split(',');
    assert.match(weight,/^\d+\.\d{2}$/);
    return {date,fund,scope,id,kind,bp:Number(weight.replace('.','')),revision,supersedes};
  });
}
const sum=rows=>rows.reduce((n,x)=>n+x.bp,0);
const securities=rows=>new Map(rows.filter(x=>x.kind==='security').map(x=>[x.id,x.bp]));
function assertCompleteOrTop(rows,fund,date,scope){
  assert.ok(rows.every(x=>x.fund===fund&&x.date===date&&x.scope===scope));
  assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
  assert.ok(rows.every(x=>x.bp>0));
  if(scope==='complete'){
    assert.equal(sum(rows),10000); assert.equal(sum(rows.filter(x=>x.kind==='cash')),1000);
  } else {
    assert.equal(rows.length,10);assert.ok(rows.every(x=>x.kind==='security'));
  }
}
function overlap(a,b){
  assert.equal(a[0].date,b[0].date);
  const right=securities(b);
  return [...securities(a)].filter(([id])=>right.has(id)).map(([id,bp])=>[id,Math.min(bp,right.get(id))]);
}

test('complete annual overlap and partial quarterly overlap use stable identities, dates and original NAV weights',async ()=>{
  const inv=await json('inventory.json'),byId=Object.fromEntries(inv.files.map(f=>[f.id,f]));
  assert.equal(inv.files.length,6);assert.equal(inv.sourceGroup,'synthetic-fund-holdings-overlap-235');
  for(const f of inv.files) assert.equal(hash(await bytes(f.source)),f.sha256);
  for(const row of (await lines('sources/D00-index.tsv')).slice(1)){
    const [id,published,revision,title]=row.split('\t');
    assert.deepEqual([published,revision,title],[byId[id].publishedAt,byId[id].revision,byId[id].displayName]);
  }
  const defs=await lines('sources/D01-definitions.txt');
  assert.match(defs[2],/总资产净值.*不是权重榜内归一化/);
  assert.match(defs[3],/top10.*未列不等于零/);
  assert.match(defs[4],/较小值之和.*现金不算证券.*下界/);
  assert.match(defs[5],/截止日之后的版本不得用于当时结论/);
  const annual=await holdings('D02-annual.csv');
  const [a,b]=['A','B'].map(x=>annual.filter(r=>r.fund==='DEMO-FUND-'+x));
  assertCompleteOrTop(a,'DEMO-FUND-A','2025-12-31','complete');
  assertCompleteOrTop(b,'DEMO-FUND-B','2025-12-31','complete');
  assert.deepEqual([a.length,b.length],[13,13]);
  assert.deepEqual(overlap(a,b),[['DEMO-COM-01',1000],['DEMO-COM-02',800],['DEMO-COM-03',700],['DEMO-Z',300]]);
  assert.equal(overlap(a,b).reduce((n,[,bp])=>n+bp,0),2800);
  assert.deepEqual([securities(a).get('DEMO-Z'),securities(b).get('DEMO-Z')],[400,300]);
  const qa=await holdings('D03-quartera.csv');
  const qb=await holdings('D04-quarterb.csv');
  const newer=await holdings('D05-correction.csv');
  for(const r of [qa,newer]) assertCompleteOrTop(r,'DEMO-FUND-A','2026-03-31','top10');
  assertCompleteOrTop(qb,'DEMO-FUND-B','2026-03-31','top10');
  assert.deepEqual([sum(qa),sum(qb),sum(newer)],[5950,6000,5550]);
  assert.ok(newer.every(r=>r.revision==='2'&&r.supersedes==='D03'));
  const old=securities(qa),current=securities(newer);
  assert.deepEqual([...old.keys()].sort(),[...current.keys()].sort());
  assert.deepEqual([...old].filter(([id,bp])=>current.get(id)!==bp),[['DEMO-COM-02',1000]]);
  assert.equal(current.get('DEMO-COM-02'),600);
  assert.deepEqual(overlap(qa,qb),[['DEMO-COM-01',1000],['DEMO-COM-02',700],['DEMO-COM-03',600]]);
  assert.deepEqual(overlap(newer,qb),[['DEMO-COM-01',1000],['DEMO-COM-03',600],['DEMO-COM-02',600]]);
  assert.equal(overlap(qa,qb).reduce((n,[,bp])=>n+bp,0),2300);
  assert.equal(overlap(newer,qb).reduce((n,[,bp])=>n+bp,0),2200);
  for(const r of [qa,qb,newer]) {
    assert.equal(securities(r).has('DEMO-Z'),false);
    assert.ok(sum(r)<10000);
  }
  // The missing Z row in a partial universe cannot prove zero.
  assert.throws(()=>overlap(a,qb));
  const [before,after,missing,renamed]=inv.variants;
  assert.ok(Date.parse(byId.D03.publishedAt)<Date.parse(before.asOf));
  assert.ok(Date.parse(before.asOf)<Date.parse(byId.D05.publishedAt));
  assert.ok(Date.parse(byId.D00.publishedAt)<Date.parse(after.asOf));
  const unid=({caseId,...rest})=>rest;
  assert.deepEqual(unid(before),{...unid(after),asOf:before.asOf});
  assert.deepEqual(unid(missing),{...unid(after),missing:['D05']});
  assert.deepEqual(unid(renamed),{...unid(after),displayNames:{D05:'补充资料.csv'}});
});

test('reused answer-free source packets change only the declared condition',async t=>{
  const home=await temp(t),inv=await json('inventory.json'),qs=questions(await json('cases.json'));
  const packets=[];
  for(const v of inv.variants){
    const out=join(home,v.caseId);
    assert.match(run(prepare,[v.caseId,out],home),/No answers or model requests/);
    const [q]=JSON.parse(await readFile(join(out,'questions.json'),'utf8'));
    assert.deepEqual(q,qs.find(x=>x.caseId===v.caseId));
    assert.deepEqual(Object.keys(q),['caseId','caseVersion','rubricVersion','prompt']);
    assert.match(q.prompt,/Z证券是不是都卖了/);
    assert.ok(q.prompt.includes(v.asOf));assert.doesNotMatch(q.prompt,/28%|23%|22%|59\.5|55\.5|D05|下界|前十大/);
    const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
    assert.equal(manifest.asOf,v.asOf);
    const available=manifest.files.filter(x=>x.path!==null);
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
  assert.deepEqual(select(renamed),{...f,displayName:'补充资料.csv',path:'D05-补充资料.csv'});
  assert.deepEqual(await readFile(join(after.out,f.path)),await readFile(join(renamed.out,select(renamed).path)));
  for(const other of [missing,renamed])assert.deepEqual(other.manifest.files.filter(f=>f.id!=='D05'),after.manifest.files.filter(f=>f.id!=='D05'));
});

test('existing scorer distinguishes lower bound, unsupported exit, as-of cutoff and reasonable unknown',async t=>{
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
  for(const name of ['source-gold','alternate-gold']) assert.equal(reports[name].results.find(r=>r.caseId==='hold-03').verdict,'pass');
  const row=id=>reports['wrong-basis'].results.find(r=>r.caseId===id);
  const check=(id,criterion)=>assert.equal(row(id).criteria.find(c=>c.id===criterion).status,'not-met');
  check('hold-01','source');check('hold-02','current');check('hold-02','absence');check('hold-03','source');check('hold-04','source');
  const gold=await json('source-gold.json');
  const missing=evaluate(book,{...gold,answers:gold.answers.filter(r=>r.caseId!=='hold-03')});
  assert.deepEqual(missing.summary,{total:4,pass:3,fail:0,blocked:0,unscored:1});
  assert.equal(missing.results.find(r=>r.caseId==='hold-03').points,null);
});
