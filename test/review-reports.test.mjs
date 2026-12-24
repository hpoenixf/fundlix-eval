import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {evaluate} from '../src/evaluate.mjs';
import {scoreFundlix} from '../src/score-fundlix.mjs';
import {freezeSelection,selectionJson} from '../src/frozen-selection.mjs';
import {toCiReport} from '../src/report-ci.mjs';
import {build} from '../workbench/build.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const cli=(...args)=>execFileSync(process.execPath,['bin/fundlix-eval.mjs',...args],{encoding:'utf8',stdio:'pipe'});
const base=JSON.parse(await readFile(new URL('../examples/native/lantern.report.json',import.meta.url)));
const makeCase=(id,redLines=[])=>({id,version:'1',prompt:'Explain the fictional observation.',rubric:{version:'1',passPoints:0,criteria:[],redLines,review:{mode:'llm',criterion:'Assess the explanation without unsupported claims.'}}});
const book={schema:'fundlix-eval-cases@1',cases:[makeCase('explain'),makeCase('redline',[{id:'veto',label:'No unsupported guarantee',forbiddenPhrase:'guaranteed'}])]};
const answers=arr=>({schema:'fundlix-eval-answers@1',answers:book.cases.map((c,i)=>({caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,status:'completed',answer:arr[i]}))});
const strata={schema:'fundlix-eval-strata@1',strata:[{id:'all',count:2,candidates:['explain','redline']}]};
test('criteria-free LLM originals export CI and pair actual saved native captures without becoming false passes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'llm-only-report-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const casefile=join(dir,'cases.json'),sel=join(dir,'selection.json');
  await writeFile(casefile,JSON.stringify(book));await writeFile(sel,selectionJson(freezeSelection(book,strata,'llm-only')));
  const arms=[];
  for(const [id,texts] of [['left',['A possible observation','guaranteed']],['right',['Another observation','uncertain']]]){
    const lane=join(dir,id);await mkdir(lane);
    const manifest={schema:'fundlix-cli-report-manifest@1',sourceType:'synthetic-fixture',cases:[]};
    for(const [i,c] of book.cases.entries()){
      const runId=id+'-'+c.id,report=structuredClone(base),text=texts[i],name=c.id+'.json';
      report.runId=runId;Object.assign(report.publication.receipt,{runId,rootId:runId});
      report.publication.content.text=text;Object.assign(report.answer,{text,bytes:Buffer.byteLength(text),sha256:hash(text)});
      if(Object.hasOwn(report.publication.content,'type'))report.publication.receipt.payloadHash=hash(JSON.stringify({type:'text',text}));
      await writeFile(join(lane,name),JSON.stringify(report));
      manifest.cases.push({caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,promptSha256:hash(c.prompt),runId,report:name});
    }
    const m=join(lane,'manifest.json');await writeFile(m,JSON.stringify(manifest));
    const score=await scoreFundlix(casefile,m,undefined,sel),r=join(lane,'result.json');await writeFile(r,score.resultJson);await writeFile(join(lane,'provenance.json'),score.provenanceJson);
    const report=JSON.parse(score.resultJson);
    assert.equal(report.results[0].maximum,0);assert.equal(report.results[0].points,null);
    assert.equal(report.results[0].status,'completed');assert.equal(report.results[0].verdict,'unscored');
    const xml=cli('report-ci',r,'junit'),summary=cli('report-ci',r,'summary');
    assert.match(xml,/type="semantic-review-pending"/);
    assert.match(summary,/semantic-review-pending: [12]/);
    assert.match(xml,id==='left'?/failures="1" errors="1"/:/failures="0" errors="2"/);
    arms.push(lane);
  }
  const paired=JSON.parse(cli('batch','pair',...arms));
  assert.equal(paired.total,2);assert.equal(paired.scoredOnBoth,0);
  assert.deepEqual(paired.outcomeBreakdown,{bothPass:0,leftWins:0,rightWins:0,neitherPass:0,unpaired:2});
  assert.equal(paired.left.blocked,1);assert.equal(paired.right.unscored,2);
});
test('built browser matrix leaves observed rate null for answered-but-unscored criteria-free originals',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'llm-only-browser-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const out=join(dir,'public');await build(out);
  const gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {selection}=await gui.freeze(book,strata,'fixture');
  const context=await gui.planComparison(book,selection,{schema:'fundlix-eval-matrix-config@1',candidates:[
    {id:'left',agent:'fixture',model:'fixture/a'},{id:'right',agent:'fixture',model:'fixture/b'}]});
  const left=answers(['A possible observation','guaranteed']),right=answers(['Another observation','uncertain']);
  const result=await gui.compareSaved(context,[await gui.syntheticCapture(context,'left',left),await gui.syntheticCapture(context,'right',right)]);
  assert.equal(result.candidates[0].observedPassRate,0);
  assert.equal(result.candidates[1].retrieved,2);
  assert.equal(result.candidates[1].observedPassRate,null);
  assert.equal(result.pairs[0].unpaired,2);
});
test('criteria-free completed-unscored is an explicit semantic-only shape; contradictions fail closed',()=>{
  const r=evaluate(book,answers(['A possible observation','guaranteed']));
  assert.match(toCiReport(r,'junit'),/type="semantic-review-pending"/);
  for(const corrupt of [
    x=>delete x.results[0].reviewMode,
    x=>x.results[0].points=0,
    x=>x.results[0].passPoints=1,
    x=>{x.results[0].verdict='pass';x.summary.unscored--;x.summary.pass++},
    x=>{x.results[1].verdict='unscored';x.summary.blocked--;x.summary.unscored++},
  ]){
    const copy=structuredClone(r);corrupt(copy);
    assert.throws(()=>toCiReport(copy,'junit'),/INVALID_RESULT/);
  }
});
