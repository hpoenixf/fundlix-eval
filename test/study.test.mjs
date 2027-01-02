import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync as exec } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import {
  mkdtempSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  rmSync,
  existsSync,
  readdirSync
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main as study, schedule, sharedStudyReservation, ordinaryStudyExposure } from '../integrations/study.mjs';
import {prepareReviewWorkflow,runReviewPhase,ordinaryReviewExposure} from '../advisory/review-workflow.mjs';
import { operatorHandler } from '../workbench/operator/handler.mjs';
import { nodeOperator } from '../workbench/operator/node-http.mjs';
const entry = fileURLToPath(new URL('../integrations/study.mjs', import.meta.url));
function fixture(t, roles = ['terra'],prepared=true,statePath) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'model-study-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'checkout'),
    state = statePath??join(dir, 'state');
  mkdirSync(repo);
  mkdirSync(join(repo, 'src'));
  copyFileSync(
    new URL('./fixtures/study-cli.fixture', import.meta.url),
    join(repo, 'src/research-cli.mjs')
  );
  copyFileSync(
    new URL('../examples/native/lantern.report.json', import.meta.url),
    join(repo, 'original.json')
  );
  const git = (...args) => exec('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q');
  git('add', 'src/research-cli.mjs', 'original.json');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture'
  );
  const sha = git('rev-parse', 'HEAD');
  const run = (args, live = false) =>
    JSON.parse(
      exec(process.execPath, [entry, ...args], {
        cwd: dir,
        stdio: 'pipe',
        encoding: 'utf8',
        env: {
          HOME: dir,
          PATH: process.env.PATH,
          ...(live ? { ETF_OPENAI_API_KEY: 'test-only-credential' } : {})
        }
      })
    );
  const freeze = () => run(['freeze', state, repo, sha, ...roles]);
  const pin = prepared?freeze().studySha256:null;
  const call = (op, ...extra) => run([op, state, pin, ...extra]);
  const live = (op) => run([op, state, pin, repo, '--live'], true);
  const set = (name, role = 'terra') => writeFileSync(join(state, role, 'behavior'), name);
  const count = (role = 'terra') => {
    const f = join(state, role, 'calls');
    return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').length : 0;
  };
  return { repo, state, call, live, set, count, freeze, pin, run,sha };
}
const reject = (f, msg) =>
  assert.throws(
    f,
    (e) => e.status === 2 && e.stderr.includes(msg) && !e.stderr.includes('test-only-credential')
  );
test('counterbalance two or three explicitly selected routes', () => {
  for (const roles of [['terra'], ['terra', 'luna'], ['terra', 'luna', 'astra']]) {
    const order = schedule(roles);
    assert.equal(order.length, 30);
    for (const [i, r] of roles.entries())
      assert.equal(order.filter((o) => o[i] === r).length, 30 / roles.length);
    if (roles.length === 3) assert.equal(new Set(order.map((x) => x.join())).size, 6);
  }
  for (const input of [[], ['terra', 'terra'], ['unknown'], ['constructor']])
    assert.throws(() => schedule(input));
});
test('one same-Run capture per role, single final period tolerance and no retry after failure', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  assert.equal(x.call('status').terra.planned, 30);
  x.set('fail', 'luna');
  reject(() => x.call('first', x.repo), 'USAGE');
  reject(() => x.call('first', x.repo, '--live'), 'CLI_API_KEY_ENV_REQUIRED');
  assert.equal(x.count(), 0);
  const one = x.live('first');
  assert.equal(one.terra.passed, 1);
  assert.equal(one.luna.retrieved, 1);
  assert.equal(one.luna.passed, 0);
  assert.deepEqual(x.live('first'), one);
  assert.equal(x.count(), 1);
  assert.equal(x.count('luna'), 1);
  const pair = x.call('pair', 'terra', 'luna');
  assert.equal(pair.byGroup.lookup.leftWins, 1);
  assert.equal(pair.left.summary.missing, 29);
  assert.equal(pair.right.summary.accuracy, 0);
  assert.doesNotMatch(JSON.stringify(pair), /test-only-credential|107 USDm|not-for-parent/);
  const next = x.live('next');
  assert.equal(next.luna.submitted, 2);
  assert.equal(next.terra.submitted, 1);
});
test('recover an interrupted original without a key or another work call', (t) => {
  const x = fixture(t);
  x.set('missing');
  const one = x.live('first');
  assert.equal(one.terra.pending, 1);
  assert.equal(one.terra.retrieved, 0);
  assert.equal(x.call('report', 'terra').summary.planned, 30);
  x.set('pass');
  const fixed = x.call('recover', x.repo);
  assert.equal(fixed.terra.passed, 1);
  assert.deepEqual(x.call('recover', x.repo), fixed);
  assert.equal(x.count(), 1);
  assert.equal(x.call('report', 'terra').rows[0].latencyMs, null);
});
test('a lost work response still permits a verified original, without inventing usage', (t) => {
  const x = fixture(t);
  x.set('lost');
  const r = x.live('first').terra;
  assert.equal(r.retrieved, 1);
  assert.equal(r.observedRequests, 0);
  assert.equal(x.count(), 1);
  assert.equal(x.call('report', 'terra').observed.modelRevisionSha256, null);
});
test('reject stale inputs before the next call and detect score replacement', (t) => {
  const x = fixture(t);
  reject(x.freeze, 'STUDY_COMMAND_FAILED');
  reject(() => x.run(['status', x.state, '0'.repeat(64)]), 'WRONG_STUDY');
  x.live('first');
  for (const [name, message] of [
    ['sales.txt', 'QUESTION_CHANGED'],
    ['terra.plan.json', 'PROJECT_CHANGED'],
    ['terra/project.json', 'PROJECT_CHANGED'],
    ['terra-sales.score', 'SNAPSHOT_CHANGED']
  ]) {
    const f = join(x.state, name),
      bytes = readFileSync(f);
    writeFileSync(
      f,
      name === 'sales.txt'
        ? 'changed'
        : name.endsWith('score')
          ? JSON.stringify({ ...JSON.parse(bytes), submitted: false })
          : '{}'
    );
    reject(() => x.live('next'), message);
    writeFileSync(f, bytes);
  }
  writeFileSync(join(x.repo, 'extra'), 'unreviewed');
  reject(() => x.live('next'), 'CHECKOUT_CHANGED');
  assert.equal(x.count(), 1);
});
test('wrong run, altered answer, and route substitution never yield a pass', (t) => {
  for (const [name, reason] of [
    ['wrong-run', 'WRONG_REPORT'],
    ['invalid', 'REPORT_ANSWER_INTEGRITY'],
    ['mismatch', 'WIRE_MISMATCH']
  ]) {
    const x = fixture(t);
    x.set(name);
    reject(() => x.live('first'), reason);
    assert.equal(x.count(), 1);
    assert.equal(x.call('status').terra.passed, 0);
    x.set('pass');
    assert.equal(x.call('recover', x.repo).terra.retrieved, 0);
  }
});
test('failed terminal answer stays in denominator and is never replaced', (t) => {
  const x = fixture(t);
  x.set('failed');
  const first = x.live('first').terra;
  assert.equal(first.submitted, 1);
  assert.equal(first.retrieved, 0);
  const report = x.call('report', 'terra');
  assert.equal(report.summary.failed, 1);
  assert.equal(report.summary.missing, 29);
  assert.equal(report.summary.accuracy, 0);
  x.set('pass');
  assert.equal(x.live('first').terra.retrieved, 0);
  assert.equal(x.count(), 1);
});

