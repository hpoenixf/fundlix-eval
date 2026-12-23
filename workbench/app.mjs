import packets from './packets.mjs';
import { freeze, reopen, questions, scorePlan, selectionJson } from './browser-plan.mjs';
const el=id=>document.getElementById(id);
const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
const verdicts={pass:'通过',fail:'未通过',blocked:'红线拦截',unscored:'未评分'};
const states={completed:'已作答',failed:'执行失败',pending:'待执行',missing:'无回答'};
const addOption=(select,value,label)=>select.add(new Option(label,value));
const notice=(text,error=false)=>{el('message').textContent=text;el('message').dataset.error=String(error);};
const preset=()=>packets.find(p=>p.id===el('pack').value);
const historyKey='fundlix-eval-workbench.counts.v1', limit=20;
let planGeneration=0,answerGeneration=0,frozen=null,score=null,mem=[];
function unscore(){answerGeneration++;score=null;el('results').hidden=true;el('rows').replaceChildren();el('metrics').replaceChildren();}
function invalidate(){planGeneration++;frozen=null;el('frozen').hidden=true;el('questions').replaceChildren();el('score').disabled=true;unscore();}
async function readFile(input) {
  const file=input.files[0];
  if(!file) throw Error('请先选取 JSON 文件。');
  if(file.size>2*1024*1024) throw Error('单个文件不能超过 2 MiB。');
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer())); }
  catch { throw Error('文件不是有效的 UTF-8 JSON。'); }
}
function changeSource(){
  invalidate();
  const p=preset();el('custom').hidden=!!p;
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
function renderScore(isImported){
  const {report}=score;el('origin').textContent=isImported?'来自本机文件。评分不证明回答由哪种模型产生。':'仓库预制的公开对照答案，不是真实模型调用。';
  const met=el('metrics');met.replaceChildren();
  for(const [k,v] of Object.entries(verdicts)){const box=node('div',v);box.className='metric';box.append(node('strong',report.summary[k]));met.append(box);}
  const rows=el('rows');rows.replaceChildren();
  for(const r of report.results){
    const details=document.createElement('details');details.append(node('summary',verdicts[r.verdict]+' · '+r.caseId+' · '+(r.points??'—')+'/'+r.maximum));
    details.append(node('p',(states[r.status]??r.status)+'；题目 v'+r.caseVersion+'，规则 v'+r.rubricVersion));
    for(const c of r.criteria)details.append(node('div',c.label+' · '+c.status));
    for(const l of r.redLines)details.append(node('div',l.label+' · '+l.status));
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
    frozen=value;const {scope}=value.plan;
    el('scope').textContent='已冻结 '+scope.selectedCases+' / '+scope.totalCases+' 题 · SHA-256 '+scope.selectionSha256;
    const q=el('questions');q.replaceChildren();for(const c of questions(value.plan.book))q.append(node('li',c.caseId+' · '+c.prompt));
    el('frozen').hidden=false;el('score').disabled=false;notice((imported?'已核对原冻结清单。':'题目已冻结。')+'请选择答案，再点击开始评分。');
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
    score=scorePlan(snapshot.plan,answers);renderScore(isImported);
    notice('评分完成。可下载回执；刷新页面不会重新评分或重发请求。');
  }catch(e){if(generation===answerGeneration)notice('本轮未生成结果：'+e.message,true);}
};
el('export-selection').onclick=()=>{if(frozen)download('selection.json',selectionJson(frozen.selection),'application/json');};
el('export-json').onclick=()=>{if(score)download('result.json',JSON.stringify(score.receipt,null,2)+'\n','application/json');};
el('export-md').onclick=()=>{if(score)download('result.md',score.markdown,'text/markdown;charset=utf-8');};
el('clear').onclick=()=>{try{localStorage.removeItem(historyKey);}catch{}mem=[];renderHistory();notice('本机汇总已清空。');};
renderHistory();changeSource();
