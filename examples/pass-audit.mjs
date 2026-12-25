// All questions, original answers and independent votes are authored fictional
// evidence for the article's 80 → 10 → 1 example. No real model or reviewer.
import {createHash} from 'node:crypto';
import {evaluate,reviewRequirements} from '../src/evaluate.mjs';
import {selectionJson} from '../src/selection-plan.mjs';
import {projectAuditFrame} from '../advisory/review-workflow.mjs';
import {auditPasses} from '../src/pass-audit.mjs';
const sha=text=>createHash('sha256').update(text).digest('hex');
const bytes=x=>JSON.stringify(x,null,2)+'\n';
const hash=x=>sha(selectionJson(x));

export function auditExampleOriginals(){
  const high=Array.from({length:80},(_,i)=>'high-'+(i+1)),standard=Array.from({length:20},(_,i)=>'standard-'+(i+1));
  const special=['rule-fail','veto','no-answer','execution-failed','not-yet-run','semantic-only','semantic-pending'];
  const cases=[...high,...standard,...special].map(id=>({id,version:'1',prompt:'Return the fictional disclosed value for '+id+'.',
    rubric:{version:'1',passPoints:id==='semantic-only'?0:1,
      criteria:id==='semantic-only'?[]:[{id:'value',label:'Fictional value',points:1,acceptedLines:['Value '+id]}],
      redLines:high.includes(id)||id==='veto'?[{id:'veto',label:'Fictional red line',forbiddenPhrase:'fabricated'}]:[],
      ...(id==='semantic-only'||id==='semantic-pending'?{review:{mode:id==='semantic-only'?'llm':'both',criterion:'Use the fictional disclosure only.'}}:{})}}));
  const book={schema:'fundlix-eval-cases@1',cases};
  const answerRows=cases.filter(c=>c.id!=='no-answer').map(c=>{
    const common={caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version};
    if(c.id==='execution-failed')return {...common,status:'failed',reason:'Fictional execution failure'};
    if(c.id==='not-yet-run')return {...common,status:'pending'};
    return {...common,status:'completed',answer:c.id==='rule-fail'?'Equivalent fictional disclosure':c.id==='veto'?'Value veto\nfabricated':'Value '+c.id};
  });
  const answers={schema:'fundlix-eval-answers@1',answers:answerRows};
  const captures={schema:'fundlix-eval-review-captures@1',sourceType:'synthetic-fixture',items:cases.map(c=>{
    const a=answerRows.find(x=>x.caseId===c.id);
    return {caseId:c.id,caseVersion:c.version,rubricVersion:c.rubric.version,runId:'fictional-run-'+c.id,
      answerSha256:a?.status==='completed'?sha(a.answer):null,sources:a?.status==='completed'?[{sourceId:'fictional-record',text:'Fictional reference for '+c.id}]:[]};
  })};
  const review={schema:'fundlix-eval-review-workflow@1',sourceType:captures.sourceType,initial:null,failureReview:null};
  const [casesSha256,answersSha256,capturesSha256]=[book,answers,captures].map(x=>sha(bytes(x)));
  const seal={schema:'fundlix-eval-review-workflow-seal@1',workflowSha256:sha(JSON.stringify([casesSha256,answersSha256,capturesSha256,captures.sourceType])),
    casesSha256,answersSha256,capturesSha256,sourceType:captures.sourceType};
  const report=evaluate(book,answers),frame=projectAuditFrame(seal,book,report,captures,reviewRequirements(book,report).rows);
  const policy={schema:'fundlix-eval-pass-audit-policy@1',frameSha256:frame.frameSha256,seed:'fictional-article-example-v1',strata:[
    {id:'high-risk',risk:'high',rateBasisPoints:1250,candidates:[...high,'veto']},
    {id:'standard-risk',risk:'standard',rateBasisPoints:0,candidates:[...standard,...special.filter(x=>x!=='veto')]}]};
  return {book,answers,captures,review,seal,frame,policy};
}

export async function passAuditExample(){
  const {frame,policy}=auditExampleOriginals(),packet={schema:'fundlix-eval-pass-audit-packet@1',frame,policy,review:null};
  const {plan,planSha256}=await auditPasses(packet,sha);
  const items=plan.reviewCases.map(({stratum,risk,original})=>({id:original.caseId,family:original.caseId,split:'holdout',stratum,risk,
    answerSha256:original.answerSha256,sourcesSha256:original.sourcesSha256,firstOrder:'AB'}));
  const calibrationPlan={schema:'fundlix-calibration-plan@1',population:'synthetic-fixture',policySha256:planSha256,
    judge:{modelRevision:'fictional-not-executed',promptSha256:sha('fictional prompt'),rubricSha256:sha('fictional rubric'),settingsSha256:sha('fictional settings')},
    reviewers:['fictional-reviewer-a','fictional-reviewer-b','fictional-arbitrator'],items};
  const error=plan.strata.find(s=>s.id==='high-risk').sampledPass[0];
  const votes={schema:'fundlix-calibration-votes@1',planSha256:hash(calibrationPlan),items:items.map(({id})=>{
    const reference=id===error?'contradicted':'supported';
    return {id,first:reference,second:reference,arbitration:null,ab:null,ba:null};
  })};
  return {...packet,review:{plan:calibrationPlan,votes}};
}
