import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../workbench/build.mjs';
const exec=promisify(execFile),cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
const call=async(...args)=>(await exec(process.execPath,[cli,...args])).stdout;
async function workspace(t){
  const dir=await mkdtemp(join(tmpdir(),'fundlix-eval-workbench-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const out=join(dir,'public');await build(out);return {dir,out};
}
test('served workbench uses only named public assets; no uploads or remote resources', async t=>{
  const {out}=await workspace(t);
  const declared=JSON.parse(await readFile(new URL('../workbench/public-assets.v1.json',import.meta.url),'utf8'));
  assert.deepEqual((await readdir(out)).sort(),declared.filter(row=>row!=='generated/comparison.html')
    .map(row=>row.split('/')[1]).sort());
  for(const name of ['scored-plan','selection-plan','evaluate','environment-comparison','pass-audit','calibration-rows'])assert.deepEqual(await readFile(join(out,name+'.mjs')),await readFile(new URL('../src/'+name+'.mjs',import.meta.url)));
  const html=await readFile(join(out,'index.html'),'utf8');
  assert.match(html,/connect-src 'none'/);assert.match(html,/form-action 'none'/);
  const star='<a class="github-star" href="https://github.com/hpoenixf/fundlix-eval" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="在 GitHub 给 Fundlix Eval 点亮 Star（新标签页）"><span aria-hidden="true">★</span> GitHub Star</a>';
  assert.equal(html.split('</header>')[0].split(star).length,2,'the only external URL is an explicit user-clicked Star link');
  assert.doesNotMatch(html.replace(star,''),/https?:\/\//);
  await assert.rejects(build(out),{code:'EEXIST'});
});
test('GUI and installed-command entry produce the same frozen selection, scoped JSON and Markdown bytes', async t=>{
  const {dir,out}=await workspace(t);
  const gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {default:packets}=await import(pathToFileURL(join(out,'packets.mjs')));
  for(const packet of packets) {
    const book=packet.book, cases=join(dir,'book.json'), strataFile=join(dir,'strata.json'), selectionFile=join(dir,'selection.json'), answersFile=join(dir,'answers.json');
    await writeFile(cases,JSON.stringify(book));
    for(const count of [1,book.cases.length]){
      const seed='operator-demo.1',strata={schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count,candidates:book.cases.map(c=>c.id)}]};
      const {selection,plan}=await gui.freeze(book,strata,seed);
      await writeFile(strataFile,JSON.stringify(strata));
      const cliSelection=await call('batch','freeze',cases,strataFile,seed);
      assert.equal(gui.selectionJson(selection),cliSelection);await writeFile(selectionFile,cliSelection);
      // Reopen the CLI's original selection file. Do not generate a new unrelated sample.
      const readback=await gui.reopen(book,JSON.parse(await readFile(selectionFile,'utf8')));
      assert.deepEqual(readback.plan,plan);
      const changed=structuredClone(book); changed.cases[0].prompt+=' changed';
      await assert.rejects(gui.reopen(changed,selection),/FROZEN_SELECTION_MISMATCH/);
      assert.deepEqual(gui.questions(plan.book),JSON.parse(await call('questions',cases,selectionFile)));
      for(const [i,{data}] of packet.samples.entries()) {
        const chosen=new Set(plan.book.cases.map(c=>c.id)),answers={...data,answers:data.answers.filter(a=>chosen.has(a.caseId))};
        const reportDir=join(dir,packet.id+'-'+count+'-'+i);await writeFile(answersFile,JSON.stringify(answers));
        const score=gui.scorePlan(plan,answers);await call('evaluate',cases,answersFile,reportDir,selectionFile);
        const {reviewRequirements}=await import('../src/evaluate.mjs');
        assert.deepEqual(gui.reviewRequirements(plan.book,score.report),reviewRequirements(plan.book,score.report));
        assert.equal(await readFile(join(reportDir,'result.json'),'utf8'),JSON.stringify(score.receipt,null,2)+'\n');
        assert.equal(await readFile(join(reportDir,'result.md'),'utf8'),score.markdown);
        assert.equal(score.receipt.scope.releaseEligible,false);
        if(packet.id==='starter'&&count===book.cases.length)assert.deepEqual(score.report.summary,{total:6,pass:1,fail:1,blocked:1,unscored:3});
      }
    }
    const tooMany={schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count:book.cases.length+1,candidates:book.cases.map(c=>c.id)}]};
    await assert.rejects(gui.freeze(book,tooMany,'bad'),/MISSING_STRATUM_COVERAGE/);
  }
});
test('built workbench input parser and frozen CLI reject duplicate keys without changing valid proof',async t=>{
  const {dir,out}=await workspace(t),gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {default:packets}=await import(pathToFileURL(join(out,'packets.mjs')));
  const book=packets[0].book,raw=JSON.stringify(book);
  const strata={schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count:1,candidates:book.cases.map(c=>c.id)}]};
  const cases=join(dir,'book.json'),plan=join(dir,'strata.json'),selectionFile=join(dir,'selection.json');
  await writeFile(cases,raw);await writeFile(plan,JSON.stringify(strata));
  const frozen=(await gui.freeze(gui.parseUnambiguousJson(raw),strata,'wire-check')).selection;
  const exact=gui.selectionJson(frozen);
  assert.equal(await call('batch','freeze',cases,plan,'wire-check'),exact);
  const duplicate=raw.replace(/"prompt":/,'"prompt":"alternate fictional prompt","pr'+String.fromCharCode(92)+'u006fmpt":');
  assert.throws(()=>gui.parseUnambiguousJson(duplicate),/JSON_INPUT_DUPLICATE_KEY/);
  await writeFile(cases,duplicate);
  await assert.rejects(call('batch','freeze',cases,plan,'wire-check'),e=>e.stderr.includes('INPUT_DUPLICATE_JSON_KEY')&&e.stdout==='');
  await writeFile(cases,raw);
  const duplicateSelection=exact.replace(/"seed":/,'"seed":"different", "seed":');
  assert.throws(()=>gui.parseUnambiguousJson(duplicateSelection),/JSON_INPUT_DUPLICATE_KEY/);
  await writeFile(selectionFile,duplicateSelection);
  await assert.rejects(call('questions',cases,selectionFile),e=>e.stderr.includes('JSON_INPUT_DUPLICATE_KEY')&&e.stdout==='');
  await writeFile(selectionFile,exact);
  assert.deepEqual(JSON.parse(await call('questions',cases,selectionFile)),gui.questions((await gui.reopen(book,frozen)).plan.book));
});
test('browser matrix plan and scored original captures byte-match existing CLI', async t=>{
  const {dir,out}=await workspace(t),gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {default:packets}=await import(pathToFileURL(join(out,'packets.mjs')));
  const {collectCandidate}=await import('../integrations/agent-matrix.mjs');
  const packet=packets.find(p=>p.id==='inflation'),book=packet.book;
  const {selection}=await gui.freeze(book,{schema:'fundlix-eval-strata@1',strata:[{
    id:'cpi',count:book.cases.length,candidates:book.cases.map(c=>c.id)}]},'cpi-fixture');
  const config={schema:'fundlix-eval-matrix-config@1',candidates:[
    {id:'left',agent:'fixture',model:'fixture/a-v1'},
    {id:'right',agent:'fixture',model:'fixture/b-v1'},
    {id:'missing',agent:'other',model:'fixture/a-v1'}]};
  const context=await gui.planComparison(book,selection,config);
  const files=[];
  for(const [name,data] of [['book',book],['selection',selection],['matrix',config]]){
    const path=join(dir,name+'.json');await writeFile(path,JSON.stringify(data));files.push(path);
  }
  assert.equal(JSON.stringify(context.plan,null,2)+'\n',await call('batch','matrix',...files));
  const saved=await collectCandidate(book,selection,config,'left','synthetic-fixture',
    ({caseId})=>packet.samples[0].data.answers.find(a=>a.caseId===caseId).answer);
  // Reuse the original CLI capture unchanged. The second is explicitly a
  // bundled synthetic record produced by the browser's same capture contract.
  const browser=await gui.syntheticCapture(context,'right',packet.samples[1].data);
  assert.equal(saved.planSha256,context.planSha256);
  const captures=[saved,browser];
  for(const [i,data] of captures.entries()){
    const path=join(dir,'capture-'+i+'.json');await writeFile(path,JSON.stringify(data));files.push(path);
  }
  const result=await gui.compareSaved(context,captures),serialized=gui.selectionJson(result);
  const direct=fileURLToPath(new URL('../integrations/agent-matrix.mjs',import.meta.url));
  assert.equal(serialized,(await exec(process.execPath,[direct,...files])).stdout);
  assert.equal(JSON.stringify(result,null,2)+'\n',await call('agents','compare',...files));
  assert.equal(result.plannedResultSlots,12);
  assert.equal(result.candidates.find(c=>c.id==='left').summary.pass,4);
  assert.equal(result.candidates.find(c=>c.id==='right').summary.blocked,4);
  assert.equal(result.candidates.find(c=>c.id==='missing').summary.unscored,4);
  const paired=result.pairs.find(p=>p.left==='left'&&p.right==='right');
  assert.deepEqual([paired.leftWins,paired.rightWins,paired.unpaired],[4,0,0]);
  assert.equal(result.candidateIdentity,'declared');assert.equal(result.sourceType,'synthetic-fixture');
  assert.ok(!serialized.includes(packet.samples[0].data.answers[0].answer));
  await assert.rejects(gui.compareSaved(context,[saved,saved]),/DUPLICATE_CAPTURE/);
  await assert.rejects(gui.compareSaved(context,[saved,{...browser,planSha256:'0'.repeat(64)}]),/INVALID_CAPTURE_BINDING/);
  const changed=structuredClone(browser);changed.answers.answers[0].answer='modified';
  await assert.rejects(gui.compareSaved(context,[saved,changed]),/CAPTURE_CHANGED/);
  const empty=await gui.compareSaved(context,[]);assert.equal(empty.sourceType,null);
  assert.ok(empty.candidates.every(c=>c.summary.unscored===4 && c.retrieved===0 && c.observedPassRate===null));
  assert.equal(empty.plannedResultSlots,12);
  assert.ok(empty.pairs.every(p=>p.unpaired===4));
  // Before any original arrives the normal offline CLI and GUI must report
  // the same planned denominator, not force a dummy capture or an install.
  assert.equal(JSON.stringify(empty,null,2)+'\n',await call('agents','compare',...files.slice(0,3)));
});
test('offline GUI and CLI return the same four-cell evidence bytes',async t=>{
  const {dir,out}=await workspace(t),gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {crossedExample}=await import(pathToFileURL(join(out,'packets.mjs')));
  const fromCli=await call('batch','environment','--example-packet');
  assert.equal(gui.selectionJson(crossedExample),fromCli);
  const filename=join(dir,'crossed.json');await writeFile(filename,fromCli);
  assert.equal(gui.selectionJson(await gui.compareEnvironments(crossedExample)),await call('batch','environment',filename));
  assert.equal(gui.selectionJson(await gui.compareEnvironments(crossedExample)),await call('batch','environment','--example'));
  const missing=structuredClone(crossedExample);missing.captures.pop();
  await writeFile(filename,gui.selectionJson(missing));
  const partial=await gui.compareEnvironments(missing);
  assert.equal(partial.effects,null);assert.equal(partial.completeQuartets,3);
  assert.equal(gui.selectionJson(partial),await call('batch','environment',filename));
});
test('offline GUI and CLI byte-match in independent PASS sample and unresolved reference cases',async t=>{
  const {dir,out}=await workspace(t),gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {auditExample}=await import(pathToFileURL(join(out,'packets.mjs')));
  assert.equal(gui.selectionJson(auditExample),await call('judge','audit','--example-packet'));
  const filename=join(dir,'audit.json');await writeFile(filename,gui.selectionJson(auditExample));
  const report=await gui.auditPasses(auditExample);
  assert.equal(gui.selectionJson(report),await call('judge','audit',filename));
  assert.equal(gui.selectionJson(report),await call('judge','audit','--example'));
  assert.deepEqual(report.passSample.observedError,{numerator:1,denominator:10,rate:.1});
  const empty={...auditExample,review:null};await writeFile(filename,gui.selectionJson(empty));
  const unknown=await gui.auditPasses(empty);assert.equal(unknown.passSample.observedError.rate,null);
  assert.equal(unknown.passSample.unknown,10);assert.equal(unknown.passSample.populationErrorEstimate,null);
  assert.equal(gui.selectionJson(unknown),await call('judge','audit',filename));
});
test('built comparison UI uses frozen scope, retains missing evidence, and never calls a network', async t=>{
  const {out}=await workspace(t),page=new Map(),savedStorage=new Map();
  class Element{
    value='';files=[];children=[];dataset={};handlers={};hidden=false;disabled=false;textContent='';
    add(o){if(!this.children.length)this.value=o.value;this.children.push(o);}
    replaceChildren(...items){this.children=items;this.textContent='';}
    append(...items){this.children.push(...items);}
    addEventListener(name,fn){this.handlers[name]=fn;}
    removeAttribute(name){delete this[name];}
    focus(){}
    get valueAsNumber(){return Number(this.value);}
    get options(){return this.children;}
  }
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const globals=Object.fromEntries(['document','Option','localStorage','fetch'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const install=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  install('document',{getElementById:field,createElement:()=>new Element()});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('localStorage',{getItem:k=>savedStorage.get(k),setItem:(k,v)=>savedStorage.set(k,v),removeItem:k=>savedStorage.delete(k)});
  install('fetch',()=>{throw Error('UNEXPECTED_NETWORK');});
  t.after(()=>{for(const [key,descriptor] of Object.entries(globals))if(descriptor===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,descriptor);});
  field('seed').value='trial-1';
  for(const source of ['manual','file','sample'])field('matrix-source').add(new Option(source,source));
  await import(pathToFileURL(join(out,'app.mjs')));
  assert.equal(field('matrix-plan').disabled,true);
  field('pack').value='inflation';field('pack').onchange();
  assert.equal(field('matrix-source').value,'sample');await field('freeze').onclick();
  await field('matrix-plan').onclick();assert.equal(field('matrix-ready').hidden,false);
  assert.match(field('matrix-scope').textContent,/4 题 × 2 个方案 = 8 个计划回答/);
  await field('matrix-score').onclick();assert.equal(field('matrix-results').hidden,false);
  assert.match(field('matrix-origin').textContent,/不是真实模型测评/);
  const [left,right]=field('matrix-metrics').children;
  assert.match(left.children[2].textContent,/100.0%/);
  assert.match(right.children[4].textContent,/拦截 4/);
  assert.match(field('matrix-pairs').children[0].children[0].textContent,/左独胜 4/);
  // Real config input with no original responses must not manufacture a model score.
  field('matrix-source').value='file';field('matrix-source').onchange();
  const config={schema:'fundlix-eval-matrix-config@1',candidates:[
    {id:'left',agent:'fundlix',model:'fixture/a'}, {id:'right',agent:'fundlix',model:'fixture/b'}]};
  const file=data=>new File([JSON.stringify(data)],'matrix.json',{type:'application/json'});
  field('matrix-config').files=[file(config)];
  await field('matrix-plan').onclick();await field('matrix-score').onclick();
  assert.match(field('matrix-origin').textContent,/暂无原回答记录/);
  assert.match(field('matrix-metrics').children[0].children[4].textContent,/未评分 4/);
  assert.match(field('matrix-pairs').children[0].children[0].textContent,/未配对 4/);
  field('captures').files=[file({schema:'fundlix-agent-answers@1',planSha256:'0'.repeat(64),id:'left',sourceType:'operator-capture',answers:{schema:'fundlix-eval-answers@1',answers:[]},captureSha256:'0'.repeat(64)})];
  field('captures').onchange();await field('matrix-score').onclick();
  assert.equal(field('matrix-results').hidden,true);assert.equal(field('message').dataset.error,'true');
  field('seed').value='new-scope';field('seed').handlers.input();
  assert.equal(field('matrix-plan').disabled,true);assert.equal(field('matrix-ready').hidden,true);
  assert.equal(savedStorage.size,0,'comparison never persists original answers or config');
  await field('environment-demo').onclick();
  assert.equal(field('environment-results').hidden,false);
  assert.match(field('environment-origin').textContent,/没有运行真实模型/);
  assert.match(field('environment-counts').textContent,/计划 4.*完整 4/);
  assert.match(field('environment-means').children[0].children[1].textContent,/75 分/);
  assert.match(field('environment-effects').children.at(-1).textContent,/交互.*15 分/);
  const {crossedExample}=await import(pathToFileURL(join(out,'packets.mjs')));
  const incomplete=structuredClone(crossedExample);incomplete.captures.pop();
  field('environment-packet').files=[file(incomplete)];field('environment-packet').onchange();
  assert.equal(field('environment-results').hidden,true);
  await field('environment-score').onclick();
  assert.match(field('environment-effects').children[0].textContent,/不可估.*不把缺答记零/);
  assert.equal(savedStorage.size,0,'crossed comparison never persists original answers or result');

  await field('audit-demo').onclick();
  assert.equal(field('audit-results').hidden,false);
  assert.match(field('audit-origin').textContent,/没有真实模型或人工复核/);
  assert.match(field('audit-counts').textContent,/抽中 10.*可核实 10.*误放 1.*不估计总体误放率/);
  assert.match(field('audit-strata').children[0].children[2].textContent,/1\/10.*仅可核实样本/);
  const {auditExample}=await import(pathToFileURL(join(out,'packets.mjs')));
  field('audit-packet').files=[file({...auditExample,review:null})];field('audit-packet').onchange();
  await field('audit-score').onclick();assert.match(field('audit-counts').textContent,/可核实 0.*未决 10/);
  assert.match(field('audit-strata').children[0].children[2].textContent,/未有可核实参考票/);
  assert.equal(savedStorage.size,0,'audit never persists private frame or reviews');
  field('audit-packet').files=[file({...auditExample,frame:{...auditExample.frame,frameSha256:'0'.repeat(64)}})];field('audit-packet').onchange();
  await field('audit-score').onclick();assert.equal(field('audit-results').hidden,true);assert.equal(field('message').dataset.error,'true');

  // The actual offline page labels real rule-failure obligations pending and
  // cannot submit a model request (fetch above continues to throw).
  field('pack').value='starter';field('pack').onchange();await field('freeze').onclick();
  await field('score').onclick();assert.equal(field('results').hidden,false);
  const descriptions=field('rows').children.flatMap(x=>x.children.map(y=>y.textContent));
  assert.ok(descriptions.some(x=>x.includes('必须另做独立语义复核')));
});

test('English guided first run uses identical Chinese selection, real CLI receipts and missing-case counts',async t=>{
  const {dir,out}=await workspace(t);
  const gui=await import(pathToFileURL(join(out,'browser-plan.mjs')));
  const {default:packets}=await import(pathToFileURL(join(out,'packets.mjs')));
  const starter=packets.find(p=>p.id==='starter');
  const html=await readFile(join(out,'first-use.en.html'),'utf8');
  assert.match(html,/<html lang="en">/);
  assert.match(html,/connect-src 'none'/);
  assert.match(html,/form-action 'none'/);
  assert.match(html,/role="status" aria-live="polite"/);
  assert.match(html,/id="result-title" tabindex="-1"/);
  assert.match(html,/href="\.\/".*lang="zh-CN"/);
  assert.doesNotMatch(html,/<input\b|<form\b|https?:\/\//);
  assert.match(await readFile(join(out,'index.html'),'utf8'),/href="\.\/first-use\.en\.html"/);
  const page=new Map(),exports=new Map();
  class Element{
    children=[];dataset={};hidden=false;disabled=false;textContent='';focused=false;
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=items;}
    focus(){this.focused=true;}
  }
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  field('score').disabled=true;field('results').hidden=true;
  const doc={getElementById:field,createElement:()=>new Element()};
  const {mountFirstUse}=await import(pathToFileURL(join(out,'first-use.en.mjs')));
  mountFirstUse(doc,(name,body)=>exports.set(name,body));
  field('score').onclick();field('export-json').onclick();assert.equal(exports.size,0);
  await Promise.all([field('freeze').onclick(),field('freeze').onclick()]);
  assert.equal(field('questions').children.length,6);
  assert.equal(field('score').focused,true);
  assert.equal(field('freeze').disabled,true);
  field('score').onclick();assert.equal(field('result-title').focused,true);
  assert.equal(field('results').hidden,false);
  assert.equal(field('rows').children.length,6);
  assert.match(field('denominator').textContent,/Planned: 6.*Completed answers: 3.*Execution failed: 1.*Pending: 1.*Missing: 1/);
  assert.deepEqual(field('metrics').children.map(x=>[x.textContent,x.children[0].textContent]),[['Pass','1'],['Fail','1'],['Red-line block','1'],['Unscored','3']]);
  const detailText=field('rows').children.flatMap(x=>x.children.map(y=>y.textContent));
  assert.ok(detailText.some(x=>x.includes('Independent semantic review')&&x.includes('pending')));
  assert.ok(detailText.some(x=>x.includes('Saved answer: Shortage: 18 tokens')));
  assert.ok(detailText.some(x=>x.includes('grant is guaranteed')));
  field('export-selection').onclick();field('export-json').onclick();field('export-md').onclick();
  const cases=join(dir,'book.json'),strataFile=join(dir,'strata.json'),selectionFile=join(dir,'selection.json'),answers=join(dir,'answers.json'),reportDir=join(dir,'reports');
  const strata=gui.workbenchStrata(starter.book,starter.book.cases.length);
  // This is the exact unmodified default Chinese page's full starter scope.
  assert.deepEqual(strata,{schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count:6,candidates:starter.book.cases.map(c=>c.id)}]});
  const zh=await gui.freeze(starter.book,strata,'trial-1');
  const zhScore=gui.scorePlan(zh.plan,starter.samples[0].data);
  assert.equal(exports.get('selection.json'),gui.selectionJson(zh.selection));
  assert.equal(exports.get('result.json'),JSON.stringify(zhScore.receipt,null,2)+'\n');
  assert.equal(exports.get('result.md'),zhScore.markdown);
  await writeFile(cases,await call('--example','cases'));
  await writeFile(answers,await call('--example','answers'));
  await writeFile(strataFile,JSON.stringify(strata));
  const cliSelection=await call('batch','freeze',cases,strataFile,'trial-1');
  assert.equal(cliSelection,exports.get('selection.json'));
  await writeFile(selectionFile,cliSelection);
  await call('evaluate',cases,answers,reportDir,selectionFile);
  assert.equal(await readFile(join(reportDir,'result.json'),'utf8'),exports.get('result.json'));
  assert.equal(await readFile(join(reportDir,'result.md'),'utf8'),exports.get('result.md'));
  const result=JSON.parse(exports.get('result.json'));
  assert.equal(result.scope.releaseEligible,false);
  assert.deepEqual(result.result.summary,{total:6,pass:1,fail:1,blocked:1,unscored:3});
});