test('adapter-pending failures never seal a terminal snapshot or replay work', (t) => {
  const x = fixture(t);
  x.set('unknown');
  assert.equal(x.live('first').terra.pending, 1);
  assert.equal(x.call('recover', x.repo).terra.pending, 1);
  assert.equal(x.call('report', 'terra').summary.failed, 0);
  assert.equal(x.call('report', 'terra').summary.missing, 30);
  assert.equal(existsSync(join(x.state, 'terra-sales.score')), false);
  assert.equal(existsSync(join(x.state, 'terra-sales.report.json')), false);
  x.set('pass');
  assert.equal(x.call('recover', x.repo).terra.passed, 1);
  assert.equal(x.count(), 1);
});

test('recovery checks an unscored local original against a fresh same-Run report', (t) => {
  const x = fixture(t);
  x.live('first');
  // Crash after publishing the original but before the score became durable.
  const score = join(x.state, 'terra-sales.score');
  rmSync(score);
  x.set('fail');
  reject(() => x.call('recover', x.repo), 'READBACK_CHANGED');
  assert.equal(existsSync(score), false);
  assert.equal(x.call('status').terra.pending, 1);
  x.set('pass');
  assert.equal(x.call('recover', x.repo).terra.passed, 1);
  assert.equal(x.count(), 1);
});

test('an unavailable report leaves its row pending while later runs recover', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  x.set('missing');
  x.set('missing', 'luna');
  x.live('first');
  x.live('next');
  x.set('unavailable');
  x.set('pass', 'luna');
  reject(() => x.call('recover', x.repo), 'READBACK_UNAVAILABLE');
  const partial = x.call('status');
  assert.equal(partial.terra.pending, 1);
  assert.equal(partial.luna.passed, 1);
  x.set('pass');
  assert.equal(x.call('recover', x.repo).terra.passed, 1);
  assert.equal(x.count(), 1);
  assert.equal(x.count('luna'), 1);
});

test('reservation-only interruption preserves other scores and never resubmits the slot', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  x.live('first');
  const file = (name) => join(x.state, 'luna-sales.' + name);
  for (const name of ['manifest', 'submitted', 'work', 'usage', 'report.json', 'score'])
    rmSync(file(name));
  const status = x.call('status');
  assert.equal(status.terra.passed, 1);
  assert.equal(status.luna.pending, 1);
  assert.equal(status.luna.submitted, 0);
  assert.deepEqual(x.call('recover', x.repo), status);
  assert.deepEqual(x.live('first'), status);
  assert.equal(x.count('luna'), 1);
  assert.equal(x.call('report', 'luna').summary.missing, 30);
  writeFileSync(file('work'), readFileSync(file('reserved')));
  reject(() => x.call('status'), 'RESERVATION_CHANGED');
});

test('a missing manifest cannot hide a later work or score marker', (t) => {
  const x = fixture(t);
  x.live('first');
  rmSync(join(x.state, 'terra-sales.manifest'));
  reject(() => x.call('recover', x.repo), 'RESERVATION_CHANGED');
  assert.equal(x.count(), 1);
});

test('local viewer isolates requested arms and keeps missing rows without embedding originals', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  const view = fileURLToPath(new URL('../analysis/local-view.mjs', import.meta.url));
  function html(pin = x.pin) {
    return exec(process.execPath, [view, x.state, pin, 'luna', 'terra'], {
      stdio: 'pipe',
      encoding: 'utf8',
      env: { HOME: x.state, PATH: process.env.PATH }
    });
  }
  const extract = (page) => {
    const head = page.split('</head>')[0];
    assert.match(head, /<title>Fundlix Eval · 本地横评<\/title>/);
    assert.match(head, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(head, /name="description"|rel="canonical"|terra|luna|fundlix\.net/i);
    const visible = page.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
    assert.match(visible, /仅供本地复核/);
    assert.doesNotMatch(visible, /Fundlix 通过 15\/30 题|OpenCode 通过 19\/30 题/);
    assert.doesNotMatch(
      page,
      /107 USDm|test-only-credential|runId|reportSha256|answerSha256|\.report\.json/
    );
    assert.ok(!page.includes(x.state));
    const { studies } = JSON.parse(page.match(/id="data">([\s\S]*?)<\/script>/)[1]);
    assert.deepEqual(Object.keys(studies), ['local']);
    assert.deepEqual(Object.keys(studies.local.series), ['luna', 'terra']);
    return studies.local.series;
  };
  const empty = extract(html());
  assert.ok(empty.luna.every((r) => r.verdict === 'unscored'));
  assert.equal(empty.terra.length, 30);
  x.set('fail', 'luna');
  x.live('first');
  const partial = extract(html());
  assert.equal(partial.luna[0].verdict, 'fail');
  assert.equal(partial.terra[0].verdict, 'pass');
  assert.equal(partial.terra.filter((r) => r.status === 'missing').length, 29);
  assert.equal(x.count(), 1);
  assert.equal(x.count('luna'), 1);
  reject(() => html('0'.repeat(64)), 'WRONG_STUDY');
});

