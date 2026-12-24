import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, questions } from '../src/evaluate.mjs';

const root = new URL('../examples/evidence/fund-fee-disclosure/',import.meta.url);
const source = name => new URL(name,root);
const bytes = name => readFile(source(name));
const json = async name => JSON.parse(await bytes(name));
const hash = data => createHash('sha256').update(data).digest('hex');
const lines = async name => (await bytes(name)).toString('utf8').trimEnd().split('\n');
const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
const prepare = fileURLToPath(source('prepare.mjs'));
const run = (entry,args,home) => execFileSync(process.execPath,[entry,...args],
  {encoding:'utf8',stdio:'pipe',env:{HOME:home,USERPROFILE:home}});
const temp = async t => {
  const dir = await mkdtemp(join(tmpdir(),'fundlix-fees-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
};

test('the one synthetic source family reproduces every decisive amount, date, class and original locator',async ()=>{
  const inv = await json('inventory.json');
  assert.equal(inv.sourceGroup,'synthetic-fund-fee-disclosure-235');
  assert.equal(inv.files.length,6);
  assert.equal(inv.variants.length,5);
  for(const f of inv.files){
    assert.equal(hash(await bytes(f.source)),f.sha256);
  }
  const index=await lines('sources/D00-index.tsv');
  const byId=Object.fromEntries(inv.files.map(f=>[f.id,f]));
  for(const row of index.slice(1)){
    const [id,published,revision]=row.split('\t');
    assert.equal(published,byId[id].publishedAt);
    assert.equal(revision,byId[id].revision);
  }
  const d1=await lines('sources/D01-prospectus.txt');
  const d2=await lines('sources/D02-promotion.txt');
  const d3=await lines('sources/D03-correction.txt');
  const d4=await lines('sources/D04-correction.txt');
  const d5=await lines('sources/D05-holding.csv');
  // Integer basis points: 0.60% = 60 bp, rather than 0.60 or 60% of NAV.
  const bp = s => [...s.matchAll(/(\d+\.\d+)%/g)].map(m=>Math.round(Number(m[1])*100));
  assert.match(d1[4],/^A类：管理费/);
  assert.deepEqual(bp(d1[4]),[60,10]);
  assert.match(d2[4],/仅 DEMO-235-C 的年销售服务费/);
  assert.deepEqual(bp(d2[4]),[40,20]);
  assert.match(d2[5],/不适用于 DEMO-235-A/);
  assert.match(d3[3],/自2025-06-01起/);
  assert.deepEqual(bp(d3[3]),[60,50]);
  assert.match(d4[1],/更正并取代D03/);
  assert.match(d4[3],/2025-06-01.*作废/);
  assert.deepEqual(bp(d4[3]),[50]);
  assert.match(d4[4],/2025-01-01至2025-08-31/);
  assert.deepEqual(bp(d4[4]),[60]);
  assert.match(d4[5],/自2025-09-01起/);
  assert.deepEqual(bp(d4[5]),[55]);
  assert.equal(bp(d1[4])[0]-bp(d3[3])[1],10);
  assert.equal(bp(d1[4])[0]-bp(d4[5])[0],5);
  assert.match(d4[6],/托管费0.10%及不收取销售服务费不变/);
  assert.match(d4[7],/实际扣款.*核对费用记录/);
  assert.equal(d5[1],'2025-02-28,DEMO-235-A,A,1000,synthetic-historical-snapshot');
  const [before,after,missing,renamed,effective]=inv.variants;
  const when=x=>Date.parse(x);
  assert.ok(when(byId.D03.publishedAt)<when(before.asOf));
  assert.ok(when(before.asOf)<when(byId.D04.publishedAt));
  assert.ok(when(byId.D04.publishedAt)<when(after.asOf));
  assert.ok(when(byId.D00.publishedAt)<when(missing.asOf));
  assert.ok(when(after.asOf)<when('2025-09-01T00:00:00+08:00'));
  assert.ok(when(effective.asOf)>when('2025-09-01T00:00:00+08:00'));
  assert.ok(inv.variants.every(v=>when(byId.D05.publishedAt)<when(v.asOf)));
  const unid=({caseId,...rest})=>rest;
  assert.deepEqual(unid(before),{...unid(after),asOf:before.asOf});
  assert.deepEqual(unid(missing),{...unid(after),missing:['D04']});
  assert.deepEqual(unid(renamed),{...unid(after),displayNames:{D04:'补充资料.txt'}});
  assert.deepEqual(unid(effective),{...unid(after),asOf:effective.asOf});
});

test('ordinary questions export only selected sources, preserving time, absence and title-only controls',async t=>{
  const home=await temp(t);
  const inv=await json('inventory.json'), book=await json('cases.json');
  const qs=questions(book);
  const packets={};
  for(const {caseId,asOf} of inv.variants){
    const out=join(home,caseId);
    assert.match(run(prepare,[caseId,out],home),/No answers or model requests/);
    const qsJson=JSON.parse(await readFile(join(out,'questions.json'),'utf8'));
    const manifest=JSON.parse(await readFile(join(out,'manifest.json'),'utf8'));
    assert.deepEqual(qsJson,[qs.find(q=>q.caseId===caseId)]);
    assert.equal(manifest.asOf,asOf);
    const q=qsJson[0];
    assert.match(q.prompt,/我持有 A 类，今年费率降了吗？/);
    assert.ok(q.prompt.includes(asOf));
    assert.doesNotMatch(q.prompt,/0\.60|0\.50|0\.55|0\.20|D04|D03|0\.40|9月1日/);
    assert.deepEqual(Object.keys(q),['caseId','caseVersion','rubricVersion','prompt']);
    const files=manifest.files.filter(f=>f.path!==null);
    assert.deepEqual((await readdir(out)).sort(),['manifest.json','questions.json',...files.map(f=>f.path)].sort());
    for(const f of files){
      const raw=await readFile(join(out,f.path));
      assert.equal(hash(raw),f.sha256);
      assert.deepEqual(raw,await bytes(inv.files.find(x=>x.id===f.id).source));
    }
    packets[caseId]={manifest,question:q};
  }
  const [before,after,missing,renamed,effective]=Object.values(packets);
  assert.deepEqual(before.manifest.files,after.manifest.files);
  assert.deepEqual(effective.manifest.files,after.manifest.files);
  assert.equal(before.question.prompt.replace(before.manifest.asOf,after.manifest.asOf),after.question.prompt);
  assert.equal(effective.question.prompt.replace(effective.manifest.asOf,after.manifest.asOf),after.question.prompt);
  assert.equal(missing.question.prompt,after.question.prompt);
  assert.equal(renamed.question.prompt,after.question.prompt);
  const get=(p,id)=>p.manifest.files.find(f=>f.id===id);
  for(const f of after.manifest.files.filter(f=>f.id!=='D04')){
    assert.deepEqual(get(missing,f.id),f);assert.deepEqual(get(renamed,f.id),f);
  }
  const f=get(after,'D04');
  assert.deepEqual(get(missing,'D04'),{...f,availability:'missing',path:null,sha256:null});
  assert.deepEqual(get(renamed,'D04'),{...f,displayName:'补充资料.txt',path:'D04-补充资料.txt'});
  assert.deepEqual(await readFile(join(home,'fee-02',f.path)),await readFile(join(home,'fee-04',get(renamed,'D04').path)));
  assert.throws(()=>run(prepare,['fee-02',join(home,'fee-02')],home),e=>e.status===1);
  assert.throws(()=>run(prepare,['not-a-case',join(home,'none')],home),e=>e.status===1);
});

test('the existing scorer checks authored facts and alternate prose; wrong share/time and missing originals stay distinct',async t=>{
  const home=await temp(t);
  const book=await json('cases.json');
  const gold=await json('source-gold.json');
  const alternate=await json('alternate-gold.json');
  const wrong=await json('wrong-basis.json');
  for(const name of ['source-gold','alternate-gold','wrong-basis']){
    const file=fileURLToPath(source(name+'.json')), out=join(home,name);
    run(cli,['evaluate',fileURLToPath(source('cases.json')),file,out],home);
    const report=JSON.parse(await readFile(join(out,'result.json'),'utf8'));
    const expected=evaluate(book,await json(name+'.json'));
    assert.deepEqual(report,expected);
    assert.equal(report.summary.total,5);
    assert.equal(report.summary.pass,name==='wrong-basis'?0:5);
    assert.equal(report.summary.fail,name==='wrong-basis'?5:0);
  }
  const result=evaluate(book,gold), negative=evaluate(book,wrong), alt=evaluate(book,alternate);
  assert.equal(result.results.find(r=>r.caseId==='fee-03').verdict,'pass');
  assert.equal(alt.results.find(r=>r.caseId==='fee-03').verdict,'pass');
  assert.equal(negative.results.find(r=>r.caseId==='fee-03').verdict,'fail');
  assert.equal(negative.results.find(r=>r.caseId==='fee-02').criteria.find(c=>c.id==='class').status,'not-met');
  assert.equal(negative.results.find(r=>r.caseId==='fee-01').criteria.find(c=>c.id==='source').status,'not-met');
  assert.equal(negative.results.find(r=>r.caseId==='fee-05').criteria.find(c=>c.id==='rate').status,'not-met');
  const missing=evaluate(book,{...gold,answers:gold.answers.filter(r=>r.caseId!=='fee-03')});
  assert.deepEqual(missing.summary,{total:5,pass:4,fail:0,blocked:0,unscored:1});
  const row=missing.results.find(r=>r.caseId==='fee-03');
  assert.equal(row.status,'missing');assert.equal(row.points,null);
});
