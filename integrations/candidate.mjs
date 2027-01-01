// Operator-only adapter. No imports from Fundlix or provider SDKs in the offline core.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { renameSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../src/is-main.mjs';
import { adaptManifest, adaptDerivedManifest, originalAnswerView, readJson, validRunId, readBoundedNativeBytes, readBoundedNativeJson } from '../src/native-report-adapter.mjs';
import { evaluate } from '../src/evaluate.mjs';
import { acquireWriter, nativeJson } from '../src/native-operator.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, data) =>
  writeFileSync(path, JSON.stringify(data) + '\n', { mode: 0o600, flag: 'wx' });
const check = (ok, code) => {
  if (!ok) throw Error(code);
};
const inputs = [
  'plan.json',
  'project/project.json',
  'batch/manifest.json',
  'batch/tasks.json',
  'batch/release-casebook.json'
];

export function fingerprint(dir,{bounded=false}={}) {
  const read=bounded?readBoundedNativeBytes:readFileSync;
  const plan=bounded?readBoundedNativeJson(join(dir,'plan.json')).doc:json(join(dir,'plan.json'));
  const files = [
    ...inputs,
    ...plan.cases.map(({ caseId }) => {
      check(/^[a-z][a-z0-9-]{0,63}$/.test(caseId), 'INVALID_ID');
      return 'batch/questions/' + caseId + '.txt';
    })
  ];
  return hash(
    JSON.stringify(
      files.map((name) => {
        const path = join(dir, name);
        check(realpathSync(path) === path, 'INPUT_MOVED');
        return [name, hash(read(path))];
      })
    )
  );
}

export async function grade(dir, index, frozen, { persist = true, onVerifiedAnswer, sourceType = 'operator-capture', boundedArchive = false } = {}) {
  // Archive inspection is a read-only use of the existing grader. Its
  // bounded reads do not change live capture or scoring defaults.
  check(!boundedArchive||!persist,'ARCHIVE_READ_ONLY');
  const bounded=sourceType==='synthetic-fixture'||boundedArchive;
  const read=bounded?path=>readBoundedNativeJson(path).doc:json;
  check(fingerprint(dir,{bounded}) === frozen, 'FROZEN_INPUT_CHANGED');
  const batch = join(dir, 'batch'),
    manifest = read(join(batch, 'manifest.json'));
  const item = manifest.cases[index],
    c = read(join(batch, 'release-casebook.json')).cases[index];
  const report = 'reports/' + item.caseId + '.report.json';
  const file = join(batch, item.caseId + '.capture.json');
  const single = { ...manifest, cases: [{ ...item, report }] };
  check((sourceType==='operator-capture'||(sourceType==='synthetic-fixture'&&!persist))&&manifest.sourceType===sourceType, 'INVALID_SOURCE');
  if (!existsSync(join(batch, report))) return null;
  if (persist && !existsSync(file)) save(file, single);
  const expected = hash(JSON.stringify(single) + '\n');
  const options={rejectDuplicateKeys:bounded};
  const { answerJson, provenanceJson } = existsSync(file) ? await adaptManifest(file,options) : await adaptDerivedManifest(batch,single,options);
  const provenance = JSON.parse(provenanceJson);
  check(provenance.manifestSha256 === expected, 'CAPTURE_CHANGED');
  const source = provenance.records[0];
  check(read(join(dir, item.caseId + '.readback')) === source.reportSha256, 'READBACK_CHANGED');
  if (!source.answerSha256) return null;
  const answers=JSON.parse(answerJson);
  const [result] = evaluate(
    { schema: 'fundlix-eval-cases@1', cases: [c] }, answers
  ).results;
  const reveal=()=>{if(onVerifiedAnswer)onVerifiedAnswer(answers.answers[0]?.answer);};
  check(fingerprint(dir,{bounded}) === frozen, 'FROZEN_INPUT_CHANGED');
  const score = {
    frozen,
    source,
    verdict: result.verdict,
    points: result.points,
    maximum: result.maximum
  };
  const path = join(dir, item.caseId + '.score.json');
  if (!existsSync(path)) {
    if (!persist) {reveal();return score;} // compute against the original, write no sidecar
    save(path, score);
  }
  check(
    JSON.stringify((await readJson(path,options)).doc) === JSON.stringify(score),
    'ORIGINAL_OR_SCORE_CHANGED'
  );
  reveal();
  return score;
}

