// Private host transport. It does not bind a socket, authenticate visitors,
// store credentials, or invent a second ledger. Mount only behind host auth.
import {readFile} from 'node:fs/promises';
import {main as candidate} from '../../integrations/candidate.mjs';
import {main as study} from '../../integrations/study.mjs';
const actions=new Set(['freeze','first','next','all']);
const assets=new Map([['','index.html'],['app.mjs','app.mjs'],['style.css','../style.css']]);
const headers={'cache-control':'no-store','referrer-policy':'no-referrer',
  'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const send=(body,status=200,type='application/json')=>new Response(type==='application/json'?JSON.stringify(body):body,{status,headers:{...headers,'content-type':type}});
const problem=(code,status)=>send({error:code},status);
const validId=/^[a-z][a-z0-9-]{0,63}$/;
const errorCode=e=>/^[A-Z0-9_]+$/.test(e.message)?e.message:'CANDIDATE_COMMAND_FAILED';
export function operatorHandler({targets,authorize,submit,signal}){
  // authorize is the existing host's identity/capability check for ALL reads.
  // submit is the existing budget/supervisor admission path, not a provider.
  // With no such service, still supports legitimate freeze and reading results.
  if(typeof authorize!=='function'||!Array.isArray(targets)||targets.length===0)throw Error('HOST_AUTHORIZATION_REQUIRED');
  const enrolled=new Map(),inFlight=new Map(),lastError=new Map();
  for(const t of targets){
    const kind=t.kind??'candidate';
    if(!validId.test(t.id)||enrolled.has(t.id)||typeof t.label!=='string'||
      (kind==='study'?(!/^[a-f0-9]{64}$/.test(t.studySha256)||typeof t.directory!=='string'):
        (kind!=='candidate'||!/^[a-f0-9]{64}$/.test(t.requestSha256)||typeof t.checkout!=='string'||typeof t.planDir!=='string')))
      throw Error('INVALID_ENROLLMENT');
    enrolled.set(t.id,{...t,kind});
  }
  async function invoke(t,action,expectedFrozen){
    if(t.kind==='study'){
      if(action!=='inspect')throw Error('STUDY_SUPERVISOR_REQUIRED');
      return study(['inspect',t.directory,t.studySha256]);
    }
    let data;
    const code=await candidate([action,t.checkout,t.planDir],{
      expectedRequestSha:t.requestSha256,expectedFrozen,signal:action==='inspect'?undefined:signal,emit:v=>{data=v;}
    });
    if(code!==0)throw Error('CANDIDATE_COMMAND_FAILED');
    return data;
  }
  return async function handle(request){
    const url=new URL(request.url),route=url.pathname.startsWith('/operator/')?url.pathname.slice('/operator/'.length):undefined;
    if(route===undefined)return problem('NOT_FOUND',404);
    if(!await authorize(request,{operation:'read'}))return problem('UNAUTHORIZED',403);
    if(request.method==='GET'&&assets.has(route)){
      const name=assets.get(route),data=await readFile(new URL(name,import.meta.url));
      return send(data,200,name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.mjs')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
    }
    if(request.method==='GET'&&route==='api/targets'){
      const visible=[];
      for(const [id,t] of enrolled)if(await authorize(request,{operation:'view',id}))
        visible.push({id,label:t.label});
      return send({targets:visible});
    }
    const match=/^api\/targets\/([a-z][a-z0-9-]{0,63})$/.exec(route),id=match?.[1],t=enrolled.get(id);
    if(!t||!await authorize(request,{operation:'view',id}))return problem('NOT_FOUND',404);
    if(request.method==='GET'){
      try{return send({view:await invoke(t,'inspect'),working:inFlight.has(id),lastError:lastError.get(id)??null,dispatchAvailable:t.kind==='candidate'&&typeof submit==='function'&&!!await authorize(request,{operation:'dispatch',id})});}
      catch(e){return problem(errorCode(e),409);}
    }
    if(request.method!=='POST')return problem('METHOD_NOT_ALLOWED',405);
    if(t.kind==='study')return problem('STUDY_SUPERVISOR_REQUIRED',403);
    // Must be a same-origin explicit user action. Host must also authenticate
    // the browser and enforce CSRF at its mount. No URL/body can select a path.
    if(request.headers.get('origin')!==url.origin||
      request.headers.get('content-type')!=='application/json')return problem('INVALID_ORIGIN',403);
    let input;
    try{
      // Read with a strict byte bound before parsing.
      let bytes=0,chunks=[];
      for await(const chunk of request.body){bytes+=chunk.byteLength;if(bytes>1024)throw Error();chunks.push(chunk);}
      input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }catch{return problem('INVALID_ACTION',400);}
    if(!input||Object.keys(input).length!==2||!actions.has(input.action)||!/^[a-f0-9]{64}$/.test(input.pin))
      return problem('INVALID_ACTION',400);
    if(inFlight.has(id))return problem('CANDIDATE_WRITER_BUSY',409);
    const owner=Symbol(id);
    inFlight.set(id,owner);lastError.delete(id);
    let running=false,requestDone=false;
    const release=()=>{if(requestDone&&!running&&inFlight.get(id)===owner)inFlight.delete(id);};
    try {
      const {action,pin}=input;
      if(!await authorize(request,{operation:action,id}))return problem('UNAUTHORIZED',403);
      const view=await invoke(t,'inspect'),unfrozen=view.schema==='fundlix-eval-candidate-unfrozen@1';
      if(action==='freeze'){
        if(!unfrozen||pin!==view.requestSha256)return problem('FROZEN_INPUT_CHANGED',409);
        await invoke(t,'freeze');return send({view:await invoke(t,'inspect')});
      }
      if(unfrozen||view.frozenSha256!==pin)return problem('FROZEN_INPUT_CHANGED',409);
      if(typeof submit!=='function'||!await authorize(request,{operation:'dispatch',id}))return problem('EXECUTION_ADMISSION_UNAVAILABLE',403);
      const canSend=row=>['not-started','submitted'].includes(row.state);
      const untouched=view.slots.filter(canSend);
      const maxAttempts=action==='all'?untouched.length:action==='next'?(untouched.length?1:0):canSend(view.slots[0])?1:0;
      // The admission service owns host-side budget (incl. currency and reserved
      // release allocation), supervision and user intent. The operation invokes
      // exactly the same core with the original frozen identity under admission.
      // No automatic retry when admission fails or an attempt is ambiguous.
      let started=false,accepting=true,result;
      try{ result=await submit({request,id,action,maxAttempts,frozenSha256:pin,view},
        ()=>{
          if(started||!accepting)throw Error('DUPLICATE_ADMISSION');
          started=true;running=true;
          // Supervisor takes ownership. Retain no separate run data; only a
          // transient operation error, while GET observes the durable markers.
          const work=invoke(t,action,pin);
          work.catch(e=>lastError.set(id,errorCode(e))).finally(()=>{running=false;release();});
          return work;
        }); } finally { accepting=false; }
      if(result!==true||!started)return problem('EXECUTION_NOT_AUTHORIZED',403);
      return send({accepted:true},202);
    }catch(e){return problem(errorCode(e),409);}
    finally{requestDone=true;release();}
  };
}
