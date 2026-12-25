// Authored synthetic answers reproduce the article's sixteen numbers. The
// codes below are ten fictional offline rubric items, not real finance claims.
import { buildEnvironmentPlan, environmentDigest as sha, sealEnvironmentCapture } from '../src/environment-comparison.mjs';
import { prepareSelection } from '../src/selection-plan.mjs';
import { scorePlan } from '../src/scored-plan.mjs';

export async function environmentExample(mode='frozen-world'){
  const book={schema:'fundlix-eval-cases@1',cases:[{id:'fictional-research',version:'1',
    prompt:'Return the fictional rubric items for this offline experiment, one per line.',
    rubric:{version:'1',passPoints:80,criteria:Array.from({length:10},(_,i)=>({
      id:'item-'+(i+1),label:'Synthetic item '+(i+1),points:10,acceptedLines:['Item '+(i+1)]
    })),redLines:[]}}]};
  const prepared=prepareSelection(book,{schema:'fundlix-eval-strata@1',strata:[
    {id:'example',count:1,candidates:['fictional-research']}]},'article-example-v1');
  const selection=prepared.finish(await Promise.all(prepared.inputs.map(sha)));
  const environment=async(id,day)=>{
    const toolContractSha256=await sha('fictional tool contract v1');
    const time=day+'T16:15:00.000Z';
    const identity=mode==='frozen-trace'?{toolTraceSha256:await sha('fixture: recorded tool inputs and outputs: '+id),toolContractSha256}:
      mode==='frozen-world'?{cutoffUtc:time,sourceSnapshotSha256:await sha('fixture source manifest: '+id),
        searchIndexSha256:await sha('fixture search index manifest: '+id),toolContractSha256}:
      {windowStartUtc:time,windowEndUtc:day+'T16:30:00.000Z',toolContractSha256};
    return {id,identity};
  };
  const config={schema:'fundlix-eval-environment-config@1',sourceType:'synthetic-fixture',mode,repeats:4,
    versions:[{id:'old',artifactSha256:await sha('fictional old variant')},{id:'new',artifactSha256:await sha('fictional new variant')}],
    environments:await Promise.all([environment('early','2020-01-06'),environment('late','2020-01-10')]),
    controls:{model:'fixture/scripted-v1',modelRevisionSha256:await sha('fictional model revision'),
      samplingSha256:await sha('fictional equal sampling'),nonTreatmentConfigSha256:await sha('fictional equal non-treatment controls'),
      budget:{modelRequests:0,toolCalls:0,outputTokens:null,wallMs:null,costMicrosUsd:0}}};
  const {plan,planSha256,cells,scoreScope}=await buildEnvironmentPlan(book,selection,config);
  const points=[[70,80,70,80],[80,60,60,80],[80,70,90,80],[90,90,80,100]];
  const captures=[];
  for(const [i,cell] of cells.entries())for(let repeat=1;repeat<=4;repeat++){
    const c=plan.cases[0],answers={schema:'fundlix-eval-answers@1',answers:[{
      caseId:c.caseId,caseVersion:c.caseVersion,rubricVersion:c.rubricVersion,status:'completed',
      answer:Array.from({length:points[i][repeat-1]/10},(_,j)=>'Item '+(j+1)).join('\n')}]};
    const run={caseId:c.caseId,runId:['fictional',cell.versionId,cell.environmentId,repeat].join('-'),
      promptSha256:c.promptSha256,rubricSha256:c.rubricSha256,answerSha256:await sha(answers.answers[0].answer),
      ...(mode==='live-paired'?{submittedAt:cell.observed.environmentIdentity.windowStartUtc}:{})};
    captures.push(await sealEnvironmentCapture({schema:'fundlix-eval-environment-capture@1',planSha256,
      versionId:cell.versionId,environmentId:cell.environmentId,repeat,sourceType:config.sourceType,observed:cell.observed,
      runs:[run],answersJson:JSON.stringify(answers,null,2)+'\n',resultJson:JSON.stringify(scorePlan(scoreScope,answers).receipt,null,2)+'\n'}));
  }
  return {schema:'fundlix-eval-environment-packet@1',book,selection,config,captures};
}