// The original @2 local pilot retains its strict 10/10 rule. New plans
// already freeze their release threshold in the host planner; consume it here.
// Host prepare-native runs verifyPlan (including unique case IDs and groups)
// before writing tasks; the local fingerprint subsequently binds their exact bytes.
const legacyRule = Object.freeze({ planned: 10, minQualified: 10 });
export function candidateRule(plan) {
  if (plan?.schema === 'fundlix-release-preflight-plan@2') {
    check(Array.isArray(plan.cases) && plan.cases.length === 10 &&
      !['questionCount', 'minPassRateBps', 'minQualified', 'caseGroups'].some(k => Object.hasOwn(plan,k)),
      'INVALID_BATCH_POLICY');
    return legacyRule;
  }
  const { questionCount: planned, minQualified, minPassRateBps } = plan ?? {};
  check(plan?.schema === 'fundlix-release-preflight-plan@3' &&
    [10,20,30].includes(planned) && Array.isArray(plan.cases) && plan.cases.length === planned &&
    Number.isInteger(minPassRateBps) && minPassRateBps >= 9000 && minPassRateBps <= 10000 &&
    minQualified === Math.ceil(planned * minPassRateBps / 10000), 'INVALID_BATCH_POLICY');
  return { planned, minQualified, minPassRateBps };
}

export function counts(rows, rule = legacyRule) {
  const summary = {
    planned: rule.planned,
    sent: rows.filter((r) => r.sent).length,
    retrieved: rows.filter((r) => r.score).length,
    passed: rows.filter((r) => r.score?.verdict === 'pass').length
  };
  if (rule.minPassRateBps !== undefined) Object.assign(summary, {
    minQualified: rule.minQualified,
    minPassRateBps: rule.minPassRateBps,
    blocked: rows.filter(r => r.score?.verdict === 'blocked').length,
    // Progress can contain only a prefix of the frozen plan. Count unopened,
    // missing and explicitly unscored slots, not just materialized score rows.
    unscored: rule.planned - rows.filter(r => ['pass', 'fail', 'blocked'].includes(r.score?.verdict)).length
  });
  return summary;
}

export function gateExit(summary, enabled = false, rule = legacyRule) {
  return enabled && (!summary || summary.planned !== rule.planned || summary.sent !== rule.planned ||
    summary.retrieved !== rule.planned || !Number.isInteger(summary.passed) ||
    summary.passed < rule.minQualified || summary.passed > rule.planned ||
    (rule.minPassRateBps !== undefined && (summary.minQualified !== rule.minQualified ||
      summary.minPassRateBps !== rule.minPassRateBps || summary.blocked !== 0 || summary.unscored !== 0))) ? 1 : 0;
}

function verifyPin(dir,pin,{candidateSha,requestPath,requestSha256,frozenSha256,boundedArchive=false}) {
  check(!boundedArchive||(typeof candidateSha==='string'&&/^[a-f0-9]{40}$/.test(candidateSha)&&
    typeof requestSha256==='string'&&/^[a-f0-9]{64}$/.test(requestSha256)&&
    typeof frozenSha256==='string'&&/^[a-f0-9]{64}$/.test(frozenSha256)), 'INVALID_ARCHIVE_REGISTRATION');
  const read=boundedArchive?readBoundedNativeBytes:readFileSync;
  check(pin.candidateSha===candidateSha &&
    (requestSha256===undefined||pin.request===requestSha256) &&
    (frozenSha256===undefined||pin.frozen===frozenSha256) &&
    pin.request===hash(read(requestPath)) &&
    fingerprint(dir,{bounded:boundedArchive})===pin.frozen &&
    (!boundedArchive||isDeepStrictEqual(readBoundedNativeJson(join(dir,'freeze.json')).doc,pin)),
    'FROZEN_INPUT_CHANGED');
}

async function currentSlot(dir,index,task,frozen,{persist,onVerifiedAnswer,boundedArchive=false}) {
  const marker=s=>join(dir,task.caseId+'.'+s);
  const attempt=existsSync(marker('attempt')),readback=existsSync(marker('readback')),confirmed=existsSync(marker('sent'));
  let score=null,unverified=false;
  if(attempt && readback) {
    try {score=await grade(dir,index,frozen,{persist,onVerifiedAnswer,boundedArchive});}
    catch {unverified=true;}
  }
  return {sent:!!score||confirmed,attempt,readback,confirmed,score,unverified};
}

