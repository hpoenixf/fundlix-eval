import { retain } from './npm-release.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

const cwd = mkdtempSync(join(tmpdir(), 'fundlix consumer '));
const run = (file, ...args) => execFileSync(file, args, { cwd, encoding: 'utf8', stdio: 'pipe' });
try {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', cwd]));
  const fixtures = ['roadmap/fundlix-2.0-v1', 'roadmap/review-2.0-v1',
    'pilot/finance-v1', 'pilot/luna-history-v1', 'release/request', 'release/changes', 'answers', 'cases', 'native/agent-model-matrix', 'native/frozen-strata', 'native/lantern.report',
    'native/manifest', 'native/v1.4-cli-cases', 'native/v1.4-cli-cases-v2',
    'evidence/cpi-u-basis/bls-table-1', 'evidence/cpi-u-basis/cases', 'evidence/cpi-u-basis/wrong-basis',
    'evidence/berkshire-liquidity/filing-facts', 'evidence/berkshire-liquidity/cases',
    'evidence/berkshire-liquidity/wrong-basis', 'evidence/sofr-release-vintage/cases'];
  const calibrationScript = 'examples/evidence/paired-calibration/packet.mjs';
  const allowed = new Set(['LICENSE', 'README.md', 'README.zh-CN.md', 'index.d.ts', 'core.d.ts', 'index.mjs', 'custody/release-receipt.mjs', 'custody/native-release-bindings.mjs', 'custody/usage-reconciliation.mjs', 'custody/release-receipt.d.ts', 'custody/release-receipt.md',
    'pilot/README.md', 'pilot/cli.mjs', 'pilot/freeze.mjs', 'pilot/evidence.mjs', 'pilot/report.mjs', 'pilot/readback.mjs',
    'pilot/luna-history.mjs', 'analysis/pair-stats.mjs', 'memory/compare.mjs', 'memory/fiction.json',
    'examples/agents/text.mjs', 'examples/roadmap/prepare.mjs', 'docs/roadmap-2.0.md',
    'advisory/judge-execute.mjs', 'advisory/review-workflow.mjs', 'advisory/judge-reconcile.mjs', 'src/ordinary-budget.mjs', 'src/evidence-identity.mjs', 'integrations/agent-matrix.mjs', 'integrations/study.mjs', 'integrations/ordinary.mjs', 'integrations/candidate.mjs', 'integrations/candidate-archive.mjs', 'integrations/observe.mjs', 'docs/candidate.md', 'docs/cli.md', 'docs/cli.zh-CN.md',
    'package.json', 'bin/fundlix-eval.mjs', 'rules/native-data.mjs', 'rules/native-data-plan.json',
    'rules/native-data-temporal.mjs', 'rules/native-data-temporal-policy.json', calibrationScript, 'examples/environment-comparison.mjs', 'examples/pass-audit.mjs', 'src/pass-audit.mjs', 'src/calibration-rows.mjs', ...fixtures.map(name => 'examples/' + name + '.json')]);
  for (const path of allowed) assert.ok(pack.files.some(f => f.path === path), path);
  for (const {path} of pack.files) assert.ok(allowed.has(path) || /^src\/[\w-]+\.mjs$/.test(path), path);
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}');
  run('npm', 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', './' + pack.filename);
  // Web-only pages need absolute links; relative links must work inside a cold npm install.
  const packedPaths = new Set(pack.files.map(({ path }) => path));
  for (const path of packedPaths) {
    if (!path.endsWith('.md')) continue;
    const text = readFileSync(join(cwd, 'node_modules/@fundlix/eval', path), 'utf8');
    for (const [, target] of text.matchAll(/\[[^\]\n]+\]\(([^\s)]+)\)/g)) {
      if (/^(?:https?:|mailto:|\/\/|#)/i.test(target)) continue;
      const file = posix.normalize(posix.join(posix.dirname(path), decodeURIComponent(target.split('#', 1)[0])));
      assert.ok(packedPaths.has(file), `${path}: relative link must target a shipped file: ${target}`);
    }
  }
  const cli = (...args) => run(join(cwd, 'node_modules/.bin/fundlix-eval'), ...args);
  const signedReceipt=JSON.parse(cli('receipt','fixture'));
  writeFileSync(join(cwd,'signed-receipt.json'),JSON.stringify(signedReceipt.envelope));
  writeFileSync(join(cwd,'receipt-trust.json'),JSON.stringify(signedReceipt.trust));
  assert.equal(JSON.parse(cli('receipt','verify','signed-receipt.json','receipt-trust.json')).releaseEligible,false);
  const importedReceipt=run(process.execPath,'--input-type=module','-e',"import {releaseReceiptFixture,verifyReleaseReceipt} from '@fundlix/eval/receipt';const {envelope,trust}=releaseReceiptFixture();console.log(verifyReleaseReceipt(envelope,trust).policySatisfied)");
  assert.equal(importedReceipt.trim(),'true');
  const importedNative=run(process.execPath,'--input-type=module','-e',"import {rebuildNativeReceiptBindings} from '@fundlix/eval/receipt';console.log(typeof rebuildNativeReceiptBindings)");
  assert.equal(importedNative.trim(),'function');
  const importedUsage=run(process.execPath,'--input-type=module','-e',"import {reconcileUsageEvidence} from '@fundlix/eval/receipt';console.log(typeof reconcileUsageEvidence)");
  assert.equal(importedUsage.trim(),'function');
  assert.match(cli('--help'),/receipt reconcile-usage/);
  assert.throws(()=>cli('receipt','reconcile-usage','missing-packet.json','missing-trust.json'),e=>e.status===1&&!e.stdout);
  assert.match(cli('--help'),/receipt native-bindings/);
  assert.throws(()=>cli('receipt','native-bindings','missing-native-run','missing-context.json'),e=>e.status===1&&!e.stdout);
  const factory=run(process.execPath,'--input-type=module','-e',"import {sharedStudyReservation} from '@fundlix/eval/ordinary'; import {isManagedStudyReservation} from './node_modules/@fundlix/eval/integrations/study.mjs'; const reserve=sharedStudyReservation({registeredStudies:()=>[],studyRoot:process.cwd(),pricePolicyFile:'not-read',dayOffsetMinutes:480,confirmWireBound:()=>null,verifiedExternalExposure:()=>null}); console.log(isManagedStudyReservation(reserve))");
  assert.equal(factory.trim(),'true');
  const judge = JSON.parse(cli('judge', 'prompt'));
  assert.equal(createHash('sha256').update(judge.instructions).digest('hex'), judge.sha256);
  assert.match(cli('judge', '--help'), /--admission-module/);
  assert.throws(() => cli('judge', 'run-one', 'missing', 'item'), e => e.status === 2 && !e.stdout);
  const judgeDir=join(cwd,'judge-fixture');mkdirSync(judgeDir,{mode:0o700});
  const judgeHash=x=>createHash('sha256').update(x).digest('hex');
  const question='What value was disclosed?',criterion='Report only the disclosed value.',itemId='item-1',sourceText='A fictional value of 8.';
  const rubric={schema:'fundlix-eval-live-judge-rubric@1',revision:'1',maxOutputTokens:256,criteria:[{itemId,caseId:'fixture',caseVersion:'1',criterionId:'exact',question,questionSha256:judgeHash(question),criterion}]};
  const rubricBytes=JSON.stringify(rubric);writeFileSync(join(judgeDir,'rubric.json'),rubricBytes);
  const plan={schema:'fundlix-eval-advisory-plan@1',sourceType:'synthetic-fixture',judge:{modelRevision:'openai/fixture-model',promptSha256:judge.sha256,rubricSha256:judgeHash(rubricBytes)},items:[{itemId,caseId:'fixture',caseVersion:'1',criterionId:'exact',runId:'fixture-run',risk:'standard',answerSha256:judgeHash('8'),sources:[{sourceId:'source',sha256:judgeHash(sourceText)}]}]};
  writeFileSync(join(judgeDir,'plan.json'),JSON.stringify(plan));
  writeFileSync(join(judgeDir,'originals.json'),JSON.stringify({schema:'fundlix-eval-advisory-originals@1',sourceType:'synthetic-fixture',items:[{itemId,answer:'8',sources:[{sourceId:'source',text:sourceText}]}]}));
  const preview=JSON.parse(cli('judge','preview',judgeDir,itemId));assert.equal(preview.state,'synthetic-fixture');
  assert.equal(JSON.parse(cli('judge','inspect',judgeDir,itemId)).previewSha256,preview.previewSha256);
  assert.throws(()=>cli('judge','run-one',judgeDir,itemId,'--live','--confirm-preview',preview.previewSha256,'--admission-module','missing.mjs'),e=>e.status===1&&!e.stdout);
  const reviewDir=join(cwd,'review-fixture');mkdirSync(reviewDir,{mode:0o700});
  const reviewBook={schema:'fundlix-eval-cases@1',cases:[{id:'fixture',version:'1',prompt:question,rubric:{version:'1',passPoints:1,criteria:[{id:'exact',label:'Value',points:1,acceptedLines:['8']}],redLines:[],review:{mode:'both',criterion}}}]};
  const reviewAnswers={schema:'fundlix-eval-answers@1',answers:[{caseId:'fixture',caseVersion:'1',rubricVersion:'1',status:'completed',answer:'9'}]};
  const reviewCaptures={schema:'fundlix-eval-review-captures@1',sourceType:'synthetic-fixture',items:[{caseId:'fixture',caseVersion:'1',rubricVersion:'1',runId:'fixture-run',answerSha256:judgeHash('9'),sources:[{sourceId:'source',text:sourceText}]}]};
  const reviewConfig={schema:'fundlix-eval-review-workflow@1',sourceType:'synthetic-fixture',initial:{modelRevision:'openai/fixture-initial',maxOutputTokens:256},failureReview:{modelRevision:'openai/fixture-review',maxOutputTokens:256}};
  for(const [name,value] of Object.entries({cases:reviewBook,answers:reviewAnswers,captures:reviewCaptures,review:reviewConfig}))writeFileSync(join(reviewDir,name+'.json'),JSON.stringify(value));
  const due=JSON.parse(cli('judge','prepare-reviews',reviewDir));assert.equal(due.prepared.length,2);
  assert.deepEqual(due.summary,{planned:1,initialRequired:1,failureReviewRequired:1,pending:1});
  assert.equal(JSON.parse(cli('judge','workflow',reviewDir)).rows[0].failureReview.state,'pending');
  const llmOnly=structuredClone(reviewBook);llmOnly.cases[0].rubric.review.mode='llm';
  llmOnly.cases[0].rubric.criteria=[];llmOnly.cases[0].rubric.passPoints=0;
  writeFileSync(join(cwd,'semantic-cases.json'),JSON.stringify(llmOnly));
  writeFileSync(join(cwd,'semantic-answers.json'),JSON.stringify(reviewAnswers));
  cli('evaluate','semantic-cases.json','semantic-answers.json','semantic-out');
  const semanticResult=JSON.parse(readFileSync(join(cwd,'semantic-out','result.json')));
  assert.equal(semanticResult.results[0].points,null);assert.equal(semanticResult.results[0].verdict,'unscored');
  assert.match(cli('report-ci','semantic-out/result.json','junit'),/failures="0" errors="1"/);
  assert.match(cli('report-ci','semantic-out/result.json','summary'),/semantic-review-pending: 1/);

  const environment = JSON.parse(cli('batch','environment','--example'));
  assert.deepEqual(environment.means.map(x=>x.meanScore),[75,70,80,90]);
  assert.equal(environment.effects.interaction,15);
  assert.equal(environment.releaseEligible,false);
  writeFileSync(join(cwd,'environment-packet.json'),cli('batch','environment','--example-packet'));
  assert.deepEqual(JSON.parse(cli('batch','environment','environment-packet.json')),environment);
  const frame=JSON.parse(cli('judge','audit-frame',reviewDir,due.workflowSha256));
  assert.equal(frame.rows[0].answerSha256,judgeHash('9'));assert.equal(frame.rows[0].ruleVerdict,'fail');
  assert.throws(()=>cli('judge','audit-frame',reviewDir,'0'.repeat(64)),e=>e.status===1&&!e.stdout);
  const audit=JSON.parse(cli('judge','audit','--example'));
  assert.equal(audit.passSample.sampled,10);assert.equal(audit.passSample.falseAcceptance,1);
  assert.equal(audit.passSample.populationErrorEstimate,null);assert.equal(audit.releaseEligible,false);
  const auditPacket=cli('judge','audit','--example-packet');writeFileSync(join(cwd,'audit-packet.json'),auditPacket);
  assert.equal(cli('judge','audit','audit-packet.json'),cli('judge','audit','--example'));
  const samplePacket=JSON.parse(auditPacket);
  for(const [name,value] of Object.entries({frame:samplePacket.frame,policy:samplePacket.policy,plan:samplePacket.review.plan,votes:samplePacket.review.votes}))writeFileSync(join(cwd,'audit-'+name+'.json'),JSON.stringify(value));
  assert.equal(cli('judge','audit-pack','audit-frame.json','audit-policy.json','audit-plan.json','audit-votes.json'),auditPacket);
  const memory = JSON.parse(cli('memory', 'demo'));
  assert.equal(memory.population, 'synthetic-fixture');
  assert.equal(memory.on.summary.recall.hits, 6);
  assert.deepEqual(memory.on.summary.correctWithRecall, { hits: 4, of: 7, rate: 4 / 7 });
  assert.equal(memory.on.summary.costMicrosUsd.total, null);
  writeFileSync(join(cwd, 'memory-example.json'), cli('memory', 'example'), {flag:'wx'});
  assert.deepEqual(JSON.parse(cli('memory', 'compare', 'memory-example.json')), memory);
  assert.throws(() => cli('memory', 'demo', 'extra'), error => error.status === 2);
  const nativeEmpty = JSON.parse(cli('native-data', '--empty'));
  assert.deepEqual([nativeEmpty.planned, nativeEmpty.unknown, nativeEmpty.qualified, nativeEmpty.population],
    [3, 3, 0, 'operator-capture']);
  const nativeFixture = cli('native-data', '--fixture');
  writeFileSync(join(cwd, 'native-data-fixture.json'), nativeFixture, {flag:'wx'});
  const nativeReport = JSON.parse(cli('native-data', 'native-data-fixture.json'));
  assert.deepEqual([nativeReport.planned, nativeReport.qualified, nativeReport.population], [3, 3, 'synthetic']);
  const temporal = JSON.parse(cli('native-data-temporal', 'native-data-fixture.json'));
  assert.deepEqual([temporal.baselineCounts.qualified, temporal.qualified, temporal.population], [3, 3, 'synthetic']);
  assert.equal(temporal.cases.find(row => row.id === 'lookup').publicationDateCheck, 'date-compatible');
  const { effect, ...publicData } = JSON.parse(nativeFixture).attempts[0].trace.calls[0];
  writeFileSync(join(cwd, 'source-view.json'), JSON.stringify({ availability: 'available', readSources: [], publicData }), {flag:'wx'});
  const compareSource = (...args) => cli('native-data', '--compare-source', 'lookup', ...args);
  assert.equal(JSON.parse(compareSource('native-data-fixture.json', 'source-view.json')).comparison, 'matched');
  const unbound = JSON.parse(nativeFixture);
  unbound.population = 'operator-capture';
  writeFileSync(join(cwd, 'native-data-unbound.json'), JSON.stringify(unbound), {flag:'wx'});
  for (const command of ['native-data','native-data-temporal'])
    assert.throws(() => cli(command, 'native-data-unbound.json'), error => error.status === 1 && !error.stdout);
  assert.match(cli('agents', '--help'), /MAX_CALLS/);
  assert.match(cli('agents', '--help'), /agents check/);
  assert.ok(pack.files.some(f => f.path === 'src/agents-check.mjs'));
  const doctor = JSON.parse(cli('agents', 'doctor', '--provider-env'));
  assert.ok(doctor.providers.some(p => p.selectedEnv === 'ANTHROPIC_API_KEY'));
  assert.equal(doctor.upstreamVerified, false);
  // Cold installed agent command must be the gateway owner, not a blocking
  // wrapper that can die while its child continues. Doctor never calls a model.
  if(process.platform!=='win32') {
    const pause='data:text/javascript,'+encodeURIComponent(`const log=console.log;console.log=(...args)=>{log(...args);Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2000);};`);
    const child=spawn(process.execPath,[join(cwd,'node_modules/@fundlix/eval/bin/fundlix-eval.mjs'),'agents','doctor'],
      {cwd,env:{HOME:cwd,USERPROFILE:cwd,NODE_OPTIONS:'--import='+pause},stdio:['ignore','pipe','pipe'],detached:true});
    const exited=once(child,'exit');
    const timeout=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch{}},10000);
    try {
      const [output]=await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw Error('DOCTOR_EXITED_BEFORE_READY');})]);
      assert.ok(output.length>0);
      assert.ok(child.kill('SIGTERM'));
      assert.deepEqual(await exited,[null,'SIGTERM']);
      assert.throws(()=>process.kill(-child.pid,0),{code:'ESRCH'});
    } finally {clearTimeout(timeout);try{process.kill(-child.pid,'SIGKILL');}catch{}}
  }

  const replay = JSON.parse(cli('pilot', 'history', 'luna'));
  assert.equal(replay.evidenceType, 'public-historical-summary');
  assert.equal(replay.pairs.length, 30);
  assert.deepEqual([replay.overall.left.passed, replay.overall.right.passed], [15, 19]);
  assert.equal(replay.pairs.find(row => row.caseId === 'shares').opencode.returnedModelVerified, false);
  const installedCalibration = 'node_modules/@fundlix/eval/' + calibrationScript;
  const calibration = mode => JSON.parse(run(process.execPath, installedCalibration, mode));
  const paired = calibration('packet');
  const report = calibration('demo');
  const late = calibration('negative-control');
  assert.equal(paired.mode, 'offline-control');
  assert.equal(paired.planned.length, 6);
  assert.equal(report.evidence, 'authored-synthetic-controls');
  assert.equal(report.packetSha256, paired.packetSha256);
  assert.equal(report.plannedPairs, 3);
  assert.equal(report.comparablePairs, 1);
  assert.deepEqual(report.rows.filter(({status}) => status !== 'completed').map(({status, correct}) =>
    [status, correct]), [['missing', null], ['failed', null]]);
  assert.equal(late.ordinaryPacketSha256, paired.packetSha256);
  assert.equal(late.countedInOrdinaryPlan, false);
  const lateSource = late.task.sources.find(({knownBy}) => Date.parse(knownBy) > Date.parse(late.task.cutoff));
  assert.ok(lateSource);
  assert.ok(paired.planned.every(({sources}) => sources.every(({id}) => id !== lateSource.id)));
  assert.throws(() => run(process.execPath, installedCalibration, 'score', 'missing-calibration.json'),
    error => error.status === 1 && error.stderr.trim() === 'CALIBRATION_INPUT');
  const comparison = JSON.parse(cli('pilot', 'demo'));
  assert.deepEqual(comparison.pairedLatencyMs, { planned: 30, incomplete: 3,
    missingLatency: 0, observed: 27, rightFaster: 0, tied: 27, rightSlower: 0,
    rightMinusLeftMs: { p50: 0, p95: 0 } });
  for (const side of [comparison.left, comparison.right]) {
    assert.equal(side.sourceType, 'synthetic-fixture');
    assert.equal(side.summary.planned, 30);
    assert.equal(side.summary.passed, 23);
  }
  assert.equal(createHash('sha256').update(cli('pilot', 'freeze')).digest('hex'),
    '001db2c7a2dd1d6dd9662ff2b77de7112f72302828c736c0aa77633e81fae823');
  assert.throws(() => cli('pilot','demo','extra'), error => error.status === 2);
  // Cold installed consumer can reopen the redacted sidecar without cloning.
  for (const name of ['plan','evidence'])
    writeFileSync(join(cwd,'pilot-'+name+'.json'),cli('pilot','fixture','single',name),{flag:'wx'});
  const savedReadback = cli('pilot','readback','export','pilot-plan.json','pilot-evidence.json');
  writeFileSync(join(cwd,'pilot-readback.json'),savedReadback,{flag:'wx'});
  const sidecar=JSON.parse(savedReadback);
  assert.equal(sidecar.schema,'fundlix-pilot-readback@1');
  assert.equal(sidecar.sourceType,'synthetic-fixture');
  assert.equal(sidecar.attestation,null);
  assert.equal(sidecar.rows.length,30);
  assert.equal(sidecar.rows.find(r=>r.caseId==='identity').status,'missing');
  assert.ok(sidecar.rows.every(r=>!Object.hasOwn(r,'answer') && r.sources.every(s=>!Object.hasOwn(s,'text'))));
  const checked=JSON.parse(cli('pilot','readback','verify','pilot-plan.json','pilot-evidence.json','pilot-readback.json'));
  assert.deepEqual([checked.planned,checked.attestation],[30,null]);
  assert.equal(checked.readbackSha256,createHash('sha256').update(savedReadback).digest('hex'));
  sidecar.rows[0].sources[0].span[1]++;
  writeFileSync(join(cwd,'pilot-readback-mutated.json'),JSON.stringify(sidecar),{flag:'wx'});
  assert.throws(()=>cli('pilot','readback','verify','pilot-plan.json','pilot-evidence.json','pilot-readback-mutated.json'),
    error=>error.status===2 && error.stderr.trim()==='READBACK_MISMATCH');
  assert.throws(()=>cli('pilot','fixture','live','evidence'),error=>error.status===2);
  // Rebind a fictional sample coherently under an operator declaration, while
  // retaining its explicit synthetic reason. No installed projection may grade it.
  const syntheticPlan=JSON.parse(cli('pilot','fixture','single','plan'));
  writeFileSync(join(cwd,'pilot-wrong-candidate.json'),JSON.stringify({...syntheticPlan.candidate,sourceType:'operator-capture'}),{flag:'wx'});
  const wrongPlan=cli('pilot','plan','pilot-wrong-candidate.json');
  writeFileSync(join(cwd,'pilot-wrong-plan.json'),wrongPlan,{flag:'wx'});
  const wrongEvidence=JSON.parse(cli('pilot','fixture','single','evidence'));
  wrongEvidence.planSha256=createHash('sha256').update(wrongPlan).digest('hex');
  const runIds=new Map(JSON.parse(wrongPlan).tickets.map(t=>[t.caseId,t.runId]));
  for(const attempt of wrongEvidence.attempts) Object.assign(attempt,{runId:runIds.get(attempt.caseId),costMicrosUsd:null,costEvidence:'unknown'});
  writeFileSync(join(cwd,'pilot-wrong-evidence.json'),JSON.stringify(wrongEvidence),{flag:'wx'});
  for(const command of [['report'],['readback','export']])
    assert.throws(()=>cli('pilot',...command,'pilot-wrong-plan.json','pilot-wrong-evidence.json'),
      error=>error.status===2 && error.stderr.trim()==='POPULATION_MISMATCH' && !error.stdout);


  assert.match(cli('--help'), /candidate first\|next\|all/);
  assert.match(cli('--help'), /candidate archive-inspect/);
  assert.match(cli('--help'), /candidate archive-evidence/);
  // Exercise the installed CLI with a retained synthetic original-format
  // archive in a standalone consumer, without an Agent checkout or Git.
  const archiveRoot=realpathSync(cwd),archive=join(archiveRoot,'historical-archive');mkdirSync(archive);mkdirSync(join(archive,'project'));
  const archiveBatch=join(archive,'batch');cli('prepare-v2',archiveBatch,'package-archive-fixture');
  const archiveTasks=JSON.parse(readFileSync(join(archiveBatch,'tasks.json'))).tasks;
  writeFileSync(join(archive,'plan.json'),JSON.stringify({schema:'fundlix-release-preflight-plan@2',cases:archiveTasks}));
  writeFileSync(join(archive,'project/project.json'),'{}');
  writeFileSync(join(archiveBatch,'release-casebook.json'),readFileSync(join(cwd,'node_modules/@fundlix/eval/examples/native/v1.4-cli-cases-v2.json')));
  const archivedCommit='a'.repeat(40),archiveRequest=join(archiveRoot,'archive-request.json');
  writeFileSync(archiveRequest,JSON.stringify({candidateSha:archivedCommit,version:'9.0.3'}));
  const archiveFingerprint=(await import(pathToFileURL(join(cwd,'node_modules/@fundlix/eval/integrations/candidate.mjs')).href)).fingerprint(archive);
  const archiveRequestSha=createHash('sha256').update(readFileSync(archiveRequest)).digest('hex');
  writeFileSync(join(archive,'freeze.json'),JSON.stringify({candidateSha:archivedCommit,request:archiveRequestSha,frozen:archiveFingerprint}));
  const archiveArgs=['candidate','archive-inspect',archive,archiveRequest,archivedCommit,archiveRequestSha,archiveFingerprint];
  const archiveHome=join(archiveRoot,'archive-home'),archivePath=join(archiveRoot,'archive-empty-path');
  mkdirSync(archiveHome);mkdirSync(archivePath);
  const archiveCli=(...args)=>execFileSync(process.execPath,[join(archiveRoot,'node_modules/@fundlix/eval/bin/fundlix-eval.mjs'),...args],{cwd:archiveRoot,encoding:'utf8',stdio:'pipe',env:{PATH:archivePath,HOME:archiveHome,USERPROFILE:archiveHome}});
  const historical=JSON.parse(archiveCli(...archiveArgs));
  assert.deepEqual(historical.summary,{planned:10,sent:0,retrieved:0,passed:0});
  assert.ok(historical.slots.every(slot=>slot.state==='not-started'&&slot.verdict===null));
  assert.throws(()=>archiveCli(...archiveArgs,'--gate'),e=>e.status===2&&!e.stdout);
  assert.throws(()=>archiveCli(...archiveArgs.slice(0,-1)),e=>e.status===2&&!e.stdout);

  assert.throws(() => cli('candidate', 'first', '.', '--example', '--gate'),
    error => error.status === 2 && error.stderr.trim() === 'USAGE');
  run('git', 'init', '-q');
  run('git', '-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
  assert.throws(() => cli('candidate', 'status', '.', '--example'),
    error => error.status === 2 && error.stderr.trim() === 'CANDIDATE_CHANGED');
  // Match whole fenced commands in both installed READMEs to the exact argv we run.
  // Never run Markdown as shell. The only redirection below writes this disposable consumer's fixture.
  const guides = ['README.md', 'README.zh-CN.md'].map(file =>
    readFileSync(join(cwd, 'node_modules/@fundlix/eval', file), 'utf8'));
  const nativeDir = './node_modules/@fundlix/eval/examples/native';
  const fixture = name => nativeDir + '/' + name;
  const printed = arg => arg.startsWith(nativeDir + '/') ? '"$fixtures/' + posix.basename(arg) + '"' : arg;
  const checkSnippet = (declarations, commands) => {
    const rows = commands.map(({args, to}) => '"$cli" ' + args.map(printed).join(' ') + (to ? ' > ' + to : ''));
    const snippet = ['```sh', 'cli=./node_modules/.bin/fundlix-eval', ...declarations, ...rows, '```'].join('\n');
    for (const guide of guides) assert.ok(guide.includes(snippet), 'installed README lost a tested CLI example');
    return commands.map(({args, to}) => {
      const output = cli(...args);
      if (to) writeFileSync(join(cwd, to), output, {flag: 'wx'});
      return output;
    });
  };
  const [nativeDemo, tenCaseDemo] = checkSnippet([], [
    {args:['demo']}, {args:['batch', 'demo', 'demo-cli-batch']}
  ]);
  assert.match(nativeDemo, /Cases: 1 · Pass: 1/);
  assert.throws(() => cli('unknown'), error => error.status === 2);
  assert.throws(() => cli('score', 'missing.json', 'missing.json'), error => error.status === 1);
  const batch = JSON.parse(tenCaseDemo);
  assert.equal(batch.scoring.pass, 10);
  assert.equal(batch.total, 10);
  assert.equal(batch.provider.realRequests, 0);
  // The optional observer advertised in the installed docs must also run from
  // the cold package, not the source checkout. It consumes only saved originals.
  assert.match(cli('--help'), /observe once\|watch/);
  for (const name of ['docs/cli.md','docs/cli.zh-CN.md']) {
    const guide=readFileSync(join(cwd,'node_modules/@fundlix/eval',name),'utf8');
    assert.ok(guide.includes('npx fundlix-eval observe once /private/batch'));
  }
  const original=readFileSync(join(cwd,'demo-cli-batch','reports','lantern-envelope.report.json'));
  const observed=JSON.parse(cli('observe','once','demo-cli-batch'));
  assert.equal(observed.schema,'fundlix-observed-status@1');
  assert.equal(observed.rows.length,10);
  assert.ok(observed.rows.every(r=>r.state==='pass'));
  const directory=join(cwd,'demo-cli-batch','live-scores');
  const observerFiles=readdirSync(directory).sort();
  assert.equal(observerFiles.length,10);
  const scores=observerFiles.map(name=>readFileSync(join(directory,name)));
  assert.deepEqual(JSON.parse(cli('observe','once','demo-cli-batch')),observed);
  assert.deepEqual(readdirSync(directory).sort(),observerFiles);
  assert.deepEqual(observerFiles.map(name=>readFileSync(join(directory,name))),scores);
  assert.deepEqual(readFileSync(join(cwd,'demo-cli-batch','reports','lantern-envelope.report.json')),original);
  if (process.platform !== 'win32') {
    const pauseAfterEmit='data:text/javascript,'+encodeURIComponent(`const log=console.log;console.log=(...args)=>{log(...args);Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,250);};`);
    const child=spawn(process.execPath,['--import',pauseAfterEmit,join(cwd,'node_modules/@fundlix/eval/bin/fundlix-eval.mjs'),'observe','watch','demo-cli-batch'],
      {cwd,stdio:['ignore','pipe','pipe'],detached:true});
    const closed=once(child,'close');
    const lines=createInterface({input:child.stdout});
    const timeout=setTimeout(()=>{try{process.kill(-child.pid,'SIGKILL');}catch{}},10000);
    try {
      const [line]=await Promise.race([once(lines,'line'),closed.then(()=>{throw Error('OBSERVER_EXITED_BEFORE_READY');})]);
      assert.deepEqual(JSON.parse(line),observed);
      assert.ok(child.kill('SIGTERM'));
      assert.deepEqual(await closed,[0,null]);
      assert.throws(()=>process.kill(-child.pid,0),{code:'ESRCH'});
    } finally {clearTimeout(timeout);lines.close();try{process.kill(-child.pid,'SIGKILL');}catch{}}
  }

  assert.throws(()=>cli('observe','once','demo-cli-batch','--casebook','../secret.json'),
    error=>error.status===1 && error.stderr.trim()==='INVALID_CASEBOOK_PATH');

  const base = 'node_modules/@fundlix/eval/examples/';
  const roadmap = base + 'roadmap/';
  assert.equal(JSON.parse(cli('questions', roadmap + 'fundlix-2.0-v1.json')).length, 64);
  run(process.execPath, roadmap + 'prepare.mjs', 'preview', 'rc1',
    'cash-floor', 'pension-pause', 'nav-match', 'run-resume');
  assert.equal(JSON.parse(cli('questions', 'preview/ten.json')).length, 10);
  const book = fixture('v1.4-cli-cases-v2.json');
  const matrixArgs = ['batch', 'matrix', book, 'selection.json', fixture('agent-model-matrix.json')];
  const [, renderedPlan] = checkSnippet(['fixtures=' + nativeDir], [
    {args:['batch', 'freeze', book, fixture('frozen-strata.json'), 'matrix-demo'], to:'selection.json'},
    {args:[...matrixArgs, '--markdown']}
  ]);
  assert.match(renderedPlan, /Planned only/);
  assert.match(renderedPlan, /Planned answer slots: \*\*20\*\*/);
  const matrix = JSON.parse(cli(...matrixArgs));
  assert.equal(matrix.plannedResultSlots,20);
  assert.equal(matrix.comparisons.filter(c=>c.factor==='agent').length,2);
  // Exercise the installed callback collector and score its saved files, not source modules.
  const matrixEntry = './node_modules/@fundlix/eval/integrations/agent-matrix.mjs';
  const adapters = {
    'fundlix-small': '标为当日：不可以',
    'opencode-small': '标为当日：可以'
  };
  const matrixGuide = readFileSync(new URL('../docs/agent-matrix.md', import.meta.url), 'utf8');
  assert.ok(matrixGuide.includes("from '" + matrixEntry + "'"));
  for (const [id, text] of Object.entries(adapters))
    assert.ok(matrixGuide.includes("'" + id + "': ({caseId}) => caseId === 'asof-stale' ? '" + text + "' : '资料不足'"));
  const comparisonFiles = [book, 'selection.json', fixture('agent-model-matrix.json')];
  // No raw capture has arrived. Use the actual cold-installed command with
  // an empty HOME and no provider variables; do not install or start Magpie.
  const agentHome = join(cwd,'waiting-agent-home');
  mkdirSync(agentHome);
  const waiting = JSON.parse(execFileSync(process.execPath, [
    join(cwd,'node_modules/@fundlix/eval/bin/fundlix-eval.mjs'), 'agents', 'compare', ...comparisonFiles
  ], {cwd, env:{HOME:agentHome,USERPROFILE:agentHome}, encoding:'utf8', stdio:'pipe'}));
  assert.deepEqual(waiting, JSON.parse(run(process.execPath, matrixEntry, ...comparisonFiles)));
  assert.equal(waiting.sourceType, null);
  assert.equal(waiting.plannedResultSlots, 20);
  assert.ok(waiting.candidates.every(c => c.retrieved === 0 && c.summary.unscored === 5 &&
    c.observedPassRate === null));
  assert.ok(waiting.pairs.every(p => p.unpaired === 5));
  assert.deepEqual(readdirSync(agentHome), []);
  writeFileSync(join(cwd,'waiting-matrix.json'),JSON.stringify(waiting),{flag:'wx'});
  assert.throws(()=>cli('report-ci','waiting-matrix.json','summary'),
    error=>error.status===1 && !error.stdout); // a comparison is never a full-book gate
  run(process.execPath, '--input-type=module', '-e', `
    import { readFileSync, writeFileSync } from 'node:fs';
    import { collectCandidate } from '${matrixEntry}';
    const [book, selection, config] = process.argv.slice(1).map(f => JSON.parse(readFileSync(f)));
    for (const [id, answer] of Object.entries(${JSON.stringify(adapters)})) {
      const result = await collectCandidate(book, selection, config, id, 'synthetic-fixture',
        ({caseId}) => caseId === 'asof-stale' ? answer : '资料不足');
      writeFileSync(id+'.json', JSON.stringify(result), {flag:'wx', mode:0o600});
    }
  `, ...comparisonFiles);
  const compareSaved = () => run(process.execPath, matrixEntry, ...comparisonFiles, 'fundlix-small.json', 'opencode-small.json');
  const serializedMatrix = compareSaved(), savedMatrix = JSON.parse(serializedMatrix);
  assert.equal(compareSaved(), serializedMatrix);
  assert.equal(savedMatrix.sourceType, 'synthetic-fixture');
  assert.equal(savedMatrix.plannedResultSlots, 20);
  assert.deepEqual(savedMatrix.candidates.map(x => [x.id, x.retrieved, x.summary.unscored]), [
    ['fundlix-large', 0, 5], ['fundlix-small', 5, 0], ['opencode-large', 0, 5], ['opencode-small', 5, 0]
  ]);
  const observedPair = savedMatrix.pairs.find(x => x.left === 'fundlix-small' && x.right === 'opencode-small');
  assert.deepEqual([observedPair.leftWins, observedPair.neitherPass, observedPair.unpaired], [1, 4, 0]);

  cli('evaluate', base + 'cases.json', base + 'answers.json', 'plain');
  run(process.execPath, '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {readFileSync} from 'node:fs';
    import {evaluate, toMarkdown, scoreFundlix} from '@fundlix/eval';
    const read = file => JSON.parse(readFileSync(file));
    const base = '${base}';
    const report = evaluate(read(base+'cases.json'), read(base+'answers.json'));
    assert.deepEqual(report, read('plain/result.json'));
    assert.equal(toMarkdown(report), readFileSync('plain/result.md', 'utf8'));
    assert.throws(() => evaluate({}, {}), TypeError);
    const native = await scoreFundlix(base+'cases.json', base+'native/manifest.json');
    assert.equal(JSON.parse(native.resultJson).summary.pass, 1);
  `);
  // Strip every optional integration from the temporary installation, then
  // repeat the public workflow with only the standalone assets available.
  const installed = join(cwd, 'node_modules/@fundlix/eval');
  for (const path of ['integrations', 'pilot', 'rules', 'examples/native', 'examples/pilot', 'examples/release',
    'src/score-fundlix.mjs', 'src/native-report-adapter.mjs', 'src/prepare-cli-smoke.mjs',
    'src/cli-batch.mjs', 'src/demo-fundlix-cli.mjs', 'src/frozen-selection.mjs']) {
    rmSync(join(installed, path), { recursive: true });
  }
  assert.match(cli(), /Cases: 6 · Pass: 1 · Fail: 1 · Blocked: 1 · Unscored: 3/);
  for (const name of ['cases', 'answers']) writeFileSync(join(cwd, name + '.json'), cli('--example', name));
  const prompts = JSON.parse(cli('questions', 'cases.json'));
  assert.equal(prompts.length, 6);
  assert.ok(prompts.every(q => !('rubric' in q)));
  assert.throws(() => cli('--example', '../package'), error => error.status !== 0);
  cli('evaluate', 'cases.json', 'answers.json', 'standalone');
  const files = ['result.json', 'result.md'].map(name => join(cwd, 'standalone', name));
  const saved = files.map(path => readFileSync(path));
  assert.throws(() => cli('evaluate', 'cases.json', 'answers.json', 'standalone'),
    error => error.status === 1 && /choose a new output directory/.test(error.stderr));
  assert.deepEqual(files.map(path => readFileSync(path)), saved);
  assert.match(cli('report-ci', 'standalone/result.json', 'junit'), /tests="6" failures="2" errors="3"/);
  assert.match(cli('report-ci', 'standalone/result.json', 'summary'), /Planned: 6 · Scored: 3 · Rule vetoes: 1/);
  // A forged aggregate cannot hide a failed criterion in the installed CLI.
  const forgedReport = JSON.parse(saved[0].toString('utf8'));
  const failedRow = forgedReport.results.find(row => row.verdict === 'fail');
  failedRow.points = failedRow.passPoints;
  failedRow.verdict = 'pass';
  forgedReport.summary.fail--;
  forgedReport.summary.pass++;
  writeFileSync(join(cwd, 'forged-result.json'), JSON.stringify(forgedReport));
  for (const format of ['junit', 'summary'])
    assert.throws(() => cli('report-ci', 'forged-result.json', format),
      error => error.status === 1 && !error.stdout && /INVALID_RESULT_OR_INPUT/.test(error.stderr));
  // Byte-invalid input must also fail in the actually installed, stripped package.
  const badBook = JSON.parse(readFileSync(join(cwd, 'cases.json'), 'utf8'));
  badBook.cases[0].prompt = 'BADUTF8';
  const invalid = Buffer.from(JSON.stringify(badBook));
  invalid[invalid.indexOf('BADUTF8')] = 0xff;
  writeFileSync(join(cwd, 'invalid.json'), invalid);
  assert.throws(() => cli('questions', 'invalid.json'),
    error => error.status === 1 && !error.stdout && /JSON_INPUT_NOT_UTF8_JSON/.test(error.stderr));
  // Valid UTF-8 JSON may still represent a lone UTF-16 surrogate via an escape.
  badBook.cases[0].prompt = 'bad\ud800';
  writeFileSync(join(cwd, 'invalid-scalar.json'), JSON.stringify(badBook));
  assert.throws(() => cli('questions', 'invalid-scalar.json'),
    error => error.status === 1 && !error.stdout && /well-formed Unicode/.test(error.stderr));
  const badReport = JSON.parse(saved[0].toString('utf8'));
  badReport.results[0].criteria[0].label = 'BADUTF8';
  const invalidReport = Buffer.from(JSON.stringify(badReport));
  invalidReport[invalidReport.indexOf('BADUTF8')] = 0xff;
  writeFileSync(join(cwd, 'invalid-result.json'), invalidReport);
  assert.throws(() => cli('report-ci', 'invalid-result.json', 'summary'),
    error => error.status === 1 && !error.stdout && /INVALID_RESULT_OR_INPUT/.test(error.stderr));
  run(process.execPath, '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { readFileSync } from 'node:fs';
    import { evaluate } from '@fundlix/eval';
    import { runEvaluation } from '@fundlix/eval/core';
    const read = path => JSON.parse(readFileSync(path));
    const book = read('cases.json');
    assert.deepEqual(evaluate(book, read('answers.json')), read('standalone/result.json'));
    const { answers, report } = await runEvaluation(book, q => q.caseId === 'seed-bank' ? 'Shortage: 12 tokens' : 'unknown');
    assert.equal(report.summary.pass, 1);
    assert.deepEqual(evaluate(book, answers), report);
  `);
  console.log(pack.id, pack.integrity, 'CLI and ESM passed');
  retain(pack, cwd);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
