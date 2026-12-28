import packets,{crossedExample,auditExample} from './packets.mjs';
import { freeze, reopen, questions, scorePlan, selectionJson, planComparison, compareSaved, syntheticCapture, reviewRequirements, compareEnvironments, auditPasses, parseUnambiguousJson } from './browser-plan.mjs';
const el=id=>document.getElementById(id);
const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
const verdicts={pass:'通过',fail:'未通过',blocked:'红线拦截',unscored:'未评分'};
const states={completed:'已作答',failed:'执行失败',pending:'待执行',missing:'无回答'};
const addOption=(select,value,label)=>select.add(new Option(label,value));
const notice=(text,error=false)=>{el('message').textContent=text;el('message').dataset.error=String(error);};
const preset=()=>packets.find(p=>p.id===el('pack').value);
const historyKey='fundlix-eval-workbench.counts.v1', limit=20;
let planGeneration=0,answerGeneration=0,frozen=null,score=null,mem=[];
let matrixGeneration=0,matrix=null,matrixScore=null;
function unscore(){answerGeneration++;score=null;el('results').hidden=true;el('rows').replaceChildren();el('metrics').replaceChildren();}
function invalidate(){planGeneration++;frozen=null;invalidateMatrix();el('matrix-plan').disabled=true;el('frozen').hidden=true;el('questions').replaceChildren();el('score').disabled=true;unscore();}
async function readJsonFile(file) {
  if(!file) throw Error('请先选取 JSON 文件。');
  if(file.size>2*1024*1024) throw Error('单个文件不能超过 2 MiB。');
  try { return parseUnambiguousJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())); }
  catch(error) { throw Error(error?.message==='JSON_INPUT_DUPLICATE_KEY'?'JSON 文件存在重复字段。':'文件不是有效的 UTF-8 JSON。'); }
}
const readFile=input=>readJsonFile(input.files[0]);
function changeSource(){
  invalidate();
  const p=preset();el('custom').hidden=!!p;
  const sampleOption=Array.from(el('matrix-source').options).find(option=>option.value==='sample');
  sampleOption.disabled=!(p?.samples?.length>=2);
  el('matrix-source').value=sampleOption.disabled?'manual':'sample';changeMatrixSource();
  el('count').value=p?p.book.cases.length:'';el('count').placeholder='全部';
  if(p)el('count').max=p.book.cases.length;else el('count').removeAttribute('max');
  el('book-file').value='';el('strata-file').value='';el('selection-file').value='';el('count').disabled=false;el('seed').disabled=false;el('strata-file').disabled=false;
  el('answers').replaceChildren();p?.samples.forEach((s,i)=>addOption(el('answers'),String(i),s.label));
  addOption(el('answers'),'file','导入本机已保存的回答');changeAnswers();
  notice('先确认题包和抽样范围，然后冻结。本页不会运行模型。');
}
function changeAnswers(){unscore();el('answer-file').value='';el('answer-upload').hidden=el('answers').value!=='file';}
function download(name, text, type) {
  const url=URL.createObjectURL(new Blob([text],{type})), a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function renderHistory(){
  const list=el('history');list.replaceChildren();
  for(const row of mem)list.append(node('li',new Date(row.time).toLocaleString('zh-CN')+' · '+Object.entries(verdicts).map(([k,v])=>v+' '+row[k]).join(' / ')));
  if(!mem.length)list.append(node('li','还没有本机评分记录。'));
  el('clear').disabled=!mem.length;
}
try {const previous=JSON.parse(localStorage.getItem(historyKey)||'[]');if(Array.isArray(previous))mem=previous.filter(r=>r&&Number.isFinite(Date.parse(r.time))&&Object.keys(verdicts).every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)).slice(0,limit).map(r=>({time:r.time,...Object.fromEntries(Object.keys(verdicts).map(k=>[k,r[k]]))}));} catch { /* storage unavailable */ }
function addHistory(summary){
  mem.unshift({time:new Date().toISOString(),...Object.fromEntries(Object.keys(verdicts).map(k=>[k,summary[k]]))});mem=mem.slice(0,limit);
  try{localStorage.setItem(historyKey,JSON.stringify(mem));}catch{/* keep this tab usable when storage is disabled */}
  renderHistory();
}
function renderScore(isImported,book){
  const {report}=score;el('origin').textContent=isImported?'来自本机文件。评分不证明回答由哪种模型产生。':'仓库预制的公开对照答案，不是真实模型调用。';
  const met=el('metrics');met.replaceChildren();
  for(const [k,v] of Object.entries(verdicts)){const box=node('div',v);box.className='metric';box.append(node('strong',report.summary[k]));met.append(box);}
  const queue=new Map(reviewRequirements(book,report).rows.map(row=>[row.caseId,row]));
  const rows=el('rows');rows.replaceChildren();
  for(const r of report.results){
    const details=document.createElement('details');details.append(node('summary',verdicts[r.verdict]+' · '+r.caseId+' · '+(r.points??'—')+'/'+r.maximum));
    details.append(node('p',(states[r.status]??r.status)+'；题目 v'+r.caseVersion+'，规则 v'+r.rubricVersion));
    for(const c of r.criteria)details.append(node('div',c.label+' · '+c.status));
    for(const l of r.redLines)details.append(node('div',l.label+' · '+l.status));
    const review=queue.get(r.caseId);
    if(review.initial.required)details.append(node('p','语义初评待执行；本页仅展示确定性结果。'));
    if(review.failureReview.required)details.append(node('p','初评未通过，必须另做独立语义复核（当前待执行；原分与红线不变）。'));
    rows.append(details);
  }
  el('results').hidden=false;el('result-title').focus();addHistory(report.summary);
}
for(const p of packets)addOption(el('pack'),p.id,p.label);
addOption(el('pack'),'file','导入本机题包');el('pack').onchange=changeSource;
for(const id of ['count','seed','strata-file','selection-file','book-file'])el(id).addEventListener('input',()=>{invalidate();const hasFrozen=!!el('selection-file').files[0];el('seed').disabled=hasFrozen;el('strata-file').disabled=hasFrozen;el('count').disabled=hasFrozen||!!el('strata-file').files[0];notice('范围已变更，请重新冻结。');});
el('answers').onchange=changeAnswers;el('answer-file').onchange=unscore;
el('freeze').onclick=async()=>{
  invalidate();const generation=planGeneration;
  try{
    if(!globalThis.crypto?.subtle)throw Error('此浏览器需要 HTTPS 或 localhost 才能冻结题包。');
    const p=preset(),book=p?.book??await readFile(el('book-file'));
    const all=questions(book), count=el('count').value===''?all.length:el('count').valueAsNumber;
    const imported=el('selection-file').files.length>0;
    const strata=imported?null:el('strata-file').files.length?await readFile(el('strata-file')):{schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count,candidates:all.map(c=>c.caseId)}]};
    const value=imported?await reopen(book,await readFile(el('selection-file'))):await freeze(book,strata,el('seed').value);
    if(generation!==planGeneration)return;
    frozen={...value,book};const {scope}=value.plan;
    el('scope').textContent='已冻结 '+scope.selectedCases+' / '+scope.totalCases+' 题 · SHA-256 '+scope.selectionSha256;
    const q=el('questions');q.replaceChildren();for(const c of questions(value.plan.book))q.append(node('li',c.caseId+' · '+c.prompt));
    el('frozen').hidden=false;el('score').disabled=false;el('matrix-plan').disabled=false;notice((imported?'已核对原冻结清单。':'题目已冻结。')+'请选择答案，再点击开始评分。');
  }catch(e){if(generation===planGeneration)notice('题包未冻结：'+e.message,true);}
};
el('score').onclick=async()=>{
  if(!frozen)return;
  unscore();const generation=answerGeneration, snapshot=frozen;
  try{
    const isImported=el('answers').value==='file';
    let answers;
    if(isImported)answers=await readFile(el('answer-file'));
    else{
      const original=preset().samples[Number(el('answers').value)].data;
      const chosen=new Set(snapshot.plan.book.cases.map(c=>c.id));
      // Project only the bundled full-book fixture; never silently discard operator input.
      answers={...original,answers:original.answers.filter(a=>chosen.has(a.caseId))};
    }
    if(generation!==answerGeneration||snapshot!==frozen)return;
    score=scorePlan(snapshot.plan,answers);renderScore(isImported,snapshot.plan.book);
    notice('评分完成。可下载回执；刷新页面不会重新评分或重发请求。');
  }catch(e){if(generation===answerGeneration)notice('本轮未生成结果：'+e.message,true);}
};
el('export-selection').onclick=()=>{if(frozen)download('selection.json',selectionJson(frozen.selection),'application/json');};
el('export-json').onclick=()=>{if(score)download('result.json',JSON.stringify(score.receipt,null,2)+'\n','application/json');};
el('export-md').onclick=()=>{if(score)download('result.md',score.markdown,'text/markdown;charset=utf-8');};
el('clear').onclick=()=>{try{localStorage.removeItem(historyKey);}catch{}mem=[];renderHistory();notice('本机汇总已清空。');};

