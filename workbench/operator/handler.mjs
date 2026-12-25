// Private host transport. It does not bind a socket, authenticate visitors,
// store credentials, or invent a second ledger. Mount only behind host auth.
import {readFile} from 'node:fs/promises';
import {publicWorkbenchAssets,PUBLIC_WORKBENCH_ASSET_NAMES} from '../build.mjs';
import {main as candidate} from '../../integrations/candidate.mjs';
import {main as study,isManagedStudyReservation} from '../../integrations/study.mjs';
import {inspectReviewWorkflow,prepareReviewWorkflow,runReviewPhase,reviewPhaseEvidence} from '../../advisory/review-workflow.mjs';
const actions=new Set(['freeze','first','next','all','recover']);
const assets=new Map([['','index.html'],['app.mjs','app.mjs'],['style.css','../style.css']]);
// Only existing public assets, never a directory, arbitrary path or private report.
const offlineRoutes=new Map(PUBLIC_WORKBENCH_ASSET_NAMES.map(name=>[name==='index.html'?'offline/':'offline/'+name,name]));
const headers={'cache-control':'no-store','referrer-policy':'no-referrer',
  'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const offlineHeaders={...headers,'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const send=(body,status=200,type='application/json',securityHeaders=headers)=>new Response(type==='application/json'?JSON.stringify(body):body,{status,headers:{...securityHeaders,'content-type':type}});
const contentType=name=>name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.mjs')?'text/javascript; charset=utf-8':'text/html; charset=utf-8';
const problem=(code,status)=>send({error:code},status);
const validId=/^[a-z][a-z0-9-]{0,63}$/;
const errorCode=e=>typeof e?.message==='string'&&/^[A-Z0-9_]+$/.test(e.message)?e.message:'CANDIDATE_COMMAND_FAILED';
export function operatorHandler({targets,authorize,submit,recordStudyPin,signal,reserveOrdinarySlot,judgeRequest=fetch,judgeEnv=process.env}){
  // authorize is the existing host's identity/capability check for ALL reads.
  // submit is the existing budget/supervisor admission path, not a provider.
  // With no such service, still supports legitimate freeze and reading results.
  if(typeof authorize!=='function'||!Array.isArray(targets)||targets.length===0)throw Error('HOST_AUTHORIZATION_REQUIRED');
  if(reserveOrdinarySlot!==undefined&&!isManagedStudyReservation(reserveOrdinarySlot))throw Error('HOST_BUDGET_REQUIRED');
  const enrolled=new Map(),inFlight=new Map(),lastError=new Map();
  let offlineAssets; // static, reviewed public bytes only; no build or private state read
  const judgeCredentialReady=()=>typeof judgeEnv?.FUNDLIX_EVAL_OPENAI_KEY==='string'&&judgeEnv.FUNDLIX_EVAL_OPENAI_KEY.length>0&&!/\s/.test(judgeEnv.FUNDLIX_EVAL_OPENAI_KEY);
  for(const t of targets){
    const kind=t.kind??'candidate';
    if(!validId.test(t.id)||enrolled.has(t.id)||typeof t.label!=='string'||
      (t.allowOriginalEvidence!==undefined&&typeof t.allowOriginalEvidence!=='boolean')||
      (kind==='review'?(typeof t.directory!=='string'||!/^[a-f0-9]{64}$/.test(t.workflowSha256)):kind==='study'?(typeof t.directory!=='string'||(t.budgetPolicyFile!==undefined&&typeof t.budgetPolicyFile!=='string')||
        (t.requestProfileFile!==undefined&&typeof t.requestProfileFile!=='string')||(t.studySha256!==undefined?!/^[a-f0-9]{64}$/.test(t.studySha256):
        typeof recordStudyPin!=='function'||typeof t.checkout!=='string'||!/^[a-f0-9]{40}$/.test(t.commit)||!Array.isArray(t.roles))):
        (kind!=='candidate'||!/^[a-f0-9]{64}$/.test(t.requestSha256)||typeof t.checkout!=='string'||typeof t.planDir!=='string')))
      throw Error('INVALID_ENROLLMENT');
    enrolled.set(t.id,{...t,kind,...(t.roles?{roles:[...t.roles]}:{})});
  }
  async function invoke(t,action,expectedFrozen,request,reviewInput){
    if(t.kind==='review'){
      const view=await inspectReviewWorkflow(t.directory);
      if(view.workflowSha256!==t.workflowSha256||(expectedFrozen!==undefined&&expectedFrozen!==view.workflowSha256))throw Error('REVIEW_WORKFLOW_CHANGED');
      if(action==='inspect')return view;
      if(action==='freeze')return prepareReviewWorkflow(t.directory,{expectedWorkflowSha256:view.workflowSha256});
      if(action==='judge'){
        const {workflow}=await runReviewPhase(t.directory,reviewInput.caseId,reviewInput.phase,{expectedPreviewSha256:reviewInput.previewSha256,
          authorize:reserveOrdinarySlot,request:judgeRequest,env:judgeEnv,signal});
        return workflow; // supervisor never receives raw text or private reason
      }
      throw Error('INVALID_ACTION');
    }
    if(t.kind==='study'){
      if(action==='inspect')return t.studySha256?study(['inspect',t.directory,t.studySha256,...(t.budgetPolicyFile?['--budget-policy',t.budgetPolicyFile]:[])],()=>{},{reserveOrdinarySlot}):
        study(['preview',t.directory,t.checkout,t.commit,...t.roles,...(t.requestProfileFile?['--request-profile',t.requestProfileFile]:[])],()=>{},{reserveOrdinarySlot});
      if(action==='freeze'){
        const receipt=await study(['freeze',t.directory,t.checkout,t.commit,...t.roles,...(t.requestProfileFile?['--request-profile',t.requestProfileFile]:[])],()=>{},
          {signal,expectedPreparationSha:expectedFrozen,reserveOrdinarySlot});
        // Existing enrollment storage remains the authoritative independent pin.
        // If registration fails the frozen directory remains; never freeze again.
        let recorded=false;
        try{recorded=await recordStudyPin({request,id:t.id,studySha256:receipt.studySha256})===true;}catch{}
        if(!recorded){
          const error=Error('STUDY_PIN_REGISTRATION_FAILED');
          error.receipt={studySha256:receipt.studySha256};
          throw error;
        }
        t.studySha256=receipt.studySha256;
        return receipt;
      }
      if(t.studySha256!==expectedFrozen||typeof t.checkout!=='string')throw Error('STUDY_PREPARATION_CHANGED');
      const mode=action==='all'?'rest':action,flags=mode==='recover'?[]:['--live'];
      return study([mode,t.directory,t.studySha256,t.checkout,...flags],()=>{},{signal,reserveOrdinarySlot});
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
      return send(data,200,contentType(name));
    }
    if(offlineRoutes.has(route)){
      if(request.method!=='GET')return problem('METHOD_NOT_ALLOWED',405);
      const name=offlineRoutes.get(route);
      try{
        offlineAssets??=publicWorkbenchAssets({operatorNavigation:true});
        const data=(await offlineAssets).get(name);
        if(data===undefined)return problem('OFFLINE_ASSET_UNAVAILABLE',503);
        return send(data,200,contentType(name),offlineHeaders);
      }catch{return problem('OFFLINE_ASSET_UNAVAILABLE',503);}
    }
    if(request.method==='GET'&&route==='api/targets'){
      const visible=[];
      for(const [id,t] of enrolled)if(await authorize(request,{operation:'view',id}))
        visible.push({id,label:t.label});
      return send({targets:visible});
    }
    // Explicit private original read: no aggregate response or raw native
    // report. A host must enroll this access separately from summary viewing.
    const originalMatch=/^api\/targets\/([a-z][a-z0-9-]{0,63})\/evidence\/([a-z][a-z0-9-]{0,63})(?:\/([a-z][a-z0-9-]{0,63}))?$/.exec(route);
    if(originalMatch){
      const [,id,first,second]=originalMatch,t=enrolled.get(id);
      if(!t||!await authorize(request,{operation:'view',id})||t.allowOriginalEvidence!==true||
        !await authorize(request,{operation:'evidence',id}))return problem('NOT_FOUND',404);
      if(request.method!=='GET')return problem('METHOD_NOT_ALLOWED',405);
      try{
        if(t.kind==='review'){
          const phase=second==='initial'?'initial':second==='failure-review'?'failureReview':null;
          if(!phase)return problem('NOT_FOUND',404);
          return send(await reviewPhaseEvidence(t.directory,t.workflowSha256,first,phase));
        }
        if(t.kind==='study'){
          if(!second||!t.studySha256)return problem('EVIDENCE_NOT_VERIFIED',409);
          return send(await study(['evidence',t.directory,t.studySha256,first,second]));
        }
        if(second)return problem('NOT_FOUND',404);
        let data;
        const code=await candidate(['evidence',t.checkout,t.planDir,first],{
          expectedRequestSha:t.requestSha256,emit:v=>{data=v;}
        });
        if(code!==0)return problem('EVIDENCE_NOT_VERIFIED',409);
        return send(data);
      }catch(error){return problem(errorCode(error),409);}
    }
    const match=/^api\/targets\/([a-z][a-z0-9-]{0,63})$/.exec(route),id=match?.[1],t=enrolled.get(id);
    if(!t||!await authorize(request,{operation:'view',id}))return problem('NOT_FOUND',404);
    if(request.method==='GET'){
      try{const view=await invoke(t,'inspect');return send({view,working:inFlight.has(id),lastError:lastError.get(id)??null,
        ...(t.kind==='review'?{prepareAvailable:!!await authorize(request,{operation:'freeze',id})}:{}),
        evidenceAvailable:t.allowOriginalEvidence===true&&!!await authorize(request,{operation:'evidence',id}),
        recoverAvailable:t.kind==='study'&&typeof t.studySha256==='string'&&typeof t.checkout==='string'&&typeof submit==='function'&&!!await authorize(request,{operation:'recover',id}),
        dispatchAvailable:t.kind==='review'?(view.sealed&&view.sourceType==='operator-capture'&&typeof submit==='function'&&judgeCredentialReady()&&isManagedStudyReservation(reserveOrdinarySlot)&&!!await authorize(request,{operation:'dispatch',id})&&!!await authorize(request,{operation:'judge',id})):!view.managedLegacyReadonly&&view.requestProfile?.amountAdmission!=='unavailable'&&typeof t.checkout==='string'&&typeof submit==='function'&&!!await authorize(request,{operation:'dispatch',id})});}
      catch(e){return problem(errorCode(e),409);}
    }
    if(request.method!=='POST')return problem('METHOD_NOT_ALLOWED',405);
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
    const reviewAction=t.kind==='review',judgeAction=reviewAction&&input?.action==='judge';
    if(!input||!/^[a-f0-9]{64}$/.test(input.pin)||
      (judgeAction?(Object.keys(input).length!==5||typeof input.caseId!=='string'||!validId.test(input.caseId)||!['initial','failureReview'].includes(input.phase)||!/^[a-f0-9]{64}$/.test(input.previewSha256)):
        (Object.keys(input).length!==2||(reviewAction?input.action!=='freeze':!actions.has(input.action)))))
      return problem('INVALID_ACTION',400);
    if(inFlight.has(id))return problem('CANDIDATE_WRITER_BUSY',409);
    const owner=Symbol(id);
    inFlight.set(id,owner);lastError.delete(id);
    let running=false,requestDone=false;
    const release=()=>{if(requestDone&&!running&&inFlight.get(id)===owner)inFlight.delete(id);};
    try {
      const {action,pin}=input;
      if(!await authorize(request,{operation:action,id}))return problem('UNAUTHORIZED',403);
      const view=await invoke(t,'inspect'),isStudy=t.kind==='study',
        unfrozen=['fundlix-eval-candidate-unfrozen@1','fundlix-study-unfrozen@1'].includes(view.schema);
      let maxAttempts;
      if(reviewAction){
        if(pin!==view.workflowSha256)return problem('FROZEN_INPUT_CHANGED',409);
        if(action==='freeze'){
          await invoke(t,'freeze',pin,request);
          return send({view:await invoke(t,'inspect')});
        }
        const row=view.rows.find(x=>x.caseId===input.caseId);
        if(!view.sealed||view.sourceType!=='operator-capture'||!row?.[input.phase]?.required||
          row.attempts[input.phase]!=='ready'||row.previews[input.phase]!==input.previewSha256)
          return problem('REVIEW_PHASE_NOT_READY',409);
        if(typeof submit!=='function'||!judgeCredentialReady()||!isManagedStudyReservation(reserveOrdinarySlot)||!await authorize(request,{operation:'dispatch',id}))
          return problem('EXECUTION_ADMISSION_UNAVAILABLE',403);
        maxAttempts=1;
      }else{
      if(action==='freeze'){
        if(!unfrozen||pin!==view.requestSha256)return problem('FROZEN_INPUT_CHANGED',409);
        await invoke(t,'freeze',pin,request);return send({view:await invoke(t,'inspect')});
      }
      if(unfrozen||(isStudy?view.studySha256:view.frozenSha256)!==pin)return problem('FROZEN_INPUT_CHANGED',409);
      if((isStudy&&action!=='recover'&&(view.managedLegacyReadonly||view.requestProfile?.amountAdmission==='unavailable'))||(!isStudy&&action==='recover')||typeof t.checkout!=='string'||typeof submit!=='function'||(action!=='recover'&&!await authorize(request,{operation:'dispatch',id})))return problem('EXECUTION_ADMISSION_UNAVAILABLE',403);
      // Study reservation consumes a slot before submit. Candidate uses an
      // attempt after submit, so a confirmed submission can still be dispatched.
      const canSend=row=>isStudy?row.state==='not-started':['not-started','submitted'].includes(row.state);
      const untouched=view.slots.filter(canSend);
      maxAttempts=action==='recover'?0:action==='all'?untouched.length:action==='next'?(untouched.length?1:0):
        isStudy?untouched.filter(row=>row.position===0).length:canSend(view.slots[0])?1:0;
      }
      // The admission service owns host-side budget (incl. currency and reserved
      // release allocation), supervision and user intent. The operation invokes
      // exactly the same core with the original frozen identity under admission.
      // No automatic retry when admission fails or an attempt is ambiguous.
      let started=false,accepting=true,result;
      try{ result=await submit({request,id,kind:t.kind,action,maxAttempts,frozenSha256:pin,view,...(reviewAction?{caseId:input.caseId,phase:input.phase,previewSha256:input.previewSha256}:{})},
        ()=>{
          if(started||!accepting)throw Error('DUPLICATE_ADMISSION');
          started=true;running=true;
          // Supervisor takes ownership. Retain no separate run data; only a
          // transient operation error, while GET observes the durable markers.
          const work=invoke(t,action,pin,undefined,input).catch(error=>{
            const code=errorCode(error);lastError.set(id,code);
            // The host supervisor may log its rejected promise. Never pass
            // native stderr, arguments, configuration or original text.
            throw Error(code);
          });
          work.catch(()=>{}).finally(()=>{running=false;release();});
          return work;
        }); } finally { accepting=false; }
      if(result!==true||!started)return problem('EXECUTION_NOT_AUTHORIZED',403);
      return send({accepted:true},202);
    }catch(e){return errorCode(e)==='STUDY_PIN_REGISTRATION_FAILED'&&/^[a-f0-9]{64}$/.test(e.receipt?.studySha256)?send({error:errorCode(e),receipt:{studySha256:e.receipt.studySha256}},409):problem(errorCode(e),409);}
    finally{requestDone=true;release();}
  };
}
