import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, copyFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ownerProbeOperator } from '../workbench/operator/owner-mount.mjs';
import { build } from '../workbench/build.mjs';

const origin='https://operator.example.invalid',host=new URL(origin).host;
async function listen(t,handler){
  const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  return server.address().port;
}
function send(port,path,{cookie,headers={},method='GET',body}={}){
  const payload=body===undefined?undefined:JSON.stringify(body);
  return new Promise((resolve,reject)=>{
    const req=httpRequest({hostname:'127.0.0.1',port,path,method,
      headers:{host,...(cookie?{cookie}:{}),...(payload!==undefined?{'content-type':'application/json','content-length':Buffer.byteLength(payload),origin}:{}),...headers}},
    res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>{
        const text=Buffer.concat(chunks).toString('utf8');let json;try{json=JSON.parse(text);}catch{}
        resolve({status:res.statusCode,headers:res.headers,text,json});
      });
    });
    req.on('error',reject);req.end(payload);
  });
}
test('existing owner probe protects every operator route; only independently enrolled scope reaches the shared CLI',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'eval-owner-mount-')),repo=join(dir,'checkout'),state=join(dir,'study');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(repo);mkdirSync(join(repo,'src'));
  copyFileSync(new URL('./fixtures/study-cli.fixture',import.meta.url),join(repo,'src/research-cli.mjs'));
  copyFileSync(new URL('../examples/native/lantern.report.json',import.meta.url),join(repo,'original.json'));
  const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',stdio:'pipe'}).trim();
  git('init','-q');git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-qm','fixture');
  let mode='owner-contract',canary=0,pin;
  const probeLog=[],scopeLog=[];
  const canaryPort=await listen(t,(_req,res)=>{canary++;res.writeHead(204,{'cache-control':'no-store'}).end();});
  const probePort=await listen(t,(req,res)=>{
    probeLog.push({path:req.url,method:req.method,headers:req.headers});
    if(req.url!=='/api/account/operator-authorization'||req.method!=='GET'||req.headers.host!==host)return res.writeHead(403).end();
    if(mode==='fallback-200')return res.writeHead(200,{'content-type':'application/json'}).end('{"authenticated":false}');
    if(mode==='redirect')return res.writeHead(302,{location:'http://127.0.0.1:'+canaryPort+'/not-an-owner'}).end();
    if(mode==='stale')return res.writeHead(204).end();
    if(mode==='body-length')return res.writeHead(204,{'cache-control':'no-store','content-length':'1'}).end();
    if(mode==='no-completion')return;
    if(mode==='unavailable')return res.writeHead(503).end('not-for-operator private reason');
    if(req.headers.cookie==='session=owner')return res.writeHead(204,{'cache-control':'no-store'}).end();
    return res.writeHead(req.headers.cookie==='session=other'?403:401).end();
  });
  const target={id:'sample',kind:'study',label:'Fixture',directory:state,checkout:repo,commit:git('rev-parse','HEAD'),roles:['terra','luna']};
  const probeUrl='http://127.0.0.1:'+probePort+'/api/account/operator-authorization';
  const args={origin,probeUrl,targets:[target,{...target,id:'not-enrolled-for-owner',label:'Excluded'}],
    authorizeScope:operation=>{scopeLog.push(operation);return !operation.id||operation.id==='sample';},
    recordStudyPin:receipt=>{
      assert.equal(receipt.request.headers.get('cookie'),null);
      assert.equal(receipt.request.headers.get('authorization'),null);
      assert.equal(receipt.request.headers.get('x-user-id'),null);
      pin=receipt.studySha256;return true;
    }};
  assert.throws(()=>ownerProbeOperator({...args,probeUrl:'https://not-local.invalid/api/account/operator-authorization'}),/INVALID_OWNER_PROBE/);
  assert.throws(()=>ownerProbeOperator({...args,probeUrl:'http://localhost:'+probePort+'/api/account/operator-authorization'}),/INVALID_OWNER_PROBE/);
  assert.throws(()=>ownerProbeOperator({...args,probeUrl:probeUrl+'?token=untrusted'}),/INVALID_OWNER_PROBE/);
  assert.throws(()=>ownerProbeOperator({...args,authorizeScope:undefined}),/HOST_SCOPE_REQUIRED/);
  const mount=ownerProbeOperator(args),port=await listen(t,mount);
  const list='/operator/api/targets',url=list+'/sample',owner={cookie:'session=owner'};
  assert.equal((await send(port,'/operator/')).status,401);
  assert.equal((await send(port,list,{headers:{'x-user-id':'owner','x-forwarded-user':'owner'}})).status,401);
  assert.equal((await send(port,list,{cookie:'session=other'})).status,403);
  assert.equal((await send(port,list,{...owner,headers:{origin:'https://evil.invalid'}})).status,403);
  assert.equal((await send(port,list,{...owner,headers:{'sec-fetch-site':'same-site'}})).status,403);
  assert.equal((await send(port,list,{...owner,headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await send(port,'/operator/app.mjs',owner)).status,200);
  // The private mount serves the same complete offline workbench, not a
  // second implementation or a public copy of the operator/Study directory.
  const operatorPage=await send(port,'/operator/',owner);
  assert.match(operatorPage.text,/href="\.\/offline\/">本机离线评分/);
  const offline='/operator/offline/',publicDirectory=join(dir,'public-workbench');
  await build(publicDirectory);
  for(const name of ['index.html','app.mjs','browser-plan.mjs','evaluate.mjs','selection-plan.mjs','scored-plan.mjs','environment-comparison.mjs','pass-audit.mjs','calibration-rows.mjs','packets.mjs','style.css']){
    const route=name==='index.html'?offline:offline+name;
    assert.equal((await send(port,route)).status,401);
    assert.equal((await send(port,route,{cookie:'session=other'})).status,403);
    const asset=await send(port,route,owner);
    assert.equal(asset.status,200);
    assert.equal(asset.headers['cache-control'],'no-store');
    assert.match(asset.headers['content-security-policy'],/connect-src 'none'/);
    assert.match(asset.headers['content-security-policy'],/frame-ancestors 'none'/);
    assert.match(asset.headers['content-type'],name.endsWith('.mjs')?/text\/javascript/:name.endsWith('.css')?/text\/css/:/text\/html/);
    const publicText=readFileSync(join(publicDirectory,name),'utf8');
    if(name==='index.html'){
      assert.match(asset.text,/href="\.\.\/">已登记评测/);
      const navigation=asset.text.match(/<nav class="workbench-nav"[\s\S]*?<\/nav>/)?.[0];
      assert.ok(navigation);
      assert.equal(asset.text.replace(navigation,'<!-- fundlix-operator-navigation -->'),publicText);
      assert.doesNotMatch(publicText,/href="\.\.\/">已登记评测/);
    }else assert.equal(asset.text,publicText);
  }
  for(const invalid of ['unknown.mjs','index.html','app.mjs?unknown=1','../app.mjs','%2e%2e/app.mjs']){
    assert.equal((await send(port,offline+invalid,owner)).status,404);
  }
  assert.equal((await send(port,offline,{...owner,method:'POST',body:{localAnswer:'synthetic-do-not-upload'}})).status,405);
  assert.equal((await send(port,offline+'app.mjs',{...owner,headers:{origin:'https://evil.invalid'}})).status,403);
  mode='fallback-200';
  assert.equal((await send(port,offline+'app.mjs',owner)).status,503);
  mode='owner-contract';
  assert.equal(existsSync(state),false,'offline assets never prepare the registered Study');
  assert.deepEqual((await send(port,list,owner)).json,{targets:[{id:'sample',label:'Fixture'}]});
  assert.equal((await send(port,list+'/not-enrolled-for-owner',owner)).status,404);
  const first=await send(port,url,owner);assert.equal(first.status,200);assert.equal(first.json.dispatchAvailable,false);
  assert.equal(existsSync(state),false);
  assert.equal((await send(port,url,{...owner,method:'POST',
    body:{action:'freeze',pin:first.json.view.requestSha256},headers:{authorization:'not-forwarded','x-user-id':'not-forwarded'}})).status,200);
  assert.match(pin,/^[a-f0-9]{64}$/);assert.equal((await send(port,url,owner)).json.view.studySha256,pin);
  assert.equal((await send(port,url,{...owner,method:'POST',body:{action:'first',pin}})).status,403);
  assert.equal(existsSync(join(state,'terra','calls')),false);
  for(const value of ['fallback-200','redirect','stale','body-length','unavailable','no-completion']){
    mode=value;const result=await send(port,list,owner);
    assert.equal(result.status,503);assert.equal(result.json.error,'OWNER_PROBE_UNAVAILABLE');
    assert.doesNotMatch(result.text,/private reason|session=owner/);
  }
  assert.equal(canary,0,'must not follow owner probe redirects with a cookie');
  assert.ok(probeLog.every(row=>row.headers.host===host&&row.headers.authorization===undefined&&row.headers['x-user-id']===undefined));
  assert.ok(scopeLog.every(operation=>!Object.hasOwn(operation,'request')&&!Object.hasOwn(operation,'cookie')));
});
