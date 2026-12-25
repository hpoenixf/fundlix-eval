import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {selectionJson} from '../src/selection-plan.mjs';
import {auditPasses} from '../src/pass-audit.mjs';
import {auditExampleOriginals,passAuditExample} from '../examples/pass-audit.mjs';
import {inspectAuditFrame,prepareReviewWorkflow,inspectReviewWorkflow} from '../advisory/review-workflow.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),hash=x=>sha(selectionJson(x));
const audit=p=>auditPasses(p,sha);
const pinVotes=p=>{p.review.votes.planSha256=hash(p.review.plan);};
const sample=r=>r.plan.strata.find(x=>x.id==='high-risk').sampledPass;
const reseal=p=>{const {frameSha256,...content}=p.frame;p.frame.frameSha256=hash(content);p.policy.frameSha256=p.frame.frameSha256;};

test('80 eligible high-risk PASS, 10 fixed-seed selections, one mistake: sample only',async()=>{
  const packet=await passAuditExample(),before=selectionJson(packet),r=await audit(packet);
  const high=r.strata.find(x=>x.id==='high-risk'),standard=r.strata.find(x=>x.id==='standard-risk');
  assert.deepEqual([high.population,high.sampled,high.auditable,high.falseAcceptance,high.unknown,high.unsampled],[80,10,10,1,0,70]);
  assert.deepEqual(high.observedError,{numerator:1,denominator:10,rate:.1});
  assert.deepEqual([high.populationShare,high.sampleFraction,high.designWeight],[.8,.125,8]);
  assert.deepEqual([standard.population,standard.sampled,standard.unsampled,standard.sampleFraction,standard.designWeight],[20,0,20,0,null]);
  assert.equal(r.passSample.populationErrorEstimate,null);assert.equal(r.populationInference,'not-estimated');
  assert.equal(r.originalVerdicts.pass,101,'a pending both-mode offline pass is preserved but not sampled');
  assert.equal(r.passSample.population,100);assert.equal(r.timeouts,null);
  assert.deepEqual(r.scopeCounts,{'eligible-pass':100,'existing-failure-review':2,'unscored-or-semantic-only':1,'not-pass':0,'pending-initial':1,failed:1,pending:1,missing:1});
  assert.equal(r.originalVerdicts.blocked,1);assert.equal(r.originalVerdicts.fail,1);
  assert.equal(r.existingFailureReview.falseRejection,1);
  assert.equal(r.findings.find(x=>x.caseId==='veto').outcome,'veto-unchanged');
  assert.equal(r.findings.find(x=>x.caseId==='rule-fail').outcome,'false-rejection');
  assert.equal(r.releaseEligible,false);assert.equal(selectionJson(packet),before,'original plan and votes are untouched');
  assert.ok(!before.includes('Return the fictional disclosed value'));assert.ok(!before.includes('Fictional reference for'));
  const reordered=structuredClone(packet);reordered.policy.strata.reverse();reordered.policy.strata.forEach(s=>s.candidates.reverse());
  assert.equal(selectionJson(await audit(reordered)),selectionJson(r));
  const different=structuredClone(packet);different.review=null;different.policy.seed='other-predeclared-seed';
  assert.notDeepEqual(sample(await audit(different)),sample(r));
});

