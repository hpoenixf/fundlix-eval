const el=id=>document.getElementById(id);
const node=(tag,text)=>{const item=document.createElement(tag);item.textContent=text;return item;};
const allowed=['first','next','all'];
const labels={'not-started':'未执行',submitted:'已提交','submission-unconfirmed':'提交待核对','send-unknown':'发送未知 · 不重发','sent-awaiting-readback':'等待原答','no-scored-readback':'原答不可评分','unverified-capture':'证据未通过核对',scored:'已评分'};
const verdict={pass:'通过',fail:'未通过',blocked:'红线拦截',unscored:'未评分'};
let current=null,busy=false,generation=0,readEpoch=0,readSequence=0,appliedSequence=0,disposed=false,timer,evidenceNonce=0,displayedEvidence;
const message=(value,error=false)=>{el('message').textContent=value;el('message').dataset.error=String(error);};
const route=()=> './api/targets/'+encodeURIComponent(el('target').value);
async function request(path,options){
  const result=await fetch(path,{...options,cache:'no-store',credentials:'same-origin'});
  const value=await result.json();
  if(!result.ok)throw Error((value.error||'读取失败')+(value.receipt?.studySha256?'；需登记原冻结指纹 '+value.receipt.studySha256:''));
  return value;
}
function clearEvidence(){
  evidenceNonce++;
  if(displayedEvidence===undefined)return;
  displayedEvidence=undefined;
  el('original-evidence').hidden=true;el('original-evidence').replaceChildren();
}
const currentPin=()=>current?.view?.studySha256??current?.view?.frozenSha256;
async function showEvidence(row,isStudy){
  if(disposed||!current?.evidenceAvailable||row.state!=='scored')return;
  clearEvidence();
  const nonce=evidenceNonce,g=generation,pin=currentPin(),panel=el('original-evidence');
  displayedEvidence={pin,runId:row.runId,answerSha256:row.evidence.answerSha256,reportSha256:row.evidence.reportSha256};panel.hidden=false;panel.append(node('p','正在读取这一题的原始问答…'));
  panel.focus?.({preventScroll:true});panel.scrollIntoView?.({block:'nearest'});
  const active=()=>!disposed&&nonce===evidenceNonce&&g===generation&&evidenceStillCurrent();
  try{
    const path=route()+'/evidence/'+(isStudy?encodeURIComponent(row.role)+'/':'')+encodeURIComponent(row.caseId);
    const value=await request(path);
    if(!active())return;
    if(value.schema!=='fundlix-eval-original-answer@1'||value.frozenSha256!==pin||value.runId!==row.runId||
      value.answerSha256!==row.evidence?.answerSha256||value.reportSha256!==row.evidence?.reportSha256)throw Error('原答指纹不同');
    const result=node('p','判定：'+(verdict[value.verdict]??value.verdict)+(value.points!==null?' · '+value.points+'/'+value.maximum:''));
    panel.replaceChildren(node('h3','核实原始问答 · '+value.caseId),node('p','原 Run ID '+value.runId),result);
    if(value.fields)panel.append(node('p',Object.entries({value:'答案',basis:'口径',references:'引用'}).map(([key,label])=>label+'：'+(value.fields[key]===true?'符合':value.fields[key]===false?'不符':'未判')).join(' · ')));
    panel.append(node('h4','原问题'),node('pre',value.question),node('h4','原回答'),node('pre',value.answer));
    const hashes=node('details','');hashes.append(node('summary','原始证据指纹'),node('p','问题 '+value.promptSha256),node('p','答案 '+value.answerSha256),node('p','报告 '+value.reportSha256));
    const close=node('button','关闭原答');close.type='button';close.onclick=clearEvidence;
    panel.append(hashes,close);
  }catch(e){if(active())panel.replaceChildren(node('p','原答不可核实或权限失效。不会重新发送问题。'));}
}
function originalButton(details,row,isStudy){
  if(!current?.evidenceAvailable||row.state!=='scored'||!row.evidence?.answerSha256)return;
  const button=node('button','查看已核实问答');button.type='button';button.onclick=()=>showEvidence(row,isStudy);details.append(button);
}
function evidenceStillCurrent(){
  const identity=displayedEvidence;
  return !!identity&&identity.pin===currentPin()&&current?.evidenceAvailable&&current.view?.slots?.some(row=>row.state==='scored'&&
    row.runId===identity.runId&&row.evidence?.answerSha256===identity.answerSha256&&row.evidence?.reportSha256===identity.reportSha256);
}
function paint(){
  const view=current?.view,study=['fundlix-study-view@1','fundlix-study-unfrozen@1'].includes(view?.schema),
    unfrozen=['fundlix-eval-candidate-unfrozen@1','fundlix-study-unfrozen@1'].includes(view?.schema),frozen=!!view&&!unfrozen;
  if(displayedEvidence!==undefined&&!evidenceStillCurrent())clearEvidence();
  el('freeze').hidden=!unfrozen;el('freeze').disabled=busy;
  el('run').hidden=!frozen;el('report').hidden=!frozen;
  el('scope').textContent=view?'候选 '+view.candidateSha+(unfrozen?(study?' · '+view.planned+' 个计划回答 · '+view.models.map(m=>m.model).join(' / '):' · '+view.version):study?' · Study SHA-256 '+view.studySha256:' · 冻结 SHA-256 '+view.frozenSha256):'';
  el('execute-controls').hidden=study&&!current?.dispatchAvailable;el('study-pairs').hidden=!study;el('recover').hidden=!study||!current?.recoverAvailable;
  el('budget').hidden=true;
  const bound=view?.requestProfile,limitText=bound?'每题最多 '+bound.maxModelRequests+' 次模型请求、'+bound.maxOutputTokens+' 个输出 Token。'+(bound.amountAdmission==='host-reservation-required'?'每题须通过原账本共享金额预留，未获准不会派发。':'金额准入尚未接入；不会发起真实请求。'):'';
  el('prepare-hint').textContent=unfrozen?'冻结只准备题目和校验输入，不消耗模型额度。'+limitText:'';
  if(!frozen)return;
  const met=el('metrics');met.replaceChildren();
  if(study){
    for(const model of view.models){
      const box=node('div',model.role+' · '+model.model);box.className='metric';
      const {planned,submitted,retrieved,passed,pending,observedRequests}=model.summary;
      box.append(node('strong',passed+'/'+planned),node('p','已提交 '+submitted+' · 已取回 '+retrieved+' · 待确认 '+pending+' · 有诊断 '+observedRequests));
      met.append(box);
    }
    const budget=el('budget');budget.replaceChildren();
    if(view.budget){
      budget.hidden=false;
      budget.append(node('h3','本研究费用估算'));
      if(view.budget.schema==='fundlix-study-budget-preview@1'){
        const usd=amount=>amount===null?'暂无可核实费用':'$'+(amount/1000000).toFixed(6);
        budget.append(node('p','普通日预算配置 '+usd(view.budget.ordinaryLimitMicrosUsd)+' · 发版预留 '+usd(view.budget.releaseReservedMicrosUsd)+'。配置目标，不是剩余额度。'));
        for(const model of view.budget.models)budget.append(node('p',model.model+'：'+usd(model.estimatedObservedMicrosUsd)+' · '+model.observed+' 个已有计量 · '+model.unknown+' 个费用未知'));
        budget.append(node('p','只估算该研究已核实原答的用量；不是当日账单，也不是执行许可。'));
      }else budget.append(node('p','费用策略暂不可读；仅展示原结果，不把费用未知记为零。'));
    }
    el('execution').textContent=current.dispatchAvailable?
      (limitText||'由主机预算和授权接纳后推进原 Study；只取回原答案不发送新请求。'):(bound?limitText:view.managedLegacyReadonly?('历史未限额 Study 不能发起新请求。'+(current.recoverAvailable?'可只取回原答。':'仅可查看原结果。')):'读取已登记的多模型 Study；未登记执行权限。此页查看不触发任何模型。');
    const blocked=busy||current.working||!current.dispatchAvailable;
    for(const action of allowed)el(action).disabled=blocked||!el('confirm').checked;
    el('recover').disabled=busy||current.working||!current.recoverAvailable;el('first').textContent='开始各模型首题';
    const rows=el('rows');rows.replaceChildren();
    for(const row of view.slots){
      const details=node('details','');details.append(node('summary',row.role+' · '+row.caseId+' · '+labels[row.state]+(row.verdict?' · '+verdict[row.verdict]:'')),node('p','原 Run ID：'+row.runId));
      if(row.evidence)details.append(node('p','原报告 SHA-256：'+row.evidence.reportSha256),node('p','原答 SHA-256：'+(row.evidence.answerSha256??'无核实原答')));
      if(row.reservation)details.append(node('p','原槽金额预留 $'+(row.reservation.maximumMicrosUsd/1000000).toFixed(6)+' · '+row.reservation.day+' · '+({ 'held-unknown':'费用待核，保留额度','verified-usage':'原用量已核实估算','wire-bound-violation':'实际边界异常，停止新增执行'}[row.reservation.state]??'未确认')));
      originalButton(details,row,true);rows.append(details);
    }
    const pairs=el('study-pairs');pairs.replaceChildren(node('h3','Study 配对'));
    for(const pair of view.pairs){
      const block=node('div',pair.left+' vs '+pair.right+' · '+(pair.state==='comparable'?'同研究配对':'不可比较：'+pair.reason));block.className='pair-row';
      if(pair.state==='comparable'){
        if(pair.unverifiedControls)block.append(node('p','实际调用条件尚未全部核实。'));
        for(const [group,v] of Object.entries(pair.byGroup))block.append(node('p',group+'：左独胜 '+v.leftWins+' · 右独胜 '+v.rightWins+' · 同判 '+v.ties+' · 未配对 '+v.unpaired));
      }
      pairs.append(block);
    }
    return;
  }
  for(const [key,label] of [['planned','冻结'],['sent','确认完成'],['retrieved','已取回证据'],['passed','通过'],['blocked','拦截'],['unscored','未评分']]){
    if(view.summary[key]===undefined)continue;const box=node('div',label);box.className='metric';box.append(node('strong',view.summary[key]));met.append(box);
  }
  const list=el('rows');list.replaceChildren();
  for(const row of view.slots){const details=document.createElement('details');details.append(node('summary',row.caseId+' · '+(labels[row.state]||row.state)+(row.verdict?' · '+verdict[row.verdict]:'')),node('p','原 Run ID：'+row.runId));
    if(row.evidence)details.append(node('p','得分 '+(row.evidence.points??'—')+'/'+row.evidence.maximum),
      node('p','原答摘要 SHA-256：'+row.evidence.answerSha256),
      node('p','报告摘要 SHA-256：'+row.evidence.reportSha256));
    originalButton(details,row,false);list.append(details);}
  el('first').textContent='开始首题';
  const blocked=busy||current.working||!current.dispatchAvailable||!el('confirm').checked;
  for(const action of allowed)el(action).disabled=blocked;
  const threshold=view.summary.minQualified===undefined?'':'本轮至少 '+view.summary.minQualified+' 题通过（'+view.summary.minPassRateBps/100+'%），仍须满足原始证据与正式验收要求。';
  el('execution').textContent=threshold+(current.dispatchAvailable?'通过主机已有预算与权限检查后方可执行。':'尚无已授权执行入口，可以冻结或查看 CLI 的原运行。');
}
async function refresh({quiet=false}={}){
  if(disposed||!el('target').value)return;
  const g=generation,epoch=readEpoch,sequence=++readSequence;
  const valid=()=>!disposed&&g===generation&&epoch===readEpoch&&sequence>appliedSequence;
  try{
    const value=await request(route());
    if(!valid())return;
    appliedSequence=sequence;current=value;paint();
    if(!busy&&!quiet)message(value.lastError?'本次推进未确认：'+value.lastError+'。已重新核对原运行。':value.working?'执行中，原账本持续更新。':'已核对原运行。',!!value.lastError);
  }catch(e){if(valid()){if(displayedEvidence!==undefined)clearEvidence();if(!busy&&!quiet)message('暂时未取到运行回执：'+e.message,true);}}
}
async function act(action){
  if(disposed||!current||busy)return;
  const g=generation,pin=current.view.frozenSha256||current.view.studySha256||current.view.requestSha256;
  const active=()=>!disposed&&g===generation;
  // A GET begun before this operation cannot override its returned identity.
  // Reads during a long operation are useful, but the receipt invalidates those
  // in flight too. A fresh GET then reconciles the original durable run.
  readEpoch++;busy=true;el('confirm').checked=false;el('target').disabled=true;paint();message('操作已发起，进度来自原账本。');
  try{
    const result=await request(route(),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,pin})});
    if(active()){readEpoch++;current={...current,...result,working:result.accepted===true};message(result.accepted?'已由主机接纳；刷新进度只读原账本。':'已取得该次操作后的原账本回执。');}
  }catch(e){if(active()){readEpoch++;message('未确认操作结果：'+e.message+'。只刷新原运行，不自动重发。',true);}}
  finally{
    if(active()){busy=false;el('target').disabled=false;paint();await refresh({quiet:true});}
  }
}
// Periodic reads are serial: a slow successful response must not be starved
// by a new timer tick. Manual reads can overlap; only an older response than
// one already applied (or from an invalid epoch) is discarded.
function stopPoll(){clearTimeout(timer);timer=undefined;}
function schedulePoll(){
  stopPoll();
  if(disposed||!el('target').value)return;
  const g=generation;
  timer=setTimeout(async()=>{
    timer=undefined;
    await refresh();
    if(!disposed&&g===generation)schedulePoll();
  },3000);
}
el('target').onchange=()=>{generation++;readEpoch++;clearEvidence();current=null;busy=false;el('confirm').checked=false;paint();refresh();schedulePoll();};
el('confirm').onchange=paint;el('refresh').onclick=refresh;el('freeze').onclick=()=>act('freeze');
for(const action of allowed)el(action).onclick=()=>el('confirm').checked?act(action):undefined;
el('recover').onclick=()=>act('recover');
el('export').onclick=()=>{if(!current?.view?.frozenSha256&&!current?.view?.studySha256)return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(current.view,null,2)+'\n'],{type:'application/json'}));a.href=url;a.download='run-view.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
async function loadTargets(){
  const g=generation;
  try{
    const {targets}=await request('./api/targets');
    if(disposed||g!==generation)return;
    for(const target of targets)el('target').add(new Option(target.label,target.id));
    if(targets.length){
      schedulePoll();
      await refresh();
    }else message('尚无授权登记。');
  }catch(e){if(!disposed&&g===generation)message('未取得授权候选：'+e.message,true);}
}
// Attach lifetime handlers before the first network read, not after it.
window.addEventListener('pagehide',()=>{disposed=true;generation++;readEpoch++;stopPoll();clearEvidence();});
window.addEventListener('pageshow',()=>{
  if(!disposed)return;
  disposed=false;busy=false;el('target').disabled=false;el('confirm').checked=false;
  if(!el('target').value)loadTargets();
  else{refresh();schedulePoll();}
});
await loadTargets();