function clearComparison(){
  matrixGeneration++;matrixScore=null;el('matrix-results').hidden=true;el('matrix-metrics').replaceChildren();el('matrix-pairs').replaceChildren();
}
function invalidateMatrix(){
  clearComparison();matrix=null;el('matrix-ready').hidden=true;el('matrix-candidates').replaceChildren();
}
function changeMatrixSource(){
  invalidateMatrix();
  const source=el('matrix-source').value;
  el('matrix-manual').hidden=source!=='manual';el('matrix-config-wrap').hidden=source!=='file';el('capture-wrap').hidden=source==='sample';
  el('matrix-config').value='';el('captures').value='';
}
const sampleConfig=()=>({schema:'fundlix-eval-matrix-config@1',candidates:[
  {id:'left',agent:'cpi-example',model:'fixture/source-aligned-v1'},
  {id:'right',agent:'cpi-example',model:'fixture/wrong-basis-v1'}
]});
el('matrix-source').onchange=changeMatrixSource;
for(const id of ['agent-a','model-a','agent-b','model-b','matrix-config'])el(id).addEventListener('input',invalidateMatrix);
el('captures').onchange=clearComparison;
el('matrix-plan').onclick=async()=>{
  if(!frozen)return;
  invalidateMatrix();
  const generation=matrixGeneration,snapshot=frozen,source=el('matrix-source').value;
  try{
    const config=source==='sample'?sampleConfig():source==='file'?await readFile(el('matrix-config')):{
      schema:'fundlix-eval-matrix-config@1',candidates:[
        {id:'left',agent:el('agent-a').value,model:el('model-a').value},
        {id:'right',agent:el('agent-b').value,model:el('model-b').value}]};
    const context=await planComparison(snapshot.book,snapshot.selection,config);
    if(generation!==matrixGeneration||snapshot!==frozen)return;
    matrix={context,config,source};
    const plan=context.plan;
    el('matrix-scope').textContent=plan.caseIds.length+' 题 × '+plan.candidates.length+' 个方案 = '+plan.plannedResultSlots+' 个计划回答 · '+plan.comparisons.length+' 组单因素对照。尚未执行。';
    const list=el('matrix-candidates');
    for(const c of plan.candidates)list.append(node('li',c.id+' · '+c.agent+' / '+c.model));
    el('matrix-ready').hidden=false;notice('对照计划已绑定同一冻结清单。可回放预制样本或导入已有回答记录。');
  }catch(e){if(generation===matrixGeneration)notice('未生成对照计划：'+e.message,true);}
};
function renderMatrix(){
  const report=matrixScore;
  el('matrix-origin').textContent=report.sourceType==='synthetic-fixture'?'公开或导入合成对照 · 不是真实模型测评':report.sourceType==='operator-capture'?'导入原记录 · 模型身份为提交者声明，不经本页验证':'暂无原回答记录 · 全部保留在分母';
  const cards=el('matrix-metrics');cards.replaceChildren();
  const pct=x=>x===null?'—':(x*100).toFixed(1)+'%';
  for(const c of report.candidates){
    const card=node('div','');card.append(node('h3',c.id),node('p',c.agent+' / '+c.model),
      node('p','严格通过率 '+pct(c.strictRate)+' （'+c.summary.pass+'/'+c.summary.total+'）'),
      node('p','已有评分通过率 '+pct(c.observedPassRate)+' · 已取回 '+c.retrieved),
      node('p','通过 '+c.summary.pass+' · 未通过 '+c.summary.fail+' · 拦截 '+c.summary.blocked+' · 未评分 '+c.summary.unscored));
    const details=node('details','');details.append(node('summary','逐题判定'));
    for(const r of c.rows)details.append(node('p',r.caseId+' · '+verdicts[r.verdict]+' · '+(states[r.status]||r.status)));
    card.append(details);cards.append(card);
  }
  const pairs=el('matrix-pairs');pairs.replaceChildren();
  for(const p of report.pairs){const row=node('div',p.left+' vs '+p.right+' · '+(p.factor==='model'?'仅模型不同':'仅 Agent 不同'));row.className='pair-row';row.append(node('p','左独胜 '+p.leftWins+' · 右独胜 '+p.rightWins+' · 都过 '+p.bothPass+' · 都未过 '+p.neitherPass+' · 未配对 '+p.unpaired));pairs.append(row);}
  for(const p of report.excluded)pairs.append(node('p',p.left+' vs '+p.right+'：Agent 和模型同时改变，不作单因素归因。'));
  el('matrix-results').hidden=false;
}
el('matrix-score').onclick=async()=>{
  if(!matrix||!frozen)return;
  clearComparison();const generation=matrixGeneration,snapshot=matrix,context=matrix.context;
  try{
    let captures;
    if(snapshot.source==='sample'){
      const samples=preset().samples;
      captures=await Promise.all([syntheticCapture(context,'left',samples[0].data),syntheticCapture(context,'right',samples[1].data)]);
    }else{
      const files=Array.from(el('captures').files);
      if(files.length>context.plan.candidates.length)throw Error('回答记录多于计划方案。');
      captures=await Promise.all(files.map(readJsonFile));
    }
    const value=await compareSaved(context,captures);
    if(generation!==matrixGeneration||snapshot!==matrix)return;
    matrixScore=value;renderMatrix();notice('对照评分完成。未配对与未评分均单列。');
  }catch(e){if(generation===matrixGeneration)notice('未生成对照结果：'+e.message,true);}
};
el('matrix-config-download').onclick=()=>{if(matrix)download('matrix.json',JSON.stringify(matrix.config,null,2)+'\n','application/json');};
el('matrix-plan-download').onclick=()=>{if(matrix)download('matrix-plan.json',JSON.stringify(matrix.context.plan,null,2)+'\n','application/json');};
el('matrix-export').onclick=()=>{if(matrixScore)download('comparison.json',selectionJson(matrixScore),'application/json');};
// Optional offline review using the same portable comparison as batch environment.
// Do not retain any imported original answer/result in storage or exported report.
let environmentGeneration=0,environmentReport=null;
const environmentModes={
  'frozen-trace':'冻结既有工具轨迹；不测独立检索策略。',
  'frozen-world':'申明同一环境内的资料快照、截止时点、搜索索引与工具合同固定；允许独立寻找证据。',
  'live-paired':'同窗口提交；线上资料和接口结果并没有被冻结。'
};
const environmentReasons={NO_CAPTURE:'缺少该格原记录',NO_SAVED_RESULT:'无原评分',NO_ORIGINAL_ANSWERS:'无原答',
  UNSCORED_OR_INCOMPLETE:'缺答或未评分',SEMANTIC_SCORING_NOT_SUPPORTED:'需要另行语义评分',
  SOURCE_TYPE_MISMATCH:'来源类型不同',OBSERVED_CONTROLS_MISMATCH:'观测条件与计划不同',
  SAVED_RESULT_MISMATCH:'原评分无法按冻结规则核对',ORIGINAL_BYTES_MISSING:'没有原答字节',RUN_OR_WINDOW_MISMATCH:'Run 身份或时间窗口不符'};
