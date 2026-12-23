import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, realpathSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { operatorHandler } from '../workbench/operator/handler.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const from=name=>fileURLToPath(new URL(name,import.meta.url));
async function until(fn){for(let i=0;i<200;i++){const r=await fn();if(r)return r;await delay(25);}throw Error('fixture timeout');}
test('operator browser and CLI share the native freeze, run ledger, scoring and interruption',
 {skip:process.platform==='win32',timeout:30000},async t=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'eval-operator-web-'));
  const repo=join(dir,'repo'),planDir=join(dir,'request'),home=join(dir,'home');
  for(const path of [repo,planDir,home,join(repo,'src'),join(repo,'scripts')])mkdirSync(path);
  const oldHome=process.env.HOME,oldKey=process.env.ETF_OPENAI_API_KEY;
  process.env.HOME=home;process.env.ETF_OPENAI_API_KEY='synthetic-fixture-only';
  t.after(()=>{if(oldHome===undefined)delete process.env.HOME;else process.env.HOME=oldHome;if(oldKey===undefined)delete process.env.ETF_OPENAI_API_KEY;else process.env.ETF_OPENAI_API_KEY=oldKey;rmSync(dir,{recursive:true,force:true});});
  // Use the real Eval prepare adapter for the frozen casebook. This native
  // host CLI/planner fixture has no network paths and never sees a real key.
  writeFileSync(join(repo,'scripts/release-preflight-plan.mjs'),`
    import {readFileSync,copyFileSync} from 'node:fs';
    import {join} from 'node:path';
    import {prepare} from ${JSON.stringify(new URL('../src/prepare-cli-smoke.mjs',import.meta.url).href)};
    const [action,...args]=process.argv.slice(2),bank=args[3];
    if(action==='build'){
      const book=JSON.parse(readFileSync(bank,'utf8'));
      console.log(JSON.stringify({schema:'fundlix-release-preflight-plan@2',cases:book.cases.map(c=>({caseId:c.id}))}));
    }else if(action==='prepare-native'){
      const [,, , ,plan,batch,prefix]=args;
      await prepare(batch,prefix,undefined,'2');
      copyFileSync(bank,join(batch,'release-casebook.json'));
    }else throw Error('Unexpected planner command');
  `);
  writeFileSync(join(repo,'src/research-cli.mjs'),`
    import {mkdirSync,writeFileSync,readFileSync,appendFileSync} from 'node:fs';
    import {join} from 'node:path';
    import {createHash} from 'node:crypto';
    const args=process.argv.slice(2),[group,op]=args,arg=name=>args[args.indexOf(name)+1];
    const project=arg('--project'),runId=arg('--run');
    if(group==='project'&&op==='init'){
      const config={gateway:{model:'gpt-6.3-astra'},limits:{model:1,maxRounds:1}};
      mkdirSync(project);
      writeFileSync(join(project,'project.json'),JSON.stringify({config}));
      console.log(JSON.stringify({config}));
    }else if(op==='submit')console.log(JSON.stringify({runId}));
    else if(op==='work'){
      appendFileSync(join(project,'work-count'),runId+'\\n');
      if(readFileSync(join(project,'work-count'),'utf8').trim().split('\\n').length>1)await new Promise(r=>setTimeout(r,30000));
      console.log(JSON.stringify({output:{runId,status:'completed'}}));
    }else if(op==='report'){
      const batch=arg('--eval-batch'),task=JSON.parse(readFileSync(join(batch,'tasks.json'))).tasks.find(t=>t.runId===runId);
      const r=JSON.parse(readFileSync(${JSON.stringify(from('../examples/native/lantern.report.json'))},'utf8'));
      const text='Remaining: 285 tokens。';
      r.runId=runId;Object.assign(r.publication.receipt,{runId,rootId:runId});
      r.publication.content.text=text;Object.assign(r.answer,{text,sha256:createHash('sha256').update(text).digest('hex'),bytes:Buffer.byteLength(text)});
      writeFileSync(join(batch,task.reportFile),JSON.stringify(r));
      console.log(JSON.stringify(r));
    }else throw Error('Unexpected native command');
  `);
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:home}}).trim();
  git('init','-q');git('add','src','scripts');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture');
  const candidateSha=git('rev-parse','HEAD'),version='9.0.3',request=JSON.stringify({candidateSha,version});
  writeFileSync(join(planDir,'request.json'),request);writeFileSync(join(planDir,'changes.json'),'[]');
  const expected={id:'sample',label:'Fixture only',checkout:repo,planDir,requestSha256:hash(request)};
  const ctrl=new AbortController(),admissions=[],operations=[];let admit=false;
  const authorize=(request,op)=>request.headers.get('x-fixture-auth')==='allowed'&&(!op.id||op.id==='sample');
  const submit=(admission,work)=>{if(!admit)return false;admissions.push({action:admission.action,maxAttempts:admission.maxAttempts});
    const p=work();operations.push(p.catch(()=>{}));assert.throws(work,/DUPLICATE_ADMISSION/);return true;};
  const handler=operatorHandler({targets:[expected],authorize,submit,signal:ctrl.signal});
  const server=createServer(async(req,res)=>{
    const url='http://'+req.headers.host+req.url;
    try{const options={method:req.method,headers:req.headers,...(req.method==='POST'?{body:req,duplex:'half'}:{})};
      const result=await handler(new Request(url,options));res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));}
    catch{res.writeHead(500).end();}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{ctrl.abort();server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port,url=origin+'/operator/',headers={'x-fixture-auth':'allowed'},target=url+'api/targets/sample';
  const get=async()=>{const r=await fetch(target,{headers});assert.equal(r.status,200);return r.json();};
  const post=async(action,pin,extra={},overrides={})=>fetch(target,{method:'POST',headers:{...headers,'content-type':'application/json',origin,...overrides},body:JSON.stringify({action,pin,...extra})});
  assert.equal((await fetch(url)).status,403);
  const html=await fetch(url,{headers});assert.equal(html.status,200);assert.match(await html.text(),/从冻结到原始回执/);assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal((await fetch(url+'app.mjs',{headers})).status,200);
  assert.deepEqual(await (await fetch(url+'api/targets',{headers})).json(),{targets:[{id:'sample',label:'Fixture only'}]});
  const initial=await get();assert.equal(initial.view.schema,'fundlix-eval-candidate-unfrozen@1');assert.equal(existsSync(join(home,'.fundlix-eval')),false);
  assert.equal((await post('freeze',hash(request),{checkout:'/no/such/path'})).status,400);
  assert.equal((await post('freeze',hash(request),{},{origin:'https://other.invalid'})).status,403);
  assert.equal((await post('freeze','0'.repeat(64))).status,409);
  // Execute the shipped browser event handlers through the real loopback HTTP
  // service using a deterministic DOM adapter (not a screenshot/Chrome test).
  const page=new Map();
  class Element {
    children=[];dataset={};value='';hidden=false;disabled=false;checked=false;textContent='';
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=items;}
    add(option){this.children.push(option);if(!this.value)this.value=option.value;}
  }
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const saved={document:globalThis.document,window:globalThis.window,Option:globalThis.Option,fetch:globalThis.fetch};
  let pagehide;
  globalThis.document={getElementById:field,createElement:()=>new Element()};
  globalThis.window={addEventListener:(event,fn)=>{if(event==='pagehide')pagehide=fn;}};
  globalThis.Option=class{constructor(text,value){this.text=text;this.value=value;}};
  globalThis.fetch=(input,init={})=>{
    if(typeof input==='string'&&input.startsWith('./'))return saved.fetch(new URL(input,url),{...init,
      headers:{...headers,...init.headers,...(init.method==='POST'?{origin}:{})}});
    return saved.fetch(input,init);
  };
  t.after(()=>{pagehide?.();for(const [key,value] of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
  await import('../workbench/operator/app.mjs');
  assert.equal(field('freeze').hidden,false);assert.equal(field('run').hidden,true);
  await field('freeze').onclick();
  const {view}=await get();assert.equal(view.slots.length,10);assert.ok(view.slots.every(row=>row.state==='not-started'));
  assert.equal(field('run').hidden,false);assert.equal(field('first').disabled,true);
  assert.match(field('scope').textContent,new RegExp(view.frozenSha256));
  // CLI consumes the exact directory just created by the browser.
  const env={PATH:process.env.PATH,HOME:home},cli=from('../bin/fundlix-eval.mjs');
  const viaCLI=(mode)=>spawnSync(process.execPath,[cli,'candidate',mode,repo,planDir],{env,encoding:'utf8'});
  const inspect=viaCLI('inspect');assert.equal(inspect.status,0,inspect.stderr);assert.deepEqual(JSON.parse(inspect.stdout),view);
  const run=join(home,'.fundlix-eval',version),project=join(run,'project'),count=()=>readFileSync(join(project,'work-count'),'utf8').trim().split('\n');
  // Absent / rejected budget admission never invokes the native worker.
  const readOnly=operatorHandler({targets:[expected],authorize});
  const locked=new Request(target,{method:'POST',headers:{...headers,'content-type':'application/json',origin},
    body:JSON.stringify({action:'first',pin:view.frozenSha256})});
  assert.equal((await readOnly(locked)).status,403);
  assert.equal((await post('first',view.frozenSha256)).status,403);
  assert.equal(existsSync(join(project,'work-count')),false);
  assert.deepEqual((await get()).view,view);
  admit=true;
  field('confirm').checked=true;field('confirm').onchange();
  assert.equal(field('first').disabled,false);field('first').onclick();
  await until(async()=>{const v=await get();return !v.working&&v.view.slots[0].state==='scored'&&v;});
  const score=await get();assert.equal(score.view.slots[0].verdict,'pass');assert.equal(count().length,1);
  assert.equal(score.view.slots[0].evidence.points,1);
  assert.equal(score.view.slots[0].evidence.answerSha256,hash('Remaining: 285 tokens。'));
  assert.deepEqual(admissions,[{action:'first',maxAttempts:1}]);assert.deepEqual(JSON.parse(viaCLI('inspect').stdout),score.view);
  await field('refresh').onclick();
  assert.equal(field('rows').children.length,10);assert.match(field('rows').children[0].children[1].textContent,/原 Run ID/);
  field('confirm').checked=true;field('confirm').onchange();assert.equal(field('next').disabled,false);
  field('next').onclick();await until(()=>count().length===2);
  const during=await get();assert.equal(during.working,true);assert.equal(during.view.slots[1].state,'send-unknown');
  // Shared writer excludes direct CLI execution while GUI has a live slot.
  const competing=viaCLI('status');assert.equal(competing.status,2);assert.match(competing.stderr,/CANDIDATE_WRITER_BUSY/);
  ctrl.abort();await Promise.all(operations);
  const after=await get();assert.equal(after.view.slots[1].state,'send-unknown');
  assert.equal(after.view.summary.retrieved,1);assert.equal(count().length,2);assert.equal(existsSync(run+'.writer'),false);
  for(let i=0;i<3;i++){await field('refresh').onclick();assert.equal((await get()).view.slots[1].runId,after.view.slots[1].runId);}
  assert.match(field('rows').children[1].children[0].textContent,/发送未知 · 不重发/);
  assert.deepEqual(JSON.parse(viaCLI('inspect').stdout),after.view);assert.equal(count().length,2);
  assert.ok(!JSON.stringify(after).includes('synthetic-fixture-only'));assert.ok(!JSON.stringify(after).includes('Remaining: 285'));
  assert.deepEqual(admissions,[{action:'first',maxAttempts:1},{action:'next',maxAttempts:1}]);
});
