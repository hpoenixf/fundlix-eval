import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { createServer, request as nodeRequest } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, realpathSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { operatorHandler } from '../workbench/operator/handler.mjs';
import { nodeOperator } from '../workbench/operator/node-http.mjs';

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
  const expected={id:'sample',label:'Fixture only',checkout:repo,planDir,requestSha256:hash(request),allowOriginalEvidence:true};
  const ctrl=new AbortController(),admissions=[],operations=[];let admit=false,evidencePermitted=true;
  const authorize=(request,op)=>request.headers.get('x-fixture-auth')==='allowed'&&(!op.id||op.id==='sample')&&(op.operation!=='evidence'||evidencePermitted);
  const submit=(admission,work)=>{if(!admit)return false;admissions.push({action:admission.action,maxAttempts:admission.maxAttempts});
    const p=work();operations.push(p.catch(()=>{}));assert.throws(work,/DUPLICATE_ADMISSION/);return true;};
  const handler=operatorHandler({targets:[expected],authorize,submit,signal:ctrl.signal});
  let mount;
  const server=createServer((req,res)=>mount(req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{ctrl.abort();server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port,url=origin+'/operator/',headers={'x-fixture-auth':'allowed'},target=url+'api/targets/sample';
  mount=nodeOperator(handler,{origin});
  const get=async()=>{const r=await fetch(target,{headers});assert.equal(r.status,200);return r.json();};
  const post=async(action,pin,extra={},overrides={})=>fetch(target,{method:'POST',headers:{...headers,'content-type':'application/json',origin,...overrides},body:JSON.stringify({action,pin,...extra})});
  assert.equal((await fetch(url)).status,403);
  const html=await fetch(url,{headers});assert.equal(html.status,200);assert.match(await html.text(),/从冻结到原始回执/);assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal((await fetch(url+'app.mjs',{headers})).status,200);
  assert.deepEqual(await (await fetch(url+'api/targets',{headers})).json(),{targets:[{id:'sample',label:'Fixture only'}]});
  const initial=await get();assert.equal(initial.view.schema,'fundlix-eval-candidate-unfrozen@1');assert.equal(existsSync(join(home,'.fundlix-eval')),false);
  assert.equal((await post('freeze',hash(request),{checkout:'/no/such/path'})).status,400);
  assert.equal((await post('freeze',hash(request),{extra:'x'.repeat(1500)})).status,400);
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
  // Hold an already produced GET response until a later action/read has
  // completed. No sleep and no fake state: the origin actually served it.
  let delayedRead;
  const holdRead=(path='./api/targets/sample')=>{
    let arrived,release;
    const captured=new Promise(resolve=>{arrived=resolve;});
    const wait=new Promise(resolve=>{release=resolve;});
    delayedRead={arrived,wait,path};return {captured,release};
  };
  globalThis.fetch=(input,init={})=>{
    if(typeof input==='string'&&input.startsWith('./')){
      const response=saved.fetch(new URL(input,url),{...init,headers:{...headers,...init.headers,...(init.method==='POST'?{origin}:{})}});
      if(delayedRead&&input===delayedRead.path&&!init.method){
        const delayed=delayedRead;delayedRead=null;
        return response.then(async value=>{delayed.arrived();await delayed.wait;return value;});
      }
      return response;
    }
    return saved.fetch(input,init);
  };
  t.after(()=>{pagehide?.();for(const [key,value] of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
  await import('../workbench/operator/app.mjs');
  assert.equal(field('freeze').hidden,false);assert.equal(field('run').hidden,true);
  const stale=holdRead(),staleRequest=field('refresh').onclick();await stale.captured;
  await field('freeze').onclick();
  stale.release();await staleRequest; // old "unfrozen" response arrives after new freeze
  assert.equal(field('run').hidden,false);
  const {view}=await get();assert.equal(view.slots.length,10);assert.ok(view.slots.every(row=>row.state==='not-started'));
  assert.equal(field('run').hidden,false);assert.equal(field('first').disabled,true);
  assert.match(field('scope').textContent,new RegExp(view.frozenSha256));
  // A slow valid read is useful even while a newer read is still pending.
  // Reversing completion order must discard only the genuinely older result.
  const older=holdRead(),olderRequest=field('refresh').onclick();await older.captured;
  const newer=holdRead(),newerRequest=field('refresh').onclick();await newer.captured;
  const beforeRows=field('rows').children;
  older.release();await olderRequest;
  assert.notStrictEqual(field('rows').children,beforeRows,'earlier valid response must not starve');
  newer.release();await newerRequest;
  const outOfOrder=holdRead(),outOfOrderRequest=field('refresh').onclick();await outOfOrder.captured;
  const freshest=holdRead(),freshestRequest=field('refresh').onclick();await freshest.captured;
  freshest.release();await freshestRequest;const latestRows=field('rows').children;
  outOfOrder.release();await outOfOrderRequest;
  assert.strictEqual(field('rows').children,latestRows,'late older response cannot overwrite already applied newer view');

  // CLI consumes the exact directory just created by the browser.
  const env={PATH:process.env.PATH,HOME:home},cli=from('../bin/fundlix-eval.mjs');
  const viaCLI=(mode,...flags)=>spawnSync(process.execPath,[cli,'candidate',mode,repo,planDir,...flags],{env,encoding:'utf8'});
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
  assert.equal(field('first').disabled,false);await field('first').onclick();
  await until(async()=>{const v=await get();return !v.working&&v.view.slots[0].state==='scored'&&v;});
  const score=await get();assert.equal(score.view.slots[0].verdict,'pass');assert.equal(count().length,1);
  assert.equal(score.view.slots[0].evidence.points,1);
  assert.equal(score.view.slots[0].evidence.answerSha256,hash('Remaining: 285 tokens。'));
  assert.deepEqual(admissions,[{action:'first',maxAttempts:1}]);assert.deepEqual(JSON.parse(viaCLI('inspect').stdout),score.view);
  await field('refresh').onclick();
  assert.equal(field('rows').children.length,10);assert.match(field('rows').children[0].children[1].textContent,/原 Run ID/);
  const scoredCase=score.view.slots[0].caseId,evidencePath='./api/targets/sample/evidence/'+scoredCase,evidenceUrl=new URL(evidencePath,url);
  const withoutEnrollment=operatorHandler({targets:[{...expected,allowOriginalEvidence:false}],authorize});
  assert.equal((await withoutEnrollment(new Request(evidenceUrl,{headers}))).status,404);
  assert.equal((await fetch(evidenceUrl)).status,403);
  evidencePermitted=false;
  assert.equal((await fetch(evidenceUrl,{headers})).status,404);
  evidencePermitted=true;
  const original=await fetch(evidenceUrl,{headers});assert.equal(original.status,200,await original.clone().text());
  assert.equal(original.headers.get('cache-control'),'no-store');
  const evidence=await original.json(),originalCli=viaCLI('evidence',scoredCase);
  assert.equal(originalCli.status,0,originalCli.stderr);assert.deepEqual(JSON.parse(originalCli.stdout),evidence);
  assert.equal(evidence.answer,'Remaining: 285 tokens。');assert.equal(evidence.runId,score.view.slots[0].runId);
  assert.equal(hash(evidence.question),evidence.promptSha256);assert.equal(hash(evidence.answer),evidence.answerSha256);
  assert.doesNotMatch(JSON.stringify(evidence),/synthetic-fixture-only|projectId|checkout/);
  const evidenceButton=field('rows').children[0].children.at(-1);assert.equal(evidenceButton.textContent,'查看已核实问答');
  await evidenceButton.onclick();assert.equal(field('original-evidence').hidden,false);
  assert.equal(field('original-evidence').children.find(el=>el.textContent===evidence.answer).textContent,evidence.answer);
  // A stale original reply from a previously authorized view cannot reopen
  // the panel when access to that exact target has been revoked.
  const held=holdRead(evidencePath),opening=evidenceButton.onclick();await held.captured;
  evidencePermitted=false;await field('refresh').onclick();assert.equal(field('original-evidence').hidden,true);
  held.release();await opening;assert.equal(field('original-evidence').hidden,true);assert.equal(field('original-evidence').children.length,0);
  evidencePermitted=true;await field('refresh').onclick();
  const untouchedCase=score.view.slots[1].caseId;
  assert.equal((await fetch(target+'/evidence/'+untouchedCase,{headers})).status,409);
  assert.equal(viaCLI('evidence',untouchedCase).status,2);
  assert.equal(count().length,1);
  // Reconcile against the original bound bytes, not a remembered GUI answer.
  await field('rows').children[0].children.at(-1).onclick();
  assert.equal(field('original-evidence').hidden,false);
  const reportPath=join(run,'batch','reports',scoredCase+'.report.json'),reportBytes=readFileSync(reportPath);
  writeFileSync(reportPath,'tampered fictional report');
  await field('refresh').onclick();
  assert.equal(field('original-evidence').hidden,true);
  assert.equal((await fetch(evidenceUrl,{headers})).status,409);
  assert.equal(viaCLI('evidence',scoredCase).status,2);assert.equal(count().length,1);
  writeFileSync(reportPath,reportBytes);await field('refresh').onclick();
  assert.equal((await fetch(evidenceUrl,{headers})).status,200);
  field('confirm').checked=true;field('confirm').onchange();assert.equal(field('next').disabled,false);
  await field('next').onclick();await until(()=>count().length===2);
  const during=await get();assert.equal(during.working,true);assert.equal(during.view.slots[1].state,'send-unknown');
  // Shared writer excludes direct CLI execution while GUI has a live slot.
  const competing=viaCLI('status');assert.equal(competing.status,2);assert.match(competing.stderr,/CANDIDATE_WRITER_BUSY/);
  ctrl.abort();await Promise.all(operations);
  const after=await get();assert.equal(after.view.slots[1].state,'send-unknown');
  assert.equal((await fetch(target+'/evidence/'+after.view.slots[1].caseId,{headers})).status,409);
  assert.equal(after.view.summary.retrieved,1);assert.equal(count().length,2);assert.equal(existsSync(run+'.writer'),false);
  for(let i=0;i<3;i++){await field('refresh').onclick();assert.equal((await get()).view.slots[1].runId,after.view.slots[1].runId);}
  assert.match(field('rows').children[1].children[0].textContent,/发送未知 · 不重发/);
  assert.deepEqual(JSON.parse(viaCLI('inspect').stdout),after.view);assert.equal(count().length,2);
  assert.ok(!JSON.stringify(after).includes('synthetic-fixture-only'));assert.ok(!JSON.stringify(after).includes('Remaining: 285'));
  assert.deepEqual(admissions,[{action:'first',maxAttempts:1},{action:'next',maxAttempts:1}]);
  // Simulate page teardown while a real response is pending. Once the page
  // hides, the late result must not attempt any DOM write or start a new GET.
  const late=holdRead(),lateRequest=field('refresh').onclick();await late.captured;
  pagehide();delete globalThis.document;late.release();await lateRequest;
});

test('standard Node mount uses configured public origin and refuses spoofed paths or forwarded origin',async t=>{
  assert.throws(()=>nodeOperator(()=>new Response(),{origin:'http://public.invalid'}),/INVALID_OPERATOR_ORIGIN/);
  assert.throws(()=>nodeOperator(()=>new Response(),{origin:'https://eval.example.invalid/other'}),/INVALID_OPERATOR_ORIGIN/);
  const seen=[],mount=nodeOperator((request,principal)=>{
    seen.push({principal,url:request.url,host:request.headers.get('host'),forwarded:request.headers.get('x-forwarded-host'),
      cookie:request.headers.get('cookie')});
    if(request.url.endsWith('fail'))throw Error('not-for-parent secret child stderr');
    return new Response('{}',{headers:{'content-type':'application/json'}});
  },{origin:'https://eval.example.invalid'});
  const server=createServer((req,res)=>mount(req,res,{fixtureIdentity:'owner'}));server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const call=path=>new Promise((resolve,reject)=>{
    const req=nodeRequest({hostname:'127.0.0.1',port:server.address().port,path,
      headers:{host:'evil.invalid','x-forwarded-host':'evil.invalid','cookie':'fixture=owner'}},res=>{
      let data='';res.setEncoding('utf8');res.on('data',chunk=>data+=chunk);res.on('end',()=>resolve({status:res.statusCode,data}));
    });req.on('error',reject);req.end();
  });
  assert.equal((await call('/operator/api/targets')).status,200);
  assert.deepEqual(seen,[{principal:{fixtureIdentity:'owner'},url:'https://eval.example.invalid/operator/api/targets',host:'eval.example.invalid',forwarded:null,cookie:'fixture=owner'}]);
  for(const path of ['http://evil.invalid/operator/','/operator/../operator/api/targets','/operator/%2e%2e/operator/','/operator//api/targets','/operator/?path=/private','//evil.invalid/operator/']){
    assert.equal((await call(path)).status,404,path);
  }
  assert.equal(seen.length,1);
  const failed=await call('/operator/fail');
  assert.deepEqual(failed,{status:500,data:JSON.stringify({error:'OPERATOR_REQUEST_FAILED'})});
});

test('operator page can leave during its very first target read without mutating a disposed DOM',async t=>{
  const saved=Object.fromEntries(['document','window','Option','fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  const install=(key,value)=>Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  t.after(()=>{for(const [key,description] of Object.entries(saved))if(description===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,description);});
  const elements=new Map(),field=id=>{if(!elements.has(id))elements.set(id,{});return elements.get(id);};
  let hide,readStarted,answer;
  const started=new Promise(resolve=>{readStarted=resolve;});
  const gate=new Promise(resolve=>{answer=resolve;});
  install('document',{getElementById:field});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')hide=fn;}});
  install('fetch',()=>{readStarted();return gate;});
  const loading=import('../workbench/operator/app.mjs?initial-disposal');
  await started;
  assert.equal(typeof hide,'function');
  hide();delete globalThis.document;
  answer(new Response(JSON.stringify({targets:[{id:'fixture',label:'Owner'}]})));
  await loading;
});

test('operator target switch during initial read keeps exactly one serial periodic poll',async t=>{
  const keys=['document','window','Option','fetch','setTimeout','clearTimeout'];
  const saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  const install=(key,value)=>Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  t.after(()=>{for(const [key,description] of Object.entries(saved))if(description===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,description);});
  const elements=new Map(),field=id=>{if(!elements.has(id))elements.set(id,{value:'',dataset:{},add(option){if(!this.value)this.value=option.value;}});return elements.get(id);};
  const timers=new Map();let serial=0,hide,initialStarted,releaseInitial,pollStarted,releasePoll,holdPoll=false;
  const initial=new Promise(resolve=>{initialStarted=resolve;});
  const initialRead=new Promise(resolve=>{releaseInitial=resolve;});
  const pollReady=new Promise(resolve=>{pollStarted=resolve;});
  const pollRead=new Promise(resolve=>{releasePoll=resolve;});
  const visible=id=>new Response(JSON.stringify({view:{schema:'fundlix-eval-candidate-unfrozen@1',candidateSha:id,version:'fixture',requestSha256:'a'.repeat(64)},working:false,dispatchAvailable:false}));
  install('document',{getElementById:field});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')hide=fn;}});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('setTimeout',(fn,ms)=>{assert.equal(ms,3000);const id=++serial;timers.set(id,fn);return id;});
  install('clearTimeout',id=>timers.delete(id));
  install('fetch',path=>{
    if(path==='./api/targets')return Promise.resolve(new Response(JSON.stringify({targets:[{id:'a',label:'A'},{id:'b',label:'B'}]})));
    if(path.endsWith('/a')){initialStarted();return initialRead;}
    if(path.endsWith('/b')&&holdPoll){pollStarted();return pollRead;}
    assert.match(path,/\/b$/);return Promise.resolve(visible('b'));
  });
  const loading=import('../workbench/operator/app.mjs?initial-switch');
  await initial;
  field('target').value='b';field('target').onchange();
  releaseInitial(visible('a'));await loading;
  await field('refresh').onclick();
  assert.match(field('scope').textContent,/候选 b/);
  assert.equal(timers.size,1,'switching while initial read is in flight must retain a poll');
  const [id,run]=timers.entries().next().value;timers.delete(id);holdPoll=true;
  const running=run();await pollReady;
  assert.equal(timers.size,0,'next automatic poll waits for current one');
  releasePoll(visible('b'));await running;
  assert.equal(timers.size,1);hide();assert.equal(timers.size,0);
});