// Protected operator port. Caller selects an enrolled directory and pinned request, never a client path.
// Reads the original writer's immutable markers. Does not dispatch, recover or create files.
async function inspectSlot(dir,pin,plan,t,i,{onVerifiedAnswer,boundedArchive=false}={}){
  const read=boundedArchive?path=>readBoundedNativeJson(path).doc:json;
  check(t.caseId===plan.cases[i].caseId && /^[a-z][a-z0-9-]{0,63}$/.test(t.caseId) &&
    validRunId(t.runId),'INVALID_BATCH');
  const marker=s=>join(dir,t.caseId+'.'+s);
  const present=s=>{
    if(!existsSync(marker(s)))return false;
    check(read(marker(s))===t.runId,'RUN_MARKER_MISMATCH');
    return true;
  };
  const reserved=present('reserved'), submitted=present('submitted');
  const proof=await currentSlot(dir,i,t,pin.frozen,{persist:false,onVerifiedAnswer,boundedArchive});
  if(proof.attempt) present('attempt');
  if(proof.confirmed) present('sent');
  check((!submitted||reserved) && (!proof.attempt||submitted) &&
    (!(proof.confirmed||proof.readback)||proof.attempt), 'RUN_MARKER_MISMATCH');
  const {score}=proof;
  const state=proof.unverified?'unverified-capture':score?'scored':proof.readback&&proof.attempt?'no-scored-readback':proof.confirmed?'sent-awaiting-readback':
    proof.attempt?'send-unknown':submitted?'submitted':reserved?'submission-unconfirmed':'not-started';
  const slot={caseId:t.caseId,runId:t.runId,state,verdict:score?.verdict??null,
    ...(score?{evidence:{points:score.points,maximum:score.maximum,
      reportSha256:score.source.reportSha256,answerSha256:score.source.answerSha256}}:{})};
  return {proof,slot};
}

function inspectionInputs(dir,expected) {
  const read=expected.boundedArchive?path=>readBoundedNativeJson(path).doc:json;
  const pin=read(join(dir,'freeze.json'));
  // Bound an archived plan's number of fingerprint inputs before reading them.
  if(expected.boundedArchive)candidateRule(read(join(dir,'plan.json')));
  verifyPin(dir,pin,expected);
  const plan=read(join(dir,'plan.json')), rule=candidateRule(plan);
  const {tasks}=read(join(dir,'batch/tasks.json'));
  check(Array.isArray(tasks)&&tasks.length===rule.planned,'INVALID_BATCH');
  return {pin,plan,rule,tasks};
}

export async function inspectRun(dir,expected) {
  const {pin,plan,rule,tasks}=inspectionInputs(dir,expected);
  const slots=[],rows=[];
  for(const [i,t] of tasks.entries()) {
    const {proof,slot}=await inspectSlot(dir,pin,plan,t,i,{boundedArchive:expected.boundedArchive});
    rows.push(proof);slots.push(slot);
  }
  verifyPin(dir,pin,expected);
  return {schema:'fundlix-eval-run-view@1',candidateSha:pin.candidateSha,frozenSha256:pin.frozen,
    summary:counts(rows,rule),slots};
}

// Explicit one-case original reader. No aggregate, no native child, no write.
export async function inspectEvidence(dir, expected, caseId) {
  const {pin,plan,tasks}=inspectionInputs(dir,expected);
  const index=tasks.findIndex(task=>task.caseId===caseId);
  check(index>=0,'EVIDENCE_NOT_VERIFIED');
  let answer;
  const {proof,slot}=await inspectSlot(dir,pin,plan,tasks[index],index,{onVerifiedAnswer:v=>{answer=v;},boundedArchive:expected.boundedArchive});
  check(slot.state==='scored'&&proof.score&&typeof answer==='string','EVIDENCE_NOT_VERIFIED');
  const read=expected.boundedArchive?readBoundedNativeBytes:readFileSync;
  const question=new TextDecoder('utf-8',{fatal:true}).decode(read(join(dir,'batch/questions',caseId+'.txt')));
  verifyPin(dir,pin,expected);
  const {source,verdict,points,maximum}=proof.score;
  return originalAnswerView({frozenSha256:pin.frozen,source,question,answer,verdict,points,maximum});
}

