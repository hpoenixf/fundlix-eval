// Describe three repetitions of ONE already registered fixed-world cell.
// No captures, scorer, release decision, or inferred independent sessions.
import { compareEnvironments } from '../src/environment-comparison.mjs';
const ratio=(n,d)=>d===0?null:n/d;

export async function describeRepeats(packet,{versionId,environmentId}){
  const report=await compareEnvironments(packet);
  const {plan}=report;
  if(plan.mode!=='frozen-world'||plan.repeats!==3)throw Error('REPEAT_FIXED_WORLD_THREE_REQUIRED');
  if(!plan.versions.some(v=>v.id===versionId)||!plan.environments.some(e=>e.id===environmentId))
    throw Error('REPEAT_CELL_UNKNOWN');
  const rows=plan.cases.map(({caseId})=>{
    const runs=report.quartets.filter(q=>q.caseId===caseId).map(q=>{
      const reading=q.readings.find(r=>r.versionId===versionId&&r.environmentId===environmentId);
      const {comparison,reason,execution,verdict,runId,originalAnswerSha256,captureSha256,answersSha256,resultSha256}=reading;
      return {repeat:q.repeat,comparison,reason,execution,verdict,runId,originalAnswerSha256,captureSha256,answersSha256,resultSha256,
        passed:comparison==='qualified'?verdict==='pass':null};
    });
    const complete=runs.every(r=>r.passed!==null);
    return {caseId,runs,complete,passes:complete?runs.filter(r=>r.passed).length:null};
  });
  const complete=rows.filter(r=>r.complete),n=complete.length;
  const all=complete.filter(r=>r.passes===3).length;
  return {planSha256:report.planSha256,versionId,environmentId,evidenceIdentity:report.evidenceIdentity,
    independentSessionsVerified:false,releaseEligible:false,planned:rows.length,complete:n,incomplete:rows.length-n,
    passAt3:ratio(complete.filter(r=>r.passes>0).length,n),avgAt3:ratio(complete.reduce((sum,r)=>sum+r.passes,0),3*n),
    passAll3:ratio(all,n),mixed:ratio(complete.filter(r=>r.passes>0&&r.passes<3).length,n),
    confirmedPassAll3OnPlan:ratio(all,rows.length),rows};
}