test('unknown, disagreement, arbiter and model-only opinions retain the sampled denominator',async()=>{
  const p=await passAuditExample(),r=await audit(p),ids=sample(r);
  const [mistake,modelOnly,disputed,indeterminate,absent,arbitrated]=ids;
  const index=id=>p.review.votes.items.findIndex(x=>x.id===id);
  Object.assign(p.review.votes.items[index(modelOnly)],{first:null,second:null,ab:'supported',ba:'supported'});
  Object.assign(p.review.votes.items[index(disputed)],{first:'supported',second:'contradicted'});
  Object.assign(p.review.votes.items[index(indeterminate)],{first:'indeterminate',second:'indeterminate'});
  p.review.votes.items.splice(index(absent),1);
  Object.assign(p.review.votes.items[index(arbitrated)],{first:'supported',second:'contradicted',arbitration:'supported'});
  const edited=await audit(p);assert.equal(edited.planSha256,r.planSha256);assert.deepEqual(sample(edited),ids);
  const findings=Object.fromEntries(edited.findings.map(x=>[x.caseId,x]));
  assert.equal(findings[mistake].outcome,'false-acceptance');
  assert.deepEqual([findings[modelOnly].outcome,findings[modelOnly].judgeAdvisory],['unknown','supported']);
  assert.equal(findings[disputed].referenceState,'disputed');assert.equal(findings[indeterminate].referenceState,'indeterminate');
  assert.equal(findings[absent].referenceState,'missing');assert.equal(findings[arbitrated].adjudicated,true);
  assert.deepEqual(edited.passSample.observedError,{numerator:1,denominator:6,rate:1/6});
  assert.equal(edited.passSample.unknown,4);assert.equal(edited.passSample.sampled,10);assert.equal(edited.passSample.populationErrorEstimate,null);
  const noReview=await audit({...p,review:null});assert.equal(noReview.passSample.unknown,10);
  assert.deepEqual(noReview.passSample.observedError,{numerator:0,denominator:0,rate:null});
  assert.equal(noReview.planSha256,r.planSha256);
});

test('wrong workflow, risk, case, prompt, rubric, answer, source, review or voter binding fails closed',async()=>{
  const baseline=await passAuditExample();
  for(const [edit,re] of [
    [p=>{p.frame.rows[0].rubricSha256='a'.repeat(64);},/AUDIT_FRAME_CHANGED/],
    [p=>{p.frame.seal.workflowSha256='a'.repeat(64);reseal(p);},/AUDIT_WORKFLOW_BINDING/],
    [p=>{p.frame.rows[0].runId=p.frame.rows[1].runId;reseal(p);},/AUDIT_ORIGINAL_INVALID/],
    [p=>{p.frame.rows[0].runId='wrong-run';reseal(p);},/AUDIT_REVIEW_PLAN_BINDING/],
    [p=>{p.frame.rows[0].rubricSha256='a'.repeat(64);reseal(p);},/AUDIT_REVIEW_PLAN_BINDING/],
    [p=>{p.frame.rows[0].promptSha256='b'.repeat(64);reseal(p);},/AUDIT_REVIEW_PLAN_BINDING/],
    [p=>{p.policy.strata[0].risk='standard';},/AUDIT_STRATUM_SCOPE_OR_RISK/],
    [p=>{p.policy.strata[0].rateBasisPoints=0;},/AUDIT_HIGH_RISK_UNSAMPLED_POLICY/],
    [p=>{p.policy.strata[0].candidates.pop();},/AUDIT_STRATUM_SCOPE_OR_RISK/],
    [p=>{p.policy.strata[1].candidates.push(p.policy.strata[0].candidates[0]);},/AUDIT_STRATUM_SCOPE_OR_RISK/],
    [p=>{p.review.plan.items[0].answerSha256='a'.repeat(64);pinVotes(p);},/AUDIT_REVIEW_ORIGINAL_BINDING/],
    [p=>{p.review.plan.items[0].sourcesSha256='b'.repeat(64);pinVotes(p);},/AUDIT_REVIEW_ORIGINAL_BINDING/],
    [p=>{p.review.plan.items[0].stratum='wrong-stratum';pinVotes(p);},/AUDIT_REVIEW_ORIGINAL_BINDING/],
    [p=>{p.review.plan.items[0].id='unrelated-case';p.review.votes.items[0].id='unrelated-case';pinVotes(p);},/AUDIT_REVIEW_ORIGINAL_BINDING/],
    [p=>{p.review.plan.policySha256='a'.repeat(64);pinVotes(p);},/AUDIT_REVIEW_PLAN_BINDING/],
    [p=>{p.review.votes.planSha256='a'.repeat(64);},/PLAN_BINDING/],
    [p=>{p.review.plan.reviewers[1]=p.review.plan.reviewers[0];pinVotes(p);},/REVIEWER_CONFLICT/],
    [p=>{p.review.votes.items[0].arbitration='supported';},/INVALID_ARBITRATION/]
  ]){const p=structuredClone(baseline);edit(p);await assert.rejects(audit(p),re);}
});