test('operator view reads the existing two-model study and original pending Run without dispatch', async t=>{
  const x=fixture(t,['terra','luna']);
  const tree=()=>readdirSync(x.state,{recursive:true}).sort();
  const firstView=x.call('inspect'),prior=tree();
  assert.equal(firstView.schema,'fundlix-study-view@1');
  assert.equal(firstView.slots.length,60);assert.ok(firstView.slots.every(s=>s.state==='not-started'));
  assert.deepEqual(firstView.summary,x.call('status'));
  const initial=firstView.slots[0];x.set('missing');
  x.live('first');const pending=x.call('inspect');
  assert.equal(pending.slots[0].state,'send-unknown');
  assert.equal(pending.slots[0].runId,initial.runId);
  assert.equal(pending.summary.terra.pending,1);
  const before=tree();assert.ok(before.length>prior.length);
  const options={targets:[{id:'study-sample',kind:'study',label:'Fixture Study',directory:x.state,studySha256:x.pin,allowOriginalEvidence:true}],
    authorize:(req,op)=>req.headers.get('x-fixture-auth')==='allowed'&&(!op.id||op.id==='study-sample')};
  const handle=operatorHandler(options),url='http://localhost/operator/api/targets/study-sample';
  assert.equal((await handle(new Request(url))).status,403);
  const get=async()=>{const r=await handle(new Request(url,{headers:{'x-fixture-auth':'allowed'}}));assert.equal(r.status,200);return r.json();};
  const result=await get();
  assert.equal(result.dispatchAvailable,false);
  assert.deepEqual(result.view,pending);
  assert.deepEqual(await study(['inspect',x.state,x.pin]),pending);
  for(let i=0;i<3;i++)assert.equal((await get()).view.slots[0].runId,initial.runId);
  assert.deepEqual(tree(),before);assert.equal(x.count(),1);assert.equal(x.count('luna'),0);
  assert.doesNotMatch(JSON.stringify(result),/test-only-credential|107 USDm|not-for-parent|checkout/);
  x.set('pass');x.call('recover',x.repo);
  const recovered=(await get()).view;
  assert.equal(recovered.slots[0].runId,initial.runId);
  assert.equal(recovered.slots[0].state,'scored');
  assert.equal(recovered.slots[0].verdict,'pass');
  assert.match(recovered.slots[0].evidence.answerSha256,/^[a-f0-9]{64}$/);
  assert.equal(x.count(),1);
  x.live('first');
  const paired=(await get()).view;
  const originalPair=x.call('pair','terra','luna');
  assert.equal(paired.pairs[0].state,'comparable');
  const originalRow=paired.slots[0],originalUrl=url+'/evidence/terra/'+originalRow.caseId;
  const original=await handle(new Request(originalUrl,{headers:{'x-fixture-auth':'allowed'}}));
  assert.equal(original.status,200,await original.clone().text());
  const answer=await original.json();assert.deepEqual(answer,x.call('evidence','terra',originalRow.caseId));
  assert.equal(answer.runId,originalRow.runId);assert.equal(answer.answerSha256,originalRow.evidence.answerSha256);
  assert.match(answer.answer,/107 USDm/);
  assert.deepEqual(answer.fields,{value:true,basis:true,references:true});
  assert.equal(answer.points,null);assert.equal(answer.maximum,null);
  assert.equal((await handle(new Request(originalUrl))).status,403);
  assert.equal((await handle(new Request(url+'/evidence/terra/unknown',{headers:{'x-fixture-auth':'allowed'}}))).status,409);
  assert.deepEqual(paired.pairs[0].byGroup,originalPair.byGroup);
  assert.equal(paired.pairs[0].unverifiedControls,originalPair.unverifiedControls);
  assert.equal(x.count(),1);assert.equal(x.count('luna'),1);
  assert.doesNotMatch(JSON.stringify(paired),/107 USDm|not-for-parent/);
  // Actual private browser branch, via its authenticated handler. No provider
  // or separate history is available from this read projection.
  const page=new Map();
  class Element {children=[];dataset={};value='';textContent='';hidden=false;disabled=false;
    append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
    add(option){this.children.push(option);if(!this.value)this.value=option.value;}}
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const globals=Object.fromEntries(['document','window','Option','fetch'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const install=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  let pagehide;
  install('document',{getElementById:field,createElement:()=>new Element()});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')pagehide=fn;}});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('fetch',(input,init)=>handle(new Request(new URL(input,'http://localhost/operator/'),{...init,headers:{'x-fixture-auth':'allowed'}})));
  t.after(()=>{pagehide?.();for(const [key,descriptor] of Object.entries(globals))if(descriptor===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,descriptor);});
  await import('../workbench/operator/app.mjs');
  assert.equal(field('execute-controls').hidden,true);
  assert.equal(field('metrics').children.length,2);
  assert.equal(field('rows').children.length,60);
  assert.match(field('study-pairs').children[1].textContent,/terra vs luna/);
  assert.equal(field('study-pairs').hidden,false);
  const originalButton=field('rows').children[0].children.at(-1);
  assert.equal(originalButton.textContent,'查看已核实问答');
  await originalButton.onclick();
  assert.equal(field('original-evidence').hidden,false);
  assert.ok(field('original-evidence').children.some(el=>el.textContent===answer.answer));
  field('original-evidence').children.at(-1).onclick();
  assert.equal(field('original-evidence').hidden,true);
  const originalScorePath=join(x.state,'terra-'+originalRow.caseId+'.score'),savedScore=readFileSync(originalScorePath);
  const corrupt=JSON.parse(savedScore);corrupt.usageSha256='0'.repeat(64);writeFileSync(originalScorePath,JSON.stringify(corrupt));
  assert.equal((await handle(new Request(originalUrl,{headers:{'x-fixture-auth':'allowed'}}))).status,409);
  reject(()=>x.call('evidence','terra',originalRow.caseId),'SNAPSHOT_CHANGED');
  writeFileSync(originalScorePath,savedScore);
  const bad=operatorHandler({...options,targets:[{...options.targets[0],studySha256:'0'.repeat(64)}]});
  assert.equal((await bad(new Request(url,{headers:{'x-fixture-auth':'allowed'}}))).status,409);
  reject(()=>x.call('inspect','extra'),'USAGE');
});

test('authorized Study GUI freezes, runs and recovers through the same native writer', {skip:process.platform==='win32',timeout:30000},async t=>{
  const x=fixture(t,['terra','luna'],false),controller=new AbortController(),admissions=[],inProgress=[],rejections=[];
  const originalKey=process.env.ETF_OPENAI_API_KEY;process.env.ETF_OPENAI_API_KEY='test-only-credential';
  t.after(()=>{if(originalKey===undefined)delete process.env.ETF_OPENAI_API_KEY;else process.env.ETF_OPENAI_API_KEY=originalKey;});
  let admit=false,registered;
  const authorize=(request,op)=>request.headers.get('x-fixture-auth')==='allowed'&&(!op.id||op.id==='study-new');
  const submit=(meta,perform)=>{
    if(!admit)return false;
    admissions.push({action:meta.action,kind:meta.kind,maxAttempts:meta.maxAttempts});
    inProgress.push(perform().catch(error=>{rejections.push({message:error.message,stderr:error.stderr,cmd:error.cmd});}));return true;
  };
  const target={id:'study-new',label:'Fixture new Study',kind:'study',directory:x.state,checkout:x.repo,commit:x.sha,roles:['terra','luna']};
  const recordStudyPin=receipt=>{registered=receipt.studySha256;return true;};
  let handler=operatorHandler({targets:[target],authorize,submit,signal:controller.signal,recordStudyPin});
  let mount;
  const server=createServer((req,res)=>mount(req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{controller.abort();server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port, url=origin+'/operator/api/targets/study-new',headers={'x-fixture-auth':'allowed'};
  mount=nodeOperator(request=>handler(request),{origin});
  const get=async()=>{const r=await fetch(url,{headers});assert.equal(r.status,200,await r.clone().text());return r.json();};
  const post=(action,pin)=>fetch(url,{method:'POST',headers:{...headers,'content-type':'application/json',origin},body:JSON.stringify({action,pin})});
  const until=async fn=>{for(let i=0;i<200;i++){const value=await fn();if(value)return value;await delay(25);}throw Error('fixture timeout');};
  const preview=(await get()).view;assert.equal(preview.schema,'fundlix-study-unfrozen@1');
  assert.equal(preview.planned,60);assert.equal(existsSync(x.state),false);
  const cliPreview=x.run(['preview',x.state,x.repo,x.sha,'terra','luna']);assert.deepEqual(cliPreview,preview);
  assert.equal((await post('freeze','0'.repeat(64))).status,409);
  const page=new Map();
  class Element {children=[];dataset={};value='';textContent='';hidden=false;disabled=false;checked=false;
    append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
    add(option){this.children.push(option);if(!this.value)this.value=option.value;}}
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const globals=Object.fromEntries(['document','window','Option','fetch'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const install=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  let pagehide;
  install('document',{getElementById:field,createElement:()=>new Element()});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')pagehide=fn;}});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('fetch',(input,init={})=>typeof input==='string'&&input.startsWith('./')?globals.fetch.value(new URL(input,origin+'/operator/'),{...init,headers:{...headers,...init.headers,...(init.method==='POST'?{origin}:{})}}):globals.fetch.value(input,init));
  t.after(()=>{pagehide?.();for(const [key,descriptor] of Object.entries(globals))if(descriptor===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,descriptor);});
  await import('../workbench/operator/app.mjs?study-runtime');
  assert.equal(field('freeze').hidden,false);await field('freeze').onclick();
  const initial=(await get()).view;assert.equal(initial.studySha256,registered);
  const same=()=>x.run(['inspect',x.state,registered]);
  assert.deepEqual(initial,same());assert.equal(initial.slots.length,60);
  x.set('wait');
  assert.equal((await post('first',registered)).status,403);
  assert.equal(x.count(),0);
  admit=true;
  // This HTTP POST returns accepted while the original native child is still
  // blocked in fictional work. The actual same Run remains readable.
  field('confirm').checked=true;field('confirm').onchange();assert.equal(field('first').disabled,false);
  await field('first').onclick();
  await until(()=>existsSync(join(x.state,'terra','work-pid')));
  const workerPid=Number(readFileSync(join(x.state,'terra','work-pid'),'utf8'));
  const running=await get();assert.equal(running.working,true);
  assert.equal(running.view.slots[0].state,'send-unknown');
  assert.equal(running.view.slots[0].runId,initial.slots[0].runId);
  reject(()=>x.run(['next',x.state,registered,x.repo,'--live'],true),'STUDY_WRITER_BUSY');
  controller.abort();await Promise.all(inProgress);
  const stopped=await get();assert.equal(stopped.view.slots[0].state,'send-unknown');
  assert.equal(x.count(),1);assert.equal(existsSync(x.state+'.writer'),false);assert.throws(()=>process.kill(workerPid,0),{code:'ESRCH'});
  assert.deepEqual(stopped.view,same());
  // Reconnect the same enrolled Study after a supervisor stop. Its durable
  // host pin is reused; no new directory or first request is generated.
  handler=operatorHandler({targets:[{...target,studySha256:registered}],authorize,submit});
  x.set('pass');
  await field('refresh').onclick();assert.equal(field('recover').disabled,false);
  await field('recover').onclick();
  const recovered=await until(async()=>{const s=await get();return !s.working&&s.view.slots[0].state==='scored'&&s.view;});
  assert.equal(recovered.slots[0].runId,initial.slots[0].runId);
  assert.equal(recovered.slots[0].verdict,'pass');assert.equal(x.count(),1);
  await field('refresh').onclick();field('confirm').checked=true;field('confirm').onchange();
  await field('first').onclick();
  const paired=await until(async()=>{const s=await get();return !s.working&&s.view.slots[1].state==='scored'&&s.view;});
  assert.equal(x.count(),1);assert.equal(x.count('luna'),1);
  assert.deepEqual(paired,same());
  assert.deepEqual(admissions,[{action:'first',kind:'study',maxAttempts:2},{action:'recover',kind:'study',maxAttempts:0},{action:'first',kind:'study',maxAttempts:1}]);
  assert.doesNotMatch(JSON.stringify(paired),/test-only-credential|107 USDm|not-for-parent/);
  x.set('submit-error','luna');x.set('submit-error','terra');
  assert.equal((await post('next',registered)).status,202);
  const failed=await until(async()=>{const s=await get();return !s.working&&s.lastError&&s;});
  assert.equal(failed.lastError,'CANDIDATE_COMMAND_FAILED');
  assert.deepEqual(rejections.at(-1),{message:'CANDIDATE_COMMAND_FAILED',stderr:undefined,cmd:undefined});
  assert.doesNotMatch(JSON.stringify(rejections),/not-for-parent|test-only-credential/);
  assert.equal(x.count(),1);assert.equal(x.count('luna'),1);
});

test('failed independent study pin registration preserves a recoverable frozen receipt without another freeze', async t=>{
  const x=fixture(t,['terra'],false);
  let retainedPin;
  const handle=operatorHandler({targets:[{id:'unregistered',label:'Fixture',kind:'study',directory:x.state,checkout:x.repo,commit:x.sha,roles:['terra']}],
    authorize:()=>true,recordStudyPin:receipt=>{retainedPin=receipt.studySha256;return false;}});
  const url='http://localhost/operator/api/targets/unregistered';
  const initial=await (await handle(new Request(url))).json();
  const post=()=>handle(new Request(url,{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},
    body:JSON.stringify({action:'freeze',pin:initial.view.requestSha256})}));
  const response=await post();assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{error:'STUDY_PIN_REGISTRATION_FAILED',receipt:{studySha256:retainedPin}});
  const saved=readFileSync(join(x.state,'study.json'));
  const same=x.run(['inspect',x.state,retainedPin]);assert.equal(same.slots.length,30);
  assert.equal((await post()).status,409);
  assert.deepEqual(readFileSync(join(x.state,'study.json')),saved);
  assert.equal(x.count(),0);
});

test('existing study budget preview prices only verified usage and keeps unknown work separate',async t=>{
  const x=fixture(t,['terra','luna']),policyPath=join(x.state,'fixture-budget.json');
  const tariff=model=>({model,sourceSha256:'a'.repeat(64),shortMaxInputTokens:1000,
    short:{inputMicrosPerMillion:1000000,outputMicrosPerMillion:2000000},long:{inputMicrosPerMillion:2000000,outputMicrosPerMillion:3000000}});
  writeFileSync(policyPath,JSON.stringify({schema:'fundlix-eval-ordinary-budget@1',ordinaryPlanMicrosUsd:3000000,totalCapMicrosUsd:5000000,releaseReservedMicrosUsd:2000000,
    tariffs:[tariff('gpt-6.1-terra'),tariff('gpt-6-luna')]}));
  x.set('lost','luna');x.live('first');
  const before=readdirSync(x.state,{recursive:true}).sort();
  const view=x.call('budget-preview',policyPath);
  assert.equal(view.dailySpendVerified,false);assert.equal(view.executionAdmission,false);
  assert.equal(view.ordinaryLimitMicrosUsd,3000000);assert.equal(view.releaseReservedMicrosUsd,2000000);
  // Fixture input=300, output=10, uncached input=$1/M, output=$2/M.
  assert.deepEqual(view.models[0],{role:'terra',model:'gpt-6.1-terra',planned:30,observed:1,unknown:0,untouched:29,notStarted:0,priceSourceSha256:'a'.repeat(64),estimatedObservedMicrosUsd:320});
  assert.equal(view.models[1].observed,0);assert.equal(view.models[1].unknown,1);
  assert.equal(view.models[1].estimatedObservedMicrosUsd,null);
  assert.match(view.policySha256,/^[a-f0-9]{64}$/);
  const cliView=x.call('inspect','--budget-policy',policyPath);
  assert.deepEqual(cliView.budget,view);
  const token='fictional-host-context',handle=operatorHandler({
    targets:[{id:'price-study',kind:'study',label:'Study',directory:x.state,studySha256:x.pin,budgetPolicyFile:policyPath}],
    authorize:req=>req.headers.get('x-fixture-auth')===token
  });
  let mount;const server=createServer((req,res)=>mount(req,res));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port,url=origin+'/operator/api/targets/price-study';
  mount=nodeOperator(handle,{origin});
  const headers={'x-fixture-auth':token};
  assert.equal((await fetch(url)).status,403);
  const get=async()=>{const r=await fetch(url,{headers});assert.equal(r.status,200);return r.json();};
  const gui=await get();assert.equal(gui.dispatchAvailable,false);assert.deepEqual(gui.view,cliView);
  assert.doesNotMatch(JSON.stringify(gui),/fixture-budget.json|test-only-credential|107 USDm/);
  const page=new Map();
  class Element {children=[];dataset={};value='';textContent='';hidden=false;disabled=false;
    append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
    add(option){if(!this.value)this.value=option.value;}}
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const globals=Object.fromEntries(['document','window','Option','fetch'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const install=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  let pagehide;
  install('document',{getElementById:field,createElement:()=>new Element()});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')pagehide=fn;}});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('fetch',(input,init={})=>typeof input==='string'&&input.startsWith('./')?
    globals.fetch.value(new URL(input,origin+'/operator/'),{...init,headers:{...headers,...init.headers}}):globals.fetch.value(input,init));
  t.after(()=>{pagehide?.();for(const [key,descriptor] of Object.entries(globals))if(descriptor===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,descriptor);});
  await import('../workbench/operator/app.mjs?budget-preview');
  assert.equal(field('budget').hidden,false);
  const display=()=>field('budget').children.map(e=>e.textContent).join(' ');
  assert.match(display(),/gpt-6.1-terra：\$0.000320/);
  assert.match(display(),/gpt-6-luna：暂无可核实费用/);
  assert.match(display(),/不是当日账单，也不是执行许可/);
  const priceBytes=readFileSync(policyPath);
  writeFileSync(policyPath,'invalid fixture');
  await field('refresh').onclick();
  assert.match(display(),/费用策略暂不可读/);
  const unavailable=await get();assert.equal(unavailable.view.budget.schema,'fundlix-study-budget-unavailable@1');
  assert.deepEqual(unavailable.view.slots,gui.view.slots);
  writeFileSync(policyPath,priceBytes);
  assert.deepEqual(x.call('budget-preview',policyPath),view);
  assert.deepEqual(readdirSync(x.state,{recursive:true}).sort(),before);
  assert.equal(x.count(),1);assert.equal(x.count('luna'),1);
});

// New explicit profile: native project config is really frozen, but the
// amount gate is not faked by a permissive supervisor or a CLI live flag.
test('bounded Study prepare is identical across CLI and GUI and cannot dispatch before amount admission',async t=>{
  const x=fixture(t,['terra','luna'],false),profileFile=join(dirname(x.state),'request-profile.json');
  const profile={schema:'fundlix-study-single-response@1',maxOutputTokens:1024};
  const put=value=>writeFileSync(profileFile,JSON.stringify(value));
  put(profile);
  const preview=()=>x.run(['preview',x.state,x.repo,x.sha,'terra','luna','--request-profile',profileFile]);
  const initial=preview();assert.equal(initial.planned,60);
  assert.deepEqual(initial.requestProfile,{...profile,maxModelRequests:1,amountAdmission:'unavailable'});
  assert.equal(existsSync(x.state),false);
  put({...profile,maxOutputTokens:0});
  reject(preview,'INVALID_STUDY_REQUEST_PROFILE');
  put(profile);
  let pin,submitted=0;
  const target={id:'bounded-study',kind:'study',label:'Bounded Study',directory:x.state,checkout:x.repo,commit:x.sha,roles:['terra','luna'],requestProfileFile:profileFile};
  const handler=operatorHandler({targets:[target],authorize:()=>true,submit:()=>{submitted++;return true;},
    recordStudyPin:receipt=>{pin=receipt.studySha256;return true;}});
  let mount;const server=createServer((req,res)=>mount(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port,url=origin+'/operator/api/targets/bounded-study';
  mount=nodeOperator(handler,{origin});
  const get=async()=>{const r=await fetch(url);assert.equal(r.status,200);return r.json();};
  const post=(action,pin)=>fetch(url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action,pin})});
  const guiPreview=await get();assert.deepEqual(guiPreview.view,initial);assert.equal(guiPreview.dispatchAvailable,false);
  put({...profile,maxOutputTokens:2048});
  assert.equal((await post('freeze',initial.requestSha256)).status,409);
  assert.equal(existsSync(x.state),false);
  put(profile);
  const frozen=await post('freeze',initial.requestSha256);assert.equal(frozen.status,200,await frozen.clone().text());
  const gui=await get();assert.equal(gui.view.studySha256,pin);assert.equal(gui.dispatchAvailable,false);
  assert.deepEqual(gui.view,x.run(['inspect',x.state,pin]));
  const lock=JSON.parse(readFileSync(join(x.state,'study.json')));
  assert.equal(lock.controls.schema,'fundlix-study@2');assert.deepEqual(lock.controls.requestProfile,profile);
  for(const role of ['terra','luna']){
    const {config}=JSON.parse(readFileSync(join(x.state,role,'project.json')));
    assert.equal(config.gateway.maxOutputTokens,1024);
    assert.deepEqual(config.limits,{model:1,maxRounds:1,tool:1,maxTools:1});
  }
  const before=readdirSync(x.state,{recursive:true}).sort();
  assert.equal((await post('first',pin)).status,403);
  reject(()=>x.run(['first',x.state,pin,x.repo,'--live'],true),'ORDINARY_ADMISSION_REQUIRED');
  assert.equal(submitted,0);assert.equal(x.count(),0);assert.equal(x.count('luna'),0);
  assert.deepEqual(readdirSync(x.state,{recursive:true}).sort(),before);
  assert.ok(gui.view.slots.every(row=>row.state==='not-started'));
  const page=new Map();
  class Element {children=[];dataset={};value='';textContent='';hidden=false;disabled=false;
    append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
    add(option){if(!this.value)this.value=option.value;}}
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const globals=Object.fromEntries(['document','window','Option','fetch'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const install=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  let pagehide;
  install('document',{getElementById:field,createElement:()=>new Element()});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')pagehide=fn;}});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('fetch',(input,init={})=>typeof input==='string'&&input.startsWith('./')?
    globals.fetch.value(new URL(input,origin+'/operator/'),init):globals.fetch.value(input,init));
  t.after(()=>{pagehide?.();for(const [key,descriptor] of Object.entries(globals))if(descriptor===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,descriptor);});
  await import('../workbench/operator/app.mjs?bounded-prepare');
  assert.equal(field('execute-controls').hidden,true);
  assert.match(field('execution').textContent,/每题最多 1 次模型请求、1024 个输出 Token/);
  assert.match(field('execution').textContent,/金额准入尚未接入/);
  assert.equal(x.count(),0);
});

// Managed profile tests use only the existing fake native child; no provider
// credential, external call, separate spend log or new worker exists here.
test('shared ordinary reservations use original slots across CLI/GUI, hold unknown across days and settle known usage',async t=>{
  const managedRoot=()=>{const root=mkdtempSync(join(realpathSync(tmpdir()),'managed-study-root-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;};
  const root=managedRoot(),knownRoot=managedRoot();
  const create=(root,name)=>{
    const x=fixture(t,['terra'],false,join(root,name)),file=join(dirname(x.repo),'bounded-profile.json');
    writeFileSync(file,JSON.stringify({schema:'fundlix-study-single-response@1',maxOutputTokens:1024}));
    const {studySha256}=x.run(['freeze',x.state,x.repo,x.sha,'terra','--request-profile',file]);
    return {...x,pin:studySha256};
  };
  const a=create(root,'first'),b=create(root,'second'),price=join(dirname(a.repo),'price-policy.json'),lock=join(root,'.ordinary-budget.writer');
  const tariff={model:'gpt-6.1-terra',sourceSha256:'a'.repeat(64),shortMaxInputTokens:1000000,
    short:{inputMicrosPerMillion:2000000,outputMicrosPerMillion:1000000},long:{inputMicrosPerMillion:2000000,outputMicrosPerMillion:1000000}};
  writeFileSync(price,JSON.stringify({schema:'fundlix-eval-ordinary-budget@1',ordinaryPlanMicrosUsd:3000000,totalCapMicrosUsd:5000000,releaseReservedMicrosUsd:2000000,tariffs:[tariff]}));
  const registry=x=>({directory:x.state,studySha256:x.pin});
  let entries=[registry(a),registry(b)],external={ordinaryOutsideRegistryMicrosUsd:0,releaseExposureMicrosUsd:0,releaseHardCapMicrosUsd:2000000,sourceSha256:'b'.repeat(64),releaseBoundProofSha256:'d'.repeat(64)},advance=0;
  const reserve=sharedStudyReservation({registeredStudies:()=>entries,studyRoot:root,pricePolicyFile:price,dayOffsetMinutes:480,
    confirmWireBound:()=>({maxInputTokens:1000000,maxOutputTokens:1024,maxRequests:1,wireLimitProofSha256:'c'.repeat(64)}),
    verifiedExternalExposure:()=>external,clock:()=>Date.now()+advance});
  const priorKey=process.env.ETF_OPENAI_API_KEY;
  process.env.ETF_OPENAI_API_KEY='test-only-credential';
  t.after(()=>{if(priorKey===undefined)delete process.env.ETF_OPENAI_API_KEY;else process.env.ETF_OPENAI_API_KEY=priorKey;});
  const runArgs=x=>['first',x.state,x.pin,x.repo,'--live'];
  const legacy=fixture(t),freshLegacy=fixture(t,['terra'],false);
  assert.equal((await study(['inspect',legacy.state,legacy.pin],()=>{},{reserveOrdinarySlot:reserve})).managedLegacyReadonly,true);
  await assert.rejects(study(runArgs(legacy),()=>{},{reserveOrdinarySlot:reserve}),/MANAGED_LEGACY_STUDY_READONLY/);
  await assert.rejects(study(['freeze',freshLegacy.state,freshLegacy.repo,freshLegacy.sha,'terra'],()=>{},{reserveOrdinarySlot:reserve}),/MANAGED_LEGACY_STUDY_READONLY/);
  const oldTarget={id:'history',kind:'study',label:'History',directory:legacy.state,studySha256:legacy.pin,checkout:legacy.repo};
  assert.throws(()=>operatorHandler({targets:[oldTarget],authorize:()=>true,reserveOrdinarySlot:()=>true}),/HOST_BUDGET_REQUIRED/);
  let recoveryGranted=false,oldWorks=[],oldAdmissions=[];
  const oldHandler=operatorHandler({targets:[oldTarget],
    authorize:(_request,operation)=>operation.operation!=='dispatch'&&(operation.operation!=='recover'||recoveryGranted),
    reserveOrdinarySlot:reserve,submit:(meta,work)=>{oldAdmissions.push({action:meta.action,maxAttempts:meta.maxAttempts});oldWorks.push(work());return true;}});
  let oldMount;const oldServer=createServer((req,res)=>oldMount(req,res));oldServer.listen(0,'127.0.0.1');await once(oldServer,'listening');
  t.after(()=>{oldServer.closeAllConnections();oldServer.close();});
  const oldOrigin='http://127.0.0.1:'+oldServer.address().port,oldUrl=oldOrigin+'/operator/api/targets/history';
  oldMount=nodeOperator(oldHandler,{origin:oldOrigin});
  const oldGet=async()=>await (await fetch(oldUrl)).json();
  const oldPost=action=>fetch(oldUrl,{method:'POST',headers:{origin:oldOrigin,'content-type':'application/json'},body:JSON.stringify({action,pin:legacy.pin})});
  assert.equal((await oldGet()).dispatchAvailable,false);
  assert.equal((await oldPost('first')).status,403);
  assert.equal(oldAdmissions.length,0);assert.equal(legacy.count(),0);assert.equal(existsSync(freshLegacy.state),false);
  // Historical original Run already started before the new managed host
  // was enabled. Deny new sends, but keep the independently authorized
  // zero-new-attempt recovery reachable from the real browser controls.
  legacy.set('missing');legacy.live('first');
  const pendingOld=await oldGet(),oldRunId=pendingOld.view.slots[0].runId;
  assert.equal(pendingOld.view.slots[0].state,'send-unknown');
  assert.equal(pendingOld.recoverAvailable,false);
  assert.equal((await oldPost('recover')).status,403);
  assert.equal(oldAdmissions.length,0);assert.equal(legacy.count(),1);
  recoveryGranted=true;legacy.set('pass');
  const page=new Map();
  class Element {children=[];dataset={};value='';textContent='';hidden=false;disabled=false;
    append(...items){this.children.push(...items);}replaceChildren(...items){this.children=items;}
    add(option){if(!this.value)this.value=option.value;}}
  const field=id=>{if(!page.has(id))page.set(id,new Element());return page.get(id);};
  const globals=Object.fromEntries(['document','window','Option','fetch'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const install=(name,value)=>Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  let pagehide;
  install('document',{getElementById:field,createElement:()=>new Element()});
  install('window',{addEventListener:(event,fn)=>{if(event==='pagehide')pagehide=fn;}});
  install('Option',class{constructor(label,value){this.label=label;this.value=value;}});
  install('fetch',(input,init={})=>typeof input==='string'&&input.startsWith('./')?
    globals.fetch.value(new URL(input,oldOrigin+'/operator/'),{...init,headers:{...init.headers,...(init.method==='POST'?{origin:oldOrigin}:{})}}):globals.fetch.value(input,init));
  try{
    await import('../workbench/operator/app.mjs?managed-legacy-recovery');
    assert.equal(field('execute-controls').hidden,true);
    assert.equal(field('recover').hidden,false);assert.equal(field('recover').disabled,false);
    await field('recover').onclick();await Promise.all(oldWorks);await field('refresh').onclick();
    const oldFinal=await oldGet();assert.equal(oldFinal.view.slots[0].runId,oldRunId);assert.equal(oldFinal.view.slots[0].state,'scored');
    assert.equal(oldFinal.dispatchAvailable,false);assert.equal(oldFinal.recoverAvailable,true);
    assert.deepEqual(oldAdmissions,[{action:'recover',maxAttempts:0}]);
    assert.equal(legacy.count(),1);
  }finally{pagehide?.();for(const [key,descriptor] of Object.entries(globals))if(descriptor===undefined)delete globalThis[key];else Object.defineProperty(globalThis,key,descriptor);}
  // Neither an arbitrary caller callback nor absent independent release
  // exposure admits a single slot.
  await assert.rejects(study(runArgs(a),()=>{},{reserveOrdinarySlot:()=>true}),/ORDINARY_ADMISSION_REQUIRED/);
  external={...external,releaseExposureMicrosUsd:null};
  await assert.rejects(study(runArgs(a),()=>{},{reserveOrdinarySlot:reserve}),/UNBOUNDED_OR_UNKNOWN_EXPOSURE/);
  external={...external,releaseExposureMicrosUsd:0,releaseHardCapMicrosUsd:null};
  await assert.rejects(study(runArgs(a),()=>{},{reserveOrdinarySlot:reserve}),/UNBOUNDED_OR_UNKNOWN_EXPOSURE/);
  // A larger independently authorized release ceiling keeps enough future
  // headroom even when the lane has not yet spent anything today.
  external={...external,releaseHardCapMicrosUsd:3000000};
  await assert.rejects(study(runArgs(a),()=>{},{reserveOrdinarySlot:reserve}),/ORDINARY_BUDGET_EXHAUSTED/);
  external={...external,releaseHardCapMicrosUsd:2000000};
  assert.equal(a.count(),0);
  const abort=new AbortController();t.after(()=>abort.abort());a.set('wait');
  const running=study(runArgs(a),()=>{},{reserveOrdinarySlot:reserve,signal:abort.signal});
  const until=async predicate=>{for(let i=0;i<150;i++){if(await predicate())return;await delay(20);}throw Error('fixture timeout');};
  await until(()=>existsSync(join(a.state,'terra','work-pid')));
  const slot='terra-sales.reserved',marker=JSON.parse(readFileSync(join(a.state,slot)));
  assert.equal(marker.studySha256,a.pin);assert.equal(marker.budget.maximumMicrosUsd,2001024);
  assert.deepEqual(marker.budget.receipt,{ordinaryLimitMicrosUsd:3000000,afterAdmissionMicrosUsd:2001024,releaseHoldMicrosUsd:2000000});
  assert.equal(existsSync(lock),false);
  // Original per-study writer is independent of the one shared amount lock.
  // The second Study sees the first original hold even while worker waits.
  await assert.rejects(study(runArgs(b),()=>{},{reserveOrdinarySlot:reserve}),/ORDINARY_BUDGET_EXHAUSTED/);
  assert.equal(existsSync(join(b.state,slot)),false);assert.equal(b.count(),0);
  abort.abort();await assert.rejects(running,/STUDY_INTERRUPTED/);
  assert.equal(a.count(),1);
  // Existing same-Run readback only, no second native work. Without original
  // usage it may yield a score, but still cannot refund the financial hold.
  a.set('pass');await study(['recover',a.state,a.pin,a.repo],()=>{});
  assert.equal(a.count(),1);
  const exposure=await ordinaryStudyExposure(a.state,a.pin,Date.now()+86400000,480);
  assert.deepEqual(exposure,{amountMicrosUsd:2001024,unresolved:1});
  advance=86400000;
  await assert.rejects(study(runArgs(b),()=>{},{reserveOrdinarySlot:reserve}),/ORDINARY_BUDGET_EXHAUSTED/);
  assert.equal(b.count(),0);assert.equal(existsSync(join(b.state,slot)),false);
  entries=[registry(b)];
  await assert.rejects(study(runArgs(b),()=>{},{reserveOrdinarySlot:reserve}),/ORDINARY_REGISTRY_INCOMPLETE/);
  assert.equal(b.count(),0);
  // Separate synthetic fixture budget: verified original usage settles only
  // the same slot's conservative amount. CLI and actual HTTP GUI use the
  // exact same reservation factory and its original directory set.
  const c=create(knownRoot,'known-first'),d=create(knownRoot,'known-second');
  const knownEntries=[registry(c),registry(d)];
  const knownReserve=sharedStudyReservation({registeredStudies:()=>knownEntries,studyRoot:knownRoot,pricePolicyFile:price,dayOffsetMinutes:480,
    confirmWireBound:()=>({maxInputTokens:1000000,maxOutputTokens:1024,maxRequests:1,wireLimitProofSha256:'c'.repeat(64)}),
    verifiedExternalExposure:()=>external});
  await study(runArgs(c),()=>{},{reserveOrdinarySlot:knownReserve});
  const known=await ordinaryStudyExposure(c.state,c.pin,Date.now(),480);
  assert.deepEqual(known,{amountMicrosUsd:610,unresolved:0});
  const pending=[];
  const handler=operatorHandler({targets:[{id:'managed',kind:'study',label:'Managed fixture',directory:d.state,studySha256:d.pin,checkout:d.repo}],
    authorize:()=>true,reserveOrdinarySlot:knownReserve,submit:(_meta,work)=>{pending.push(work());return true;}});
  let mount;const server=createServer((req,res)=>mount(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+server.address().port,url=origin+'/operator/api/targets/managed';mount=nodeOperator(handler,{origin});
  const get=async()=>await (await fetch(url)).json();
  const initial=await get();assert.equal(initial.dispatchAvailable,true);assert.equal(initial.view.requestProfile.amountAdmission,'host-reservation-required');
  const accepted=await fetch(url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action:'first',pin:d.pin})});
  assert.equal(accepted.status,202);await Promise.all(pending);
  const final=await get();
  assert.deepEqual(final.view,await study(['inspect',d.state,d.pin],()=>{},{reserveOrdinarySlot:knownReserve}));
  assert.equal(final.view.slots[0].state,'scored');assert.equal(final.view.slots[0].reservation.state,'verified-usage');
  assert.equal(c.count(),1);assert.equal(d.count(),1);
  assert.equal(existsSync(join(d.state,slot)),true);
  assert.deepEqual(await ordinaryStudyExposure(d.state,d.pin,Date.now(),480),{amountMicrosUsd:610,unresolved:0});
  // A mutated stored reservation or settlement is not a refund or a new run.
  const corrupted=JSON.parse(readFileSync(join(c.state,slot)));corrupted.budget.maximumMicrosUsd--;
  writeFileSync(join(c.state,slot),JSON.stringify(corrupted));
  await assert.rejects(study(['next',d.state,d.pin,d.repo,'--live'],()=>{},{reserveOrdinarySlot:knownReserve}),/INVALID_BUDGET_RESERVATION/);
  assert.equal(d.count(),1);
  // A verified gateway response above the reserved wire boundary is not a
  // routine rejected answer. The original rejection retains this evidence
  // and the whole managed lane refuses further paid admissions.
  const badRoot=managedRoot(),e=create(badRoot,'over-bound'),f=create(badRoot,'later');
  const badReserve=sharedStudyReservation({registeredStudies:()=>[registry(e),registry(f)],studyRoot:badRoot,pricePolicyFile:price,dayOffsetMinutes:480,
    confirmWireBound:()=>({maxInputTokens:1000000,maxOutputTokens:1024,maxRequests:1,wireLimitProofSha256:'c'.repeat(64)}),
    verifiedExternalExposure:()=>external});
  e.set('over-bound');
  await assert.rejects(study(runArgs(e),()=>{},{reserveOrdinarySlot:badReserve}),/BUDGET_WIRE_BOUND_MISMATCH/);
  const rejected=JSON.parse(readFileSync(join(e.state,'terra-sales.rejected')));
  assert.equal(rejected.budgetViolation,true);
  await assert.rejects(study(runArgs(f),()=>{},{reserveOrdinarySlot:badReserve}),/BUDGET_WIRE_BOUND_MISMATCH/);
  assert.equal(e.count(),1);assert.equal(f.count(),0);assert.equal(existsSync(join(f.state,slot)),false);
});

test('one real shared admission function accounts for a Judge hold before admitting the original Study CLI',async t=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'mixed-ordinary-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const a=fixture(t,['terra'],false,join(root,'study')),profile=join(dirname(a.repo),'profile.json');
  writeFileSync(profile,JSON.stringify({schema:'fundlix-study-single-response@1',maxOutputTokens:1024}));
  const {studySha256}=a.run(['freeze',a.state,a.repo,a.sha,'terra','--request-profile',profile]);
  const dir=join(root,'review');mkdirSync(dir,{mode:0o700});
  const model='openai/fixture-judge',caseId='fictional',question='State the disclosed fictional value.',answer='8';
  const hash=x=>createHash('sha256').update(x).digest('hex');
  const source={sourceId:'fixture',text:'The fictional value is 8.'};
  const book={schema:'fundlix-eval-cases@1',cases:[{id:caseId,version:'1',prompt:question,rubric:{version:'1',criteria:[],passPoints:0,redLines:[],review:{mode:'llm',criterion:'Report 8, accepting equivalent expression.'}}}]};
  const answers={schema:'fundlix-eval-answers@1',answers:[{caseId,caseVersion:'1',rubricVersion:'1',status:'completed',answer}]};
  const captures={schema:'fundlix-eval-review-captures@1',sourceType:'operator-capture',items:[{caseId,caseVersion:'1',rubricVersion:'1',runId:'fixture-run',answerSha256:hash(answer),sources:[source]}]};
  const config={schema:'fundlix-eval-review-workflow@1',sourceType:'operator-capture',initial:{modelRevision:model,maxOutputTokens:256},failureReview:{modelRevision:model,maxOutputTokens:256}};
  for(const [name,value] of Object.entries({cases:book,answers,captures,review:config}))writeFileSync(join(dir,name+'.json'),JSON.stringify(value));
  const {workflowSha256,rows}=await prepareReviewWorkflow(dir);
  const tariffs=[['gpt-6.1-terra',2,1],[model,1,2]].map(([model,input,output])=>({model,sourceSha256:'a'.repeat(64),shortMaxInputTokens:1000000,
    short:{inputMicrosPerMillion:input*1000000,outputMicrosPerMillion:output*1000000},long:{inputMicrosPerMillion:input*1000000,outputMicrosPerMillion:output*1000000}}));
  const price=join(dirname(a.repo),'mixed-price.json');writeFileSync(price,JSON.stringify({schema:'fundlix-eval-ordinary-budget@1',ordinaryPlanMicrosUsd:3000000,totalCapMicrosUsd:5000000,releaseReservedMicrosUsd:2000000,tariffs}));
  const reserve=sharedStudyReservation({registeredStudies:()=>[{directory:a.state,studySha256},{kind:'review',directory:dir,workflowSha256}],studyRoot:root,pricePolicyFile:price,dayOffsetMinutes:480,
    confirmWireBound:s=>({maxInputTokens:1000000,maxOutputTokens:s.profile.maxOutputTokens,maxRequests:1,wireLimitProofSha256:'b'.repeat(64)}),
    verifiedExternalExposure:()=>({ordinaryOutsideRegistryMicrosUsd:0,releaseExposureMicrosUsd:0,releaseHardCapMicrosUsd:2000000,sourceSha256:'c'.repeat(64),releaseBoundProofSha256:'d'.repeat(64)})});
  let requests=0;
  const result=await runReviewPhase(dir,caseId,'initial',{expectedPreviewSha256:rows[0].previews.initial,authorize:reserve,
    env:{FUNDLIX_EVAL_OPENAI_KEY:'fixture-only'},request:async()=>{requests++;throw Error('fixture unknown');}});
  assert.equal(result.receipt.state,'unknown');assert.equal(requests,1);
  assert.deepEqual(await ordinaryReviewExposure(dir,workflowSha256,Date.now(),480),{amountMicrosUsd:1000512,unresolved:1});
  const priorKey=process.env.ETF_OPENAI_API_KEY;process.env.ETF_OPENAI_API_KEY='fixture-only';
  try{
    await assert.rejects(study(['first',a.state,studySha256,a.repo,'--live'],()=>{},{reserveOrdinarySlot:reserve}),/ORDINARY_BUDGET_EXHAUSTED/);
    assert.equal(a.count(),0);assert.equal(existsSync(join(a.state,'terra-sales.reserved')),false);
  }finally{if(priorKey===undefined)delete process.env.ETF_OPENAI_API_KEY;else process.env.ETF_OPENAI_API_KEY=priorKey;}
});