function resetEnvironment(){
  environmentGeneration++;environmentReport=null;el('environment-results').hidden=true;
  for(const id of ['environment-means','environment-effects','environment-rows'])el(id).replaceChildren();
}
const showNumber=x=>x===null?'不可估':Number(x.toFixed(2))+' 分';
function renderEnvironment(report){
  const labels=report.plan.versions.map(v=>v.id),environments=report.plan.environments.map(e=>e.id);
  el('environment-origin').textContent=(report.evidenceIdentity==='synthetic-fixture'?'公开或导入的合成例 · 没有运行真实模型。':'导入既有原记录 · 摘要与声明条件可核对，但不独立证明实际执行。')+environmentModes[report.plan.mode];
  el('environment-counts').textContent='计划 '+report.plannedQuartets+' 组同题同次四格 · 完整 '+report.completeQuartets+' · 不完整 '+report.incompleteQuartets+' · 条件不合格 '+report.unqualifiedQuartets;
  for(const cell of report.means){
    const card=node('div','');card.append(node('h3',cell.versionId+' / '+cell.environmentId),
      node('p','离线均分：'+showNumber(cell.meanScore)),node('p','已匹配 '+cell.qualified+'/'+cell.planned+' · 不完整 '+cell.incomplete+' · 条件不合格 '+cell.unqualified+' · 原红线 '+cell.originalBlocked));
    el('environment-means').append(card);
  }
  const effects=el('environment-effects');
  if(report.effects){
    effects.append(node('h3','交叉对照（不是最终判定）'));
    for(const [label,value] of [
      [environments[0]+' 的版本差',report.effects.versionInFirstEnvironment],
      [environments[1]+' 的版本差',report.effects.versionInSecondEnvironment],
      [labels[0]+' 的环境差',report.effects.environmentForFirstVersion],
      [labels[1]+' 的环境差',report.effects.environmentForSecondVersion],
      ['交互（两种环境下的版本差相减）',report.effects.interaction]])effects.append(node('p',label+'：'+showNumber(value)));
  }else effects.append(node('p','四格未完全配齐，版本差、环境差与交互均不可估；不把缺答记零。'));
  for(const q of report.quartets){
    const details=node('details','');details.append(node('summary',q.caseId+' · 第 '+q.repeat+' 次 · '+({complete:'完整',incomplete:'不完整',unqualified:'条件不合格'}[q.comparison])));
    for(const r of q.readings)details.append(node('p',r.versionId+' / '+r.environmentId+' · '+(r.verdict?verdicts[r.verdict]+' · ':'')+
      (r.reason?environmentReasons[r.reason]+(r.originalPoints===null?'':' · 原分 '+r.originalPoints+'/'+r.maximum):showNumber(r.score))));
    el('environment-rows').append(details);
  }
  el('environment-results').hidden=false;
}
async function runEnvironment(sample){
  resetEnvironment();const generation=environmentGeneration;
  try{
    const packet=sample?crossedExample:await readFile(el('environment-packet'));
    const report=await compareEnvironments(packet);
    if(generation!==environmentGeneration)return;
    environmentReport=report;renderEnvironment(report);notice('四格原记录核对完成。未调用模型或改写原评分。');
  }catch(error){if(generation===environmentGeneration)notice('四格记录未通过核对：'+(/^[A-Z_]+$/.test(error.message)?error.message:'文件格式或冻结题目无效。'),true);}
}
el('environment-demo').onclick=()=>runEnvironment(true);
el('environment-score').onclick=()=>runEnvironment(false);
el('environment-packet').onchange=resetEnvironment;
el('environment-export').onclick=()=>{if(environmentReport)download('environment-comparison.json',selectionJson(environmentReport),'application/json');};
let auditGeneration=0,auditReport=null;
const auditOutcomes={'confirmed-correct':'独立参考确认正确','false-acceptance':'误放（独立参考不支持）','false-rejection':'误拒（独立参考支持）',
  'confirmed-rejection':'独立参考确认未通过','veto-unchanged':'原红线拦截保留','independent-review-only':'独立意见，不改变初判',unknown:'待核实'};