test('private frame comes from raw sealed originals, is read-only, and never trusts changed inputs',async t=>{
  const root=await mkdtemp(join(tmpdir(),'eval-pass-audit-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=join(root,'managed');await mkdir(dir,{mode:0o700});
  const {book,answers,captures,review,frame,policy}=auditExampleOriginals();
  for(const [name,doc] of Object.entries({cases:book,answers,captures,review}))await writeFile(join(dir,name+'.json'),JSON.stringify(doc,null,2)+'\n');
  const before=await inspectReviewWorkflow(dir);assert.equal(before.sealed,false);
  await assert.rejects(inspectAuditFrame(dir,before.workflowSha256),/REVIEW_WORKFLOW_CHANGED/);
  const prepared=await prepareReviewWorkflow(dir);assert.equal(prepared.sealed,true);
  const names=(await readdir(dir)).sort(),bytes=await Promise.all(names.map(n=>readFile(join(dir,n))));
  const result=await inspectAuditFrame(dir,prepared.workflowSha256);assert.deepEqual(result,frame);
  assert.deepEqual((await readdir(dir)).sort(),names);
  assert.deepEqual(await Promise.all(names.map(n=>readFile(join(dir,n)))),bytes);
  const cli=fileURLToPath(new URL('../bin/fundlix-eval.mjs',import.meta.url));
  const call=(...args)=>execFileSync(process.execPath,[cli,'judge',...args],{encoding:'utf8'});
  const framePath=join(root,'frame.json'),policyPath=join(root,'policy.json');
  await writeFile(framePath,call('audit-frame',dir,prepared.workflowSha256));await writeFile(policyPath,selectionJson(policy));
  assert.equal(call('audit-pack',framePath,policyPath),selectionJson({schema:'fundlix-eval-pass-audit-packet@1',frame:result,policy,review:null}));
  const {review:reference}=await passAuditExample(),planPath=join(root,'plan.json'),votesPath=join(root,'votes.json');
  await writeFile(planPath,selectionJson(reference.plan));await writeFile(votesPath,selectionJson(reference.votes));
  assert.equal(call('audit-pack',framePath,policyPath,planPath,votesPath),selectionJson(await passAuditExample()));
  const resultAudit=await audit({schema:'fundlix-eval-pass-audit-packet@1',frame:result,policy,review:null});
  assert.equal(resultAudit.passSample.unknown,10);assert.equal(resultAudit.plan.sourceType,'synthetic-fixture');
  await assert.rejects(inspectAuditFrame(dir,'0'.repeat(64)),/REVIEW_WORKFLOW_CHANGED/);
  const changed=structuredClone(captures);changed.items[0].sources[0].text+=' changed';
  await writeFile(join(dir,'captures.json'),JSON.stringify(changed,null,2)+'\n');
  await assert.rejects(inspectAuditFrame(dir,prepared.workflowSha256),/REVIEW_WORKFLOW_CHANGED/);
  await writeFile(join(dir,'captures.json'),JSON.stringify(captures,null,2)+'\n');
  answers.answers[0].answer+=' changed';await writeFile(join(dir,'answers.json'),JSON.stringify(answers,null,2)+'\n');
  await assert.rejects(inspectAuditFrame(dir,prepared.workflowSha256),/REVIEW_CAPTURE_BINDING/);
});