export async function main([mode, checkout, example, ...flags], {
  signal, emit=value=>console.log(JSON.stringify(value)), expectedRequestSha, expectedFrozen
}={}) {
  const ensureActive=()=>check(!signal?.aborted,'CANDIDATE_INTERRUPTED');
  ensureActive();
  check(
    ['freeze', 'first', 'next', 'all', 'status', 'inspect', 'evidence'].includes(mode) &&
      checkout &&
      example &&
      (mode==='evidence'?(flags.length===1&&/^[a-z][a-z0-9-]{0,63}$/.test(flags[0])):
        (!flags.length || (mode === 'status' && flags.length === 1 && flags[0] === '--gate'))),
    'USAGE'
  );
  if (example === '--example') example = join(root, 'examples/release');
  const repo = realpathSync(checkout),
    request = resolve(example, 'request.json');
  const requestBytes=readFileSync(request);
  if (expectedRequestSha!==undefined) check(hash(requestBytes)===expectedRequestSha,'REQUEST_CHANGED');
  const { candidateSha, version }=JSON.parse(requestBytes);
  check(
    typeof version === 'string' &&
      /^\d+\.\d+\.\d+$/.test(version) &&
      typeof candidateSha === 'string' &&
      /^[a-f0-9]{40}$/.test(candidateSha),
    'INVALID_REQUEST'
  );
  const parent = join(homedir(), '.fundlix-eval');
  const readonly=mode==='inspect'||mode==='evidence';
  if (!readonly) mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = join(existsSync(parent)?realpathSync(parent):parent, version),
    batch = join(dir, 'batch'),
    project = join(dir, 'project');
  const clean = { PATH: process.env.PATH, HOME: homedir(), ...(readonly?{GIT_OPTIONAL_LOCKS:'0'}:{}) };
  function command(bin, args, env = clean) {
    return execFileSync(bin, args, {
      cwd: repo,
      env,
      encoding: 'utf8',
      timeout: 90000,
      maxBuffer: 4 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  }
  function candidate() {
    check(
      command('git', ['rev-parse', 'HEAD']).trim() === candidateSha &&
        !command('git', ['status', '--porcelain', '--untracked-files=normal']).trim(),
      'CANDIDATE_CHANGED'
    );
  }
  // Unlike the bounded, local planning commands, the native CLI may dispatch a
  // provider request. Stop its local process on interruption and await its
  // exit before returning. The pre-existing attempt marker remains consumed.
  const cli=(args,env=clean)=>nativeJson(repo,args,env,{signal,timeout:90000,interrupted:'CANDIDATE_INTERRUPTED'});
  candidate();
  // CLI and an authorized host UI must not concurrently mutate one operator run.
  // Read-only inspect can return while the writer is running.
  const writer=dir+'.writer';
  if(mode==='inspect' && !existsSync(join(dir,'freeze.json')) && !existsSync(dir)){
    emit({schema:'fundlix-eval-candidate-unfrozen@1',version,candidateSha,requestSha256:hash(requestBytes)});
    return 0;
  }
  const release=readonly?()=>{}:acquireWriter(writer,'CANDIDATE_WRITER_BUSY');
  try {
  if (mode === 'freeze') {
    check(!existsSync(dir), 'ALREADY_RESERVED');
    const bank = json(join(root, 'examples/native/v1.4-cli-cases-v2.json'));
    bank.cases.push(...json(resolve(example, 'changes.json')));
    const book = join(dir, 'bank.json'),
      plan = join(dir, 'plan.json');
    mkdirSync(dir, { mode: 0o700 });
    try {
      save(book, bank);
      const runPlan = (action, ...tail) =>
        command(process.execPath, [
          'scripts/release-preflight-plan.mjs',
          action,
          repo,
          root,
          request,
          book,
          ...tail
        ]);
      check(hash(readFileSync(request))===hash(requestBytes),'REQUEST_CHANGED');
      writeFileSync(plan, runPlan('build'), { flag: 'wx', mode: 0o600 });
      runPlan('prepare-native', plan, batch, 'eval-' + randomUUID());
      const config = 'fixtures/research-cli-live-astra.json';
      const init = await cli(['project', 'init', '--project', project, '--config', config]);
      check(
        init.config.gateway.model === 'gpt-6.3-astra' &&
          init.config.limits.model === 1 &&
          init.config.limits.maxRounds === 1,
        'INVALID_PROFILE'
      );
      save(join(dir, 'freeze.json'), {
        candidateSha,
        request: hash(requestBytes),
        frozen: fingerprint(dir)
      });
    } catch (error) {
      // A fresh directory cannot dispatch without freeze.json. Preserve failed inputs for diagnosis.
      if (!existsSync(join(dir, 'freeze.json'))) renameSync(dir, dir + '.incomplete-' + randomUUID());
      throw error;
    }
  }
  const expected = { candidateSha, requestPath:request };
  if (readonly) {
    emit(mode==='inspect'?await inspectRun(dir,expected):await inspectEvidence(dir,expected,flags[0]));
    return 0;
  }
  const pin = json(join(dir, 'freeze.json'));
  if(expectedFrozen!==undefined) check(pin.frozen===expectedFrozen,'FROZEN_INPUT_CHANGED');
  const verify = () => verifyPin(dir,pin,expected);
  verify();
  const { tasks } = json(join(batch, 'tasks.json'));
  const rule = candidateRule(json(join(dir, 'plan.json')));
  check(Array.isArray(tasks) && tasks.length === rule.planned, 'INVALID_BATCH');
  const rows = [];
  const next = tasks.findIndex((t) => !existsSync(join(dir, t.caseId + '.attempt')));
  for (const [i, t] of tasks.entries()) {
    ensureActive();
    const marker = (s) => join(dir, t.caseId + '.' + s);
    const route = ['--project', project, '--run', t.runId];
    const active =
      (mode === 'first' && i === 0) ||
      (mode === 'next' && i === next) ||
      (mode === 'all' && (i === 0 || rows.some((row) => row.score) || existsSync(marker('attempt'))));
    if (active) {
      candidate();
      verify();
      const key = process.env.ETF_OPENAI_API_KEY;
      if (!existsSync(marker('attempt'))) check(key && key.trim() === key, 'CLI_API_KEY_ENV_REQUIRED');
      if (!existsSync(marker('reserved'))) {
        save(marker('reserved'), t.runId);
        const submitted = await cli([
          'run',
          'submit',
          ...route,
          '--question',
          join(batch, t.questionFile),
          '--manifest',
          'none',
          '--approve-provider',
          '--approve-data',
          '--approve-cost'
        ]);
        check(submitted.runId === t.runId, 'SUBMIT_MISMATCH');
        save(marker('submitted'), t.runId);
      }
      check(existsSync(marker('submitted')), 'SUBMISSION_UNCONFIRMED');
      if (!existsSync(marker('attempt'))) {
        candidate();
        verify();
        check(
          json(marker('submitted')) === t.runId && !existsSync(join(batch, t.reportFile)),
          'PREEXISTING_REPORT_OR_WRONG_RUN'
        );
        save(marker('attempt'), t.runId);
        // Ambiguous completion consumes the slot. Only read-only report recovery is safe.
        try {
          const work = await cli(['run', 'work', ...route], { ...clean, ETF_OPENAI_API_KEY: key });
          if (work.output?.runId === t.runId && work.output.status === 'completed')
            save(marker('sent'), t.runId);
        } catch {
          console.error('WORK_UNCONFIRMED', t.caseId);
          ensureActive();
        }
      }
      if (
        existsSync(marker('attempt')) &&
        (!existsSync(marker('readback')) || !existsSync(join(batch, t.reportFile)))
      ) {
        try {
          const original = await cli(['run', 'report', ...route, '--eval-batch', batch]);
          const captured = await readJson(join(batch, t.reportFile));
          check(
            original.runId === t.runId && isDeepStrictEqual(original, captured.doc),
            'READBACK_MISMATCH'
          );
          if (!existsSync(marker('readback'))) save(marker('readback'), captured.sha256);
        } catch {
          console.error('REPORT_UNAVAILABLE', t.caseId);
          ensureActive();
        }
      }
    }
    const proof=await currentSlot(dir,i,t,pin.frozen,{persist:true});
    if (proof.unverified) console.error('UNSCORED', t.caseId);
    verify();
    rows.push(proof);
    if (active && mode === 'all' && i < rule.planned - 1) emit(counts(rows,rule));
  }
  ensureActive();
  candidate();
  verify();
  const summary = counts(rows, rule);
  emit(summary);
  return gateExit(summary, flags.length > 0, rule);
  } finally {
    release();
  }
}

export async function candidateCli(args) {
  const controller=new AbortController();
  let interrupted=0;
  const stop=code=>{if(!interrupted){interrupted=code; controller.abort();}};
  const terminate=()=>stop(143), interrupt=()=>stop(130);
  process.on('SIGTERM',terminate);process.on('SIGINT',interrupt);
  try {
    process.exitCode = await main(args,{signal:controller.signal});
  } catch (e) {
    console.error(
      /^[A-Z_]+$/.test(e.message)
        ? e.message
        : e.code === 'EEXIST'
          ? 'ALREADY_RESERVED'
          : 'CANDIDATE_COMMAND_FAILED'
    );
    process.exitCode = 2;
  } finally {
    process.off('SIGTERM',terminate);process.off('SIGINT',interrupt);
    if(interrupted)process.exitCode=interrupted;
  }
}

if (isMain(import.meta)) await candidateCli(process.argv.slice(2));
