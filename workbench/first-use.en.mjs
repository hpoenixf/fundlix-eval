// An English guided view of the same public fixture and portable scoring core.
import packets from './packets.mjs';
import { freeze, workbenchStrata, questions, scorePlan, selectionJson, reviewRequirements } from './browser-plan.mjs';

const verdicts = {pass:'Pass',fail:'Fail',blocked:'Red-line block',unscored:'Unscored'};
const states = {completed:'Completed',failed:'Execution failed',pending:'Pending',missing:'Missing answer'};
const packet = packets.find(p=>p.id==='starter');

function saveFile(doc,name,text,type) {
  const url=URL.createObjectURL(new Blob([text],{type})),a=doc.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function mountFirstUse(doc,download=(name,text,type)=>saveFile(doc,name,text,type)) {
  const el=id=>doc.getElementById(id);
  const node=(tag,text)=>{const value=doc.createElement(tag);value.textContent=text;return value;};
  const notice=(text,error=false)=>{el('message').textContent=text;el('message').dataset.error=String(error);};
  let frozen=null,score=null;
  function renderScore() {
    const {report}=score;
    const metrics=el('metrics');metrics.replaceChildren();
    for(const [key,label] of Object.entries(verdicts)){
      const box=node('div',label);box.className='metric';
      box.append(node('strong',String(report.summary[key])));metrics.append(box);
    }
    const queue=new Map(reviewRequirements(frozen.plan.book,report).rows.map(row=>[row.caseId,row]));
    const rows=el('rows');rows.replaceChildren();
    for(const row of report.results){
      const details=doc.createElement('details');
      details.append(node('summary',verdicts[row.verdict]+' · '+row.caseId+' · '+(row.points??'—')+'/'+row.maximum));
      details.append(node('p',states[row.status]+'; case v'+row.caseVersion+', rubric v'+row.rubricVersion));
      const saved=packet.samples[0].data.answers.find(answer=>answer.caseId===row.caseId);
      if(saved?.status==='completed')details.append(node('p','Saved answer: '+saved.answer));
      if(row.executionFailure)details.append(node('p',row.executionFailure));
      for(const criterion of row.criteria)details.append(node('p',criterion.label+' · '+criterion.status));
      for(const line of row.redLines)details.append(node('p',line.label+' · '+line.status));
      const review=queue.get(row.caseId);
      if(review.initial.required)details.append(node('p','Initial semantic review remains pending.'));
      if(review.failureReview.required)details.append(node('p','Independent semantic review of this failure is required and pending. Original verdict retained.'));
      rows.append(details);
    }
    const statusCount=status=>report.results.filter(row=>row.status===status).length;
    el('denominator').textContent='Planned: '+report.summary.total+' · Completed answers: '+statusCount('completed')+
      ' · Execution failed: '+statusCount('failed')+' · Pending: '+statusCount('pending')+' · Missing: '+statusCount('missing')+
      '. Failed, pending and missing answers remain unscored; none are removed from the denominator.';
    el('results').hidden=false;el('result-title').focus();
  }
  el('freeze').onclick=async()=>{
    if(el('freeze').disabled)return;
    el('freeze').disabled=true;
    try{
      const {book}=packet;
      frozen=await freeze(book,workbenchStrata(book,book.cases.length),'trial-1');
      const {scope}=frozen.plan;
      el('scope').textContent='Frozen: '+scope.selectedCases+' / '+scope.totalCases+' · SHA-256 '+scope.selectionSha256;
      const list=el('questions');list.replaceChildren();
      for(const question of questions(frozen.plan.book))list.append(node('li',question.caseId+' · '+question.prompt));
      el('frozen').hidden=false;el('score').disabled=false;
      notice('Selection frozen. Continue to score the prepared answers.');
      el('score').focus();
    }catch{
      frozen=null;el('freeze').disabled=false;
      notice('Could not freeze the sample. Use HTTPS or localhost and try again.',true);
    }
  };
  el('score').onclick=()=>{
    if(!frozen||el('score').disabled)return;
    try {
      score=scorePlan(frozen.plan,packet.samples[0].data);
      renderScore();
      notice('Offline scoring complete. Download the receipt or inspect the cases.');
    }catch{score=null;el('results').hidden=true;notice('Could not score the sample; no result was exported.',true);}
  };
  el('export-selection').onclick=()=>{if(frozen)download('selection.json',selectionJson(frozen.selection),'application/json');};
  el('export-json').onclick=()=>{if(score)download('result.json',JSON.stringify(score.receipt,null,2)+'\n','application/json');};
  el('export-md').onclick=()=>{if(score)download('result.md',score.markdown,'text/markdown;charset=utf-8');};
  el('freeze').disabled=false;notice('Ready to freeze six fictional questions.');
}
if(typeof document!=='undefined')mountFirstUse(document);