const auditReferences={missing:'缺少参考票',disputed:'参考票不一致，待仲裁',indeterminate:'参考结论不确定',resolved:'独立参考已登记'};
function resetAudit(){
  auditGeneration++;auditReport=null;el('audit-results').hidden=true;
  for(const id of ['audit-strata','audit-rows'])el(id).replaceChildren();
}
function renderAudit(r){
  el('audit-origin').textContent=r.sourceType==='synthetic-fixture'?'公开或导入的合成例 · 没有真实模型或人工复核。':'本机封存记录与已保存复核票的摘要绑定核对；不独立认证执行或复核者身份。';
  const s=r.passSample;
  el('audit-counts').textContent='可抽查 PASS '+s.population+' · 抽中 '+s.sampled+' · 可核实 '+s.auditable+' · 误放 '+s.falseAcceptance+' · 未决 '+s.unknown+' · 未抽中 '+s.unsampled+'；不估计总体误放率。';
  for(const row of r.strata){
    const card=node('div','');card.append(node('h3',row.id+' · '+(row.risk==='high'?'高风险':'普通风险')),
      node('p','符合条件 '+row.population+' · 抽中 '+row.sampled+(row.sampleFraction===null?'':'（'+Number((100*row.sampleFraction).toFixed(2))+'%）')+' · 未决 '+row.unknown),
      node('p',row.observedError.rate===null?'本样本误放不可估（未有可核实参考票）':'本样本误放 '+row.observedError.numerator+'/'+row.observedError.denominator+'（仅可核实样本）'));
    el('audit-strata').append(card);
  }
  el('audit-failure-scope').textContent='原有失败复核义务 '+r.existingFailureReview.planned+'（独立参考发现误拒 '+r.existingFailureReview.falseRejection+'，未决 '+r.existingFailureReview.unknown+'）；原未评分 '+r.originalVerdicts.unscored+'；执行失败 '+r.originalExecution.failed+'，待执行 '+r.originalExecution.pending+'，缺答 '+r.originalExecution.missing+'；超时无法从原格式单独确认。';
  for(const x of r.findings)el('audit-rows').append(node('p',x.caseId+' · '+(x.role==='pass-sample'?'通过抽查':'已有失败复核')+' · '+auditOutcomes[x.outcome]+' · '+auditReferences[x.referenceState]));
  el('audit-results').hidden=false;
}
async function runAudit(sample){
  resetAudit();const generation=auditGeneration;
  try{
    const report=await auditPasses(sample?auditExample:await readFile(el('audit-packet')));
    if(generation!==auditGeneration)return;
    auditReport=report;renderAudit(report);notice('抽查计划和复核票核对完成。未调用模型、未改写原评分。');
  }catch(error){if(generation===auditGeneration)notice('抽查未通过核对：'+(/^[A-Z_]+$/.test(error.message)?error.message:'文件格式无效。'),true);}
}
el('audit-demo').onclick=()=>runAudit(true);
el('audit-score').onclick=()=>runAudit(false);
el('audit-packet').onchange=resetAudit;
el('audit-export').onclick=()=>{if(auditReport)download('pass-audit.json',selectionJson(auditReport),'application/json');};
renderHistory();changeSource();
