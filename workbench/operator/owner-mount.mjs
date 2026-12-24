// Private Node host composition for Fundlix AccountSite's existing singleton
// owner probe. No account, login, provider, listener or budget is added here.
import { request as httpRequest } from 'node:http';
import { nodeOperator } from './node-http.mjs';
import { operatorHandler } from './handler.mjs';
const denied=(status,code)=>new Response(JSON.stringify({error:code}),{status,headers:{
  'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',
  'referrer-policy':'no-referrer'}});
function probeBinding(value){
  const url=new URL(value);
  // The enrolled same-machine AccountSite must serve this exact contract.
  // Literal loopback avoids DNS, redirects and arbitrary credential endpoints.
  if(url.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url.hostname)||
    !url.port||url.username||url.password||url.search||url.hash||
    url.pathname!=='/api/account/operator-authorization')throw Error('INVALID_OWNER_PROBE');
  return url;
}
function ownerProbe(url,canonical,request){
  const cookie=request.headers.get('cookie'),origin=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if((origin!==null&&origin!==canonical.origin)||(site!==null&&!['same-origin','none'].includes(site)))return Promise.resolve(403);
  if(!cookie)return Promise.resolve(401);
  // Never send the rest of the operator request or browser identity hints.
  // The real existing account service checks the selected session, origin,
  // same-site and duplicate cookies. No redirects and no external hostname.
  const headers={host:canonical.host,cookie};
  for(const name of ['origin','sec-fetch-site']){
    const value=request.headers.get(name);if(value!==null)headers[name]=value;
  }
  return new Promise(resolve=>{
    const req=httpRequest({hostname:url.hostname==='[::1]'?'::1':url.hostname,port:Number(url.port),
      path:url.pathname,method:'GET',headers,agent:false,signal:AbortSignal.timeout(3000)},response=>{
      const status=response.statusCode;
      const noStore=String(response.headers['cache-control']??'').split(',').some(v=>v.trim().toLowerCase()==='no-store');
      const bodyless=(response.headers['content-length']===undefined||response.headers['content-length']==='0')&&
        response.headers['transfer-encoding']===undefined;
      // Do not read provider errors or follow redirect locations. In the
      // AccountSite contract only the empty status204 with no-store grants.
      response.destroy();
      resolve(status===204&&noStore&&bodyless?204:status===401?401:status===403||status===400?403:503);
    });
    req.once('error',()=>resolve(503));req.end();
  });
}

// authorizeScope is existing host-owned target/action enrollment policy. The
// authenticated principal is the one real owner of the enrolled AccountSite,
// never a request field. No default scope is granted by this composition.
export function ownerProbeOperator({origin,probeUrl,authorizeScope,targets,submit,recordStudyPin,signal,reserveOrdinarySlot,judgeEnv}){
  const probe=probeBinding(probeUrl),canonical=new URL(origin);
  if(typeof authorizeScope!=='function')throw Error('HOST_SCOPE_REQUIRED');
  const verified=new WeakSet();
  const handle=operatorHandler({targets,submit,recordStudyPin,signal,reserveOrdinarySlot,judgeEnv,authorize:(request,operation)=>
    verified.has(request)&&authorizeScope(operation)});
  return nodeOperator(async request=>{
    const status=await ownerProbe(probe,canonical,request);
    if(status!==204)return denied(status,status===503?'OWNER_PROBE_UNAVAILABLE':'OWNER_REQUIRED');
    // Neither child process nor pin/supervisor callbacks see the original
    // browser cookie, proxy headers or caller-declared identity.
    const headers=new Headers();
    for(const key of ['origin','content-type','content-length']){
      const value=request.headers.get(key);if(value!==null)headers.set(key,value);
    }
    const authorized=new Request(request,{headers});
    verified.add(authorized);
    try{return await handle(authorized);}
    finally{verified.delete(authorized);}
  },{origin});
}
