// Original operator for the public 30-task pilot and shared ordinary amount writer. Nothing in L0 imports this module.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  linkSync,
  mkdtempSync,
  rmSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { isMain } from '../src/is-main.mjs';
import { isDeepStrictEqual as same } from 'node:util';
import { adaptManifest, originalAnswerView, readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { check, digest, hash, hex, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { grade, compare } from '../pilot/report.mjs';
import { unknown } from '../pilot/evidence.mjs';
import { acquireWriter, nativeJson } from '../src/native-operator.mjs';
import { ordinaryReviewExposure,verifyReviewSubject } from '../advisory/review-workflow.mjs';
import { ordinaryBudget, reportedCost, slotExposure, validateSlotReservation, ordinaryAdmission, buildSlotReservation, budgetDay } from '../src/ordinary-budget.mjs';

const routes = { luna: 'gpt-6-luna', terra: 'gpt-6.1-terra', astra: 'gpt-6.3-astra' };
// Publish complete bytes without replacing another operator's reservation.
// An interrupted write can leave a private scratch directory, never a partial marker.
function save(path, value) {
  const scratch = mkdtempSync(path + '.writing-');
  try {
    const staged = join(scratch, 'data');
    writeFileSync(staged, selectionJson(value), { flag: 'wx', mode: 0o600 });
    linkSync(staged, path);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
function bytes(path) {
  check(realpathSync(path) === path, 'PATH_CHANGED');
  return readFileSync(path);
}
const load = (path) => JSON.parse(bytes(path));
const sha = (key) => typeof key === 'string' && /^[0-9a-f]{40}$/.test(key);
const clean = { HOME: homedir(), PATH: process.env.PATH };
function checkout(repo, commit) {
  check(sha(commit) && realpathSync(repo) === repo, 'CHECKOUT');
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, env: {...clean,GIT_OPTIONAL_LOCKS:'0'}, encoding: 'utf8', stdio: 'pipe' }).trim();
  check(
    git('rev-parse', 'HEAD') === commit &&
      !git('status', '--porcelain', '--untracked-files=normal'),
    'CHECKOUT_CHANGED'
  );
}
const ensureActive=signal=>check(!signal?.aborted,'STUDY_INTERRUPTED');
function cli(repo,args,key,signal) {
  const env=key?{...clean,ETF_OPENAI_API_KEY:key}:clean;
  return nativeJson(repo,args,env,{signal,interrupted:'STUDY_INTERRUPTED'});
}

export function schedule(roles) {
  check(
    Array.isArray(roles) &&
      roles.length &&
      roles.every((r) => typeof r === 'string' && Object.hasOwn(routes, r)) &&
      new Set(roles).size === roles.length,
    'MODELS'
  );
  const orders = roles.map((_, i) => [...roles.slice(i), ...roles.slice(0, i)]);
  if (roles.length === 3) orders.push(...orders.slice().map((x) => x.slice().reverse()));
  return suite.book.cases.map((_, i) => orders[i % orders.length].slice());
}

// New, explicit ordinary text-only preparation profile. The provider's
// input-token/tariff bounds and shared amount admission are a separate host
// fact; these project limits alone never authorize a live call.
function requestProfile(value){
  check(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===2&&
    Object.hasOwn(value,'schema')&&Object.hasOwn(value,'maxOutputTokens')&&value.schema==='fundlix-study-single-response@1'&&
    Number.isSafeInteger(value.maxOutputTokens)&&value.maxOutputTokens>=256&&value.maxOutputTokens<=32768,
    'INVALID_STUDY_REQUEST_PROFILE');
  return {schema:value.schema,maxOutputTokens:value.maxOutputTokens};
}
function profileSummary(profile,managed=false){return {schema:profile.schema,maxModelRequests:1,maxOutputTokens:profile.maxOutputTokens,amountAdmission:managed?'host-reservation-required':'unavailable'};}
function nativeLimitMatches(project,profile){
  return !profile||(project.gateway.maxOutputTokens===profile.maxOutputTokens&&
    project.limits?.model===1&&project.limits?.maxRounds===1&&project.limits?.tool===1&&project.limits?.maxTools===1);
}
const config = (role,profile) => ({
  schemaVersion: 'research-project@1',
  gateway: {
    mode: 'live',
    provider: 'openai-direct',
    protocol: 'responses',
    endpoint: 'https://api.openai.com/v1/responses',
    model: routes[role],
    apiKeyEnv: 'ETF_OPENAI_API_KEY',
    ...(profile?{maxOutputTokens:profile.maxOutputTokens}:{})
  },
  openAIResponsesProfile: 'text-only-comparison@1',
  capabilities: ['report'],
  ...(profile?{limits:{model:1,maxRounds:1,tool:1,maxTools:1}}:{})
});
const makePlan = (controls, role) =>
  plan({
    id: 'pilot-' + role,
    agent: 'single',
    model: 'openai/' + routes[role],
    sourceType: 'operator-capture',
    configSha256: digest(controls)
  });
const paths = (dir, role) => ({
  project: join(dir, role),
  input: join(dir, role + '.config.json'),
  plan: join(dir, role + '.plan.json')
});
function previewStudy(path,repo,commit,roles,profile,managed) {
  schedule(roles);
  checkout(repo,commit);
  check(!existsSync(path),'ALREADY_RESERVED');
  const requestSha256=digest({commit,roles,suiteSha256,...(profile?{requestProfile:profile}:{})});
  return {schema:'fundlix-study-unfrozen@1',requestSha256,candidateSha:commit,
    models:roles.map(role=>({role,model:routes[role]})),planned:roles.length*suite.book.cases.length,
    ...(profile?{requestProfile:profileSummary(profile,managed)}:{})};
}

async function freeze(path, repo, commit, roles, signal,profile) {
  ensureActive(signal);
  const order = schedule(roles);
  checkout(repo, commit);
  mkdirSync(path, { mode: 0o700 });
  const dir = realpathSync(path);
  const controls = {
    schema: profile?'fundlix-study@2':'fundlix-study@1',
    id: randomUUID(),
    commit,
    roles,
    order,
    suiteSha256,
    ...(profile?{requestProfile:profile}:{})
  };
  const projects = {};
  let baseline;
  for (const role of roles) {
    const p = paths(dir, role);
    save(p.input, config(role,profile));
    const result = await cli(repo, ['project', 'init', '--project', p.project, '--config', p.input],undefined,signal);
    const project = load(join(p.project, 'project.json'));
    check(
      same(project.config, result.config) &&
        same(project.config.gateway, config(role,profile).gateway) &&
        project.config.openAIResponsesProfile === config(role,profile).openAIResponsesProfile &&
        same(project.config.capabilities, ['report']) && nativeLimitMatches(project.config,profile),
      'PROFILE'
    );
    const common = structuredClone(project.config);
    delete common.gateway.model;
    baseline ??= common;
    check(same(baseline, common), 'RUNTIME_DEFAULTS_DIFFER');
    projects[role] = hash(bytes(join(p.project, 'project.json')));
  }
  ensureActive(signal);
  controls.defaults = baseline;
  for (const role of roles) save(paths(dir, role).plan, makePlan(controls, role));
  for (const c of suite.book.cases)
    writeFileSync(join(dir, c.id + '.txt'), c.prompt, { mode: 0o600, flag: 'wx' });
  const lock = { controls, projects };
  save(join(dir, 'study.json'), lock);
  return { studySha256: digest(lock), planned: roles.length * suite.book.cases.length };
}

function openStudy(dir, pin) {
  const lockPath = join(dir, 'study.json');
  const lock = load(lockPath);
  check(hex(pin) && digest(lock) === pin, 'WRONG_STUDY');
  const { controls, projects } = lock;
  const profile=controls.schema==='fundlix-study@2'?requestProfile(controls.requestProfile):undefined;
  check(
    (controls.schema==='fundlix-study@1'||(profile&&same(controls.requestProfile,profile))) &&
      controls.suiteSha256 === suiteSha256 &&
      same(controls.order, schedule(controls.roles)),
    'STALE_SUITE'
  );
  const plans = {};
  for (const role of controls.roles) plans[role] = makePlan(controls, role);
  function verify() {
    check(digest(load(lockPath)) === pin, 'STUDY_CHANGED');
    for (const role of controls.roles) {
      const p = paths(dir, role),projectBytes=bytes(join(p.project,'project.json'));
      check(
        hash(projectBytes) === projects[role] &&
          same(load(p.input), config(role,profile)) &&
          nativeLimitMatches(profile?JSON.parse(projectBytes).config:null,profile) &&
          same(load(p.plan), plans[role]),
        'PROJECT_CHANGED'
      );
    }
    for (const c of suite.book.cases)
      check(hash(bytes(join(dir, c.id + '.txt'))) === hash(c.prompt), 'QUESTION_CHANGED');
  }
  verify();
  const jobs = controls.order.flatMap((roles, i) =>
    roles.map((role) => {
      const ticket = plans[role].tickets[i];
      const prefix = join(dir, role + '-' + ticket.caseId);
      const file = (ext) => prefix + '.' + ext;
      const { project } = paths(dir, role);
      const question = join(dir, ticket.caseId + '.txt');
      return { i, role, ticket, project, question, file };
    })
  );
  return { dir, controls, plans, jobs, verify, pin,profile };
}

function manifest(job) {
  const { caseId, runId, caseVersion, rubricVersion, promptSha256 } = job.ticket;
  return {
    schema: 'fundlix-cli-report-manifest@1',
    sourceType: 'operator-capture',
    cases: [
      {
        caseId,
        runId,
        caseVersion,
        rubricVersion,
        promptSha256,
        report: job.role + '-' + caseId + '.report.json'
      }
    ]
  };
}
function verifyTask(job) {
  const { project, ticket } = job;
  const task = load(join(project, 'tasks', ticket.runId + '.json')).definition;
  const record = load(join(project, 'project.json'));
  check(
    task.runId === ticket.runId &&
      task.projectId === record.projectId &&
      same(task.config, record.config) &&
      hash(task.question) === ticket.promptSha256 &&
      task.sourceManifestSha256 === null,
    'TASK_CHANGED'
  );
}

async function original(job, path = job.file('manifest')) {
  const { ticket } = job;
  const { answerJson, provenanceJson } = await adaptManifest(path);
  const provenance = JSON.parse(provenanceJson);
  check(provenance.manifestSha256 === digest(manifest(job)), 'MANIFEST_CHANGED');
  const source = provenance.records[0],
    answer = JSON.parse(answerJson).answers[0];
  check(
    source.runId === ticket.runId && source.promptSha256 === ticket.promptSha256,
    'WRONG_REPORT'
  );
  return { source, answer };
}

function attempt(job, answer, latencyMs) {
  const { caseId, runId } = job.ticket;
  const value = answer?.status === 'completed' ? answer.answer : null;
  return {
    caseId,
    runId,
    status: value === null ? 'failed' : 'completed',
    answer: value,
    answerSha256: value === null ? null : hash(value),
    latencyMs,
    costMicrosUsd: null,
    costEvidence: 'unknown',
    handling: null
  };
}
function envelope(plan, attempts, observed = unknown) {
  return {
    schema: 'fundlix-pilot-evidence@1',
    planSha256: digest(plan),
    attempts,
    observed,
    unknownReason: 'unavailable'
  };
}
function score(study, job, row) {
  const p = study.plans[job.role];
  return grade(p, envelope(p, [row])).report.rows[job.i];
}

function marker(study, job) {
  return { studySha256: study.pin, runId: job.ticket.runId };
}
function checkMarkers(study, job) {
  const { file } = job;
  const id = marker(study, job);
  const submitted = existsSync(file('submitted')),
    started = existsSync(file('work'));
  const stored=load(file('reserved')),budget=study.profile?stored.budget:undefined;
  check(same(stored,study.profile?{...id,budget}:id),'RESERVATION_CHANGED');
  if(study.profile)validateSlotReservation(budget,routes[job.role],study.profile.maxOutputTokens);
  if (!existsSync(file('manifest'))) {
    // The process can stop between reserving the slot and writing the manifest.
    check(
      !submitted && !started &&
        !['usage', 'report.json', 'score', 'rejected'].some((k) => existsSync(file(k))),
      'RESERVATION_CHANGED'
    );
    return { submitted, started,budget };
  }
  check(same(load(file('manifest')), manifest(job)), 'RESERVATION_CHANGED');
  if (submitted) check(same(load(file('submitted')), id), 'SUBMISSION_CHANGED');
  if (started) check(submitted && same(load(file('work')), id), 'WORK_CHANGED');
  return { submitted, started,budget };
}

async function snapshot(study, job) {
  const { file } = job;
  const present = existsSync(file('reserved'));
  const saved = existsSync(file('score'));
  if (!present) {
    check(
      !['manifest', 'work', 'submitted', 'report.json', 'score', 'usage', 'rejected'].some((k) =>
        existsSync(file(k))
      ),
      'ORPHAN'
    );
    return null;
  }
  const { submitted, started,budget } = checkMarkers(study, job);
  if (submitted) verifyTask(job);
  if (existsSync(file('rejected'))) {
    const rejection=load(file('rejected')),budgetViolation=study.profile&&rejection?.budgetViolation===true;
    check(
      started && !saved && same(rejection,{...marker(study,job),...(budgetViolation?{budgetViolation:true}:{})}),
      'REJECTION_CHANGED'
    );
    return { submitted, started,budget,budgetViolation, rejected:true, row: attempt(job, null, null), pending: false };
  }
  if (!saved) return { submitted, started,budget, row: null, pending: true };
  const stored = load(file('score'));
  const captured = existsSync(file('report.json')) ? await original(job) : null;
  check(captured && started, 'REPORT_WITHOUT_WORK');
  const row = attempt(job, captured?.answer, stored.result.latencyMs);
  const usage = existsSync(file('usage')) ? load(file('usage')) : null;
  const settledAtMs=study.profile?stored.budgetSettledAtMs:undefined;
  if(study.profile)check(Number.isSafeInteger(settledAtMs)&&settledAtMs>=budget.reservedAtMs,'SNAPSHOT_CHANGED');
  check(
    same(stored, {
      ...marker(study, job),
      submitted,
      started,
      source: captured?.source ?? null,
      result: score(study, job, row),
      usageSha256: usage ? digest(usage) : null,
      ...(study.profile?{budgetReservationSha256:digest(budget),budgetSettledAtMs:settledAtMs}:{})
    }),
    'SNAPSHOT_CHANGED'
  );
  return { submitted, started,budget,settledAtMs,row, pending: false, usage, result:stored.result, source:captured.source };
}

// Read only the original managed Study slots. Call under the one shared
// admission writer (not under a new per-interface accounting store).
export async function ordinaryStudyExposure(directory,pin,nowMs,offsetMinutes){
  const study=openStudy(realpathSync(directory),pin);
  check(study.profile,'UNMANAGED_ORDINARY_STUDY');
  let amountMicrosUsd=0,unresolved=0;
  for(const job of study.jobs){
    const s=await snapshot(study,job);
    if(!s)continue;
    check(!s.budgetViolation,'BUDGET_WIRE_BOUND_MISMATCH');
    const exposure=slotExposure(s.budget,routes[job.role],study.profile.maxOutputTokens,{usage:s.usage,settledAtMs:s.settledAtMs},nowMs,offsetMinutes);
    amountMicrosUsd+=exposure.amountMicrosUsd;
    check(Number.isSafeInteger(amountMicrosUsd),'BUDGET_OVERFLOW');
    if(exposure.unresolved)unresolved++;
  }
  study.verify();
  return {amountMicrosUsd,unresolved};
}

// One shared admission factory; no arbitrary callback can open managed live work.
const managedReservations=new WeakSet();
export const isManagedStudyReservation=value=>managedReservations.has(value);
const amount=x=>Number.isSafeInteger(x)&&x>=0;
export function sharedStudyReservation({registeredStudies,studyRoot,pricePolicyFile,dayOffsetMinutes,
  confirmWireBound,verifiedExternalExposure,clock=Date.now}){
  check(typeof registeredStudies==='function'&&typeof pricePolicyFile==='string'&&typeof studyRoot==='string'&&
    resolve(studyRoot)===studyRoot&&realpathSync(studyRoot)===studyRoot&&
    typeof confirmWireBound==='function'&&typeof verifiedExternalExposure==='function'&&typeof clock==='function','HOST_BUDGET_REQUIRED');
  budgetDay(clock(),dayOffsetMinutes);
  const writerPath=join(studyRoot,'.ordinary-budget.writer');
  const reserve=async(subject,record)=>{
    const release=acquireWriter(writerPath,'ORDINARY_BUDGET_WRITER_BUSY');
    try{
      const now=clock(),day=budgetDay(now,dayOffsetMinutes);
      const {doc,sha256:policySha256}=await readJson(pricePolicyFile),policy=ordinaryBudget(doc);
      const entries=await registeredStudies();
      check(Array.isArray(entries)&&entries.length>0,'ORDINARY_REGISTRY_REQUIRED');
      const registry=entries.map(entry=>{
        check(typeof entry?.directory==='string'&&dirname(entry.directory)===studyRoot&&
          /^[a-z0-9][a-z0-9._-]{0,127}$/.test(basename(entry.directory))&&!entry.directory.endsWith('.writer')&&
          (entry.kind==='review'?hex(entry.workflowSha256):hex(entry.studySha256))&&realpathSync(entry.directory)===entry.directory,'ORDINARY_REGISTRY_INVALID');
        return entry.kind==='review'?{kind:'review',directory:entry.directory,workflowSha256:entry.workflowSha256}:{directory:entry.directory,studySha256:entry.studySha256};
      }).sort((a,b)=>a.directory.localeCompare(b.directory));
      check(new Set(registry.map(x=>x.directory)).size===registry.length&&
        registry.some(x=>subject.kind==='review'?x.kind==='review'&&x.directory===subject.workflowDirectory&&x.workflowSha256===subject.workflowSha256:
          x.kind!=='review'&&x.directory===subject.directory&&x.studySha256===subject.studySha256),'ORDINARY_REGISTRY_INVALID');
      if(subject.kind==='review')await verifyReviewSubject(subject);
      // Independent enrollment must cover every physical ordinary Study in
      // the one configured state root. Do not let a removed UI enrollment or
      // restart quietly drop an existing (possibly still unresolved) hold.
      for(const entry of readdirSync(studyRoot,{withFileTypes:true})){
        const path=join(studyRoot,entry.name);
        check(entry.isDirectory(),'ORDINARY_REGISTRY_INVALID');
        if(entry.name.endsWith('.writer')){
          try{check(readdirSync(path).length===0,'ORDINARY_REGISTRY_INVALID');}
          catch(error){if(error.code!=='ENOENT')throw error;} // a completed empty writer may disappear during readback
          continue;
        }
        check(registry.some(x=>x.directory===path),'ORDINARY_REGISTRY_INCOMPLETE');
      }
      // Host must independently confirm matching route, account tariff, exact
      // wire input/output/no-retry bound. A caller's question count is not it.
      const bound=await confirmWireBound(subject);
      check(bound?.maxOutputTokens===subject.profile.maxOutputTokens&&bound?.maxRequests===1,'UNBOUNDED_OR_UNKNOWN_EXPOSURE');
      // Committed exposure outside this registry and actual release exposure
      // must be independently verified figures. In addition, the separate
      // release lane needs a proven hard ceiling: its future concurrent work
      // must not outrun the amount held back here. Null is never zero.
      const other=await verifiedExternalExposure({day,policySha256});
      check(amount(other?.ordinaryOutsideRegistryMicrosUsd)&&amount(other?.releaseExposureMicrosUsd)&&
        amount(other?.releaseHardCapMicrosUsd)&&hex(other?.sourceSha256)&&hex(other?.releaseBoundProofSha256),
        'UNBOUNDED_OR_UNKNOWN_EXPOSURE');
      let current=other.ordinaryOutsideRegistryMicrosUsd;
      for(const entry of registry){
        const exposure=entry.kind==='review'?await ordinaryReviewExposure(entry.directory,entry.workflowSha256,now,dayOffsetMinutes):
          await ordinaryStudyExposure(entry.directory,entry.studySha256,now,dayOffsetMinutes);
        current+=exposure.amountMicrosUsd;
        check(amount(current),'BUDGET_OVERFLOW');
      }
      const exposure={ordinaryExposureMicrosUsd:current,releaseExposureMicrosUsd:other.releaseExposureMicrosUsd,releaseHardCapMicrosUsd:other.releaseHardCapMicrosUsd};
      const admission=ordinaryAdmission(policy,exposure,subject.model,bound);
      check(admission.allowed,admission.reason);
      // If midnight occurred during authoritative readbacks, restart with
      // current evidence rather than silently spending against yesterday.
      const reservedAtMs=clock();
      check(budgetDay(reservedAtMs,dayOffsetMinutes)===day,'BUDGET_DAY_CHANGED');
      const reservation=buildSlotReservation(policy,subject.model,bound,{
        policySha256,externalExposureSha256:other.sourceSha256,releaseBoundProofSha256:other.releaseBoundProofSha256,registrySha256:digest(registry),reservedAtMs,dayOffsetMinutes
      },exposure);
      // The single atomic write is the existing original slot marker under
      // both writers. It remains a hold even if the original process dies.
      record(reservation);
      return true;
    }finally{release();}
  };
  managedReservations.add(reserve);
  return reserve;
}

function telemetry(work, role) {
  const list = work?.usageDiagnostics;
  if (!list?.length) return null;
  check(Array.isArray(list) && list.length === 1, 'WIRE_MISMATCH');
  const d = list[0].comparison;
  check(
    d?.model === routes[role] &&
      d.reasoningSha256 === null &&
      d.toolsSha256 === hash('[]') &&
      hex(d.systemSha256) &&
      hex(d.requestWithoutModelSha256),
    'WIRE_MISMATCH'
  );
  const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
  return {
    requestSha256: d.requestWithoutModelSha256,
    systemSha256: d.systemSha256,
    input: count(list[0].normalized?.input),
    output: count(list[0].normalized?.output),
    cached: count(d.cachedInputTokens)
  };
}

// A failed transport can still mean an unknown upstream outcome. Only the
// native adapter decides whether a readback is terminal. Never publish a
// pending file under the immutable report name.
async function stageReport(job, report) {
  const scratch = mkdtempSync(job.file('readback-'));
  try {
    const binding = manifest(job);
    const temporary = join(scratch, binding.cases[0].report);
    const path = join(scratch, 'manifest');
    save(path, binding);
    save(temporary, report);
    const captured = await original(job, path);
    if (captured.answer.status === 'pending') return false;
    linkSync(temporary, job.file('report.json'));
    return true;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function collect(study, job, repo, recover, key,signal,reserveOrdinarySlot) {
  const { file, question, project, ticket, role } = job;
  const id = marker(study, job);
  const validate = () => {
    ensureActive(signal);
    checkout(repo, study.controls.commit);
    study.verify();
  };
  const run = (action, extra = [], secret) =>
    cli(repo, ['run', action, '--project', project, '--run', ticket.runId, ...extra], secret,signal);
  validate();
  const start = Date.now();
  if (!recover) {
    check(typeof key === 'string' && key.trim() === key && key.length, 'CLI_API_KEY_ENV_REQUIRED');
    if(study.profile){
      let wrote=false;
      const admitted=await reserveOrdinarySlot({
        directory:study.dir,studySha256:study.pin,runId:ticket.runId,role,model:routes[role],
        commit:study.controls.commit,profile:structuredClone(study.profile)
      },budget=>{
        check(!wrote,'DUPLICATE_BUDGET_RESERVATION');
        validate();
        validateSlotReservation(budget,routes[role],study.profile.maxOutputTokens);
        save(file('reserved'),{...id,budget});wrote=true;
      });
      check(admitted===true&&wrote,'ORDINARY_ADMISSION_REQUIRED');
    }else save(file('reserved'), id);
    save(file('manifest'), manifest(job));
    const receipt = await run('submit', [
      '--question',
      question,
      '--manifest',
      'none',
      '--approve-provider',
      '--approve-data',
      '--approve-cost'
    ]);
    check(receipt.runId === ticket.runId, 'SUBMIT_MISMATCH');
    save(file('submitted'), id);
    validate();
    verifyTask(job);
    check(!existsSync(file('report.json')) && !existsSync(file('score')), 'PREEXISTING_CAPTURE');
    save(file('work'), id);
    let work;
    try {
      work = await run('work', ['--usage-diagnostics'], key);
    } catch {
      /* Same-Run readback only. An actual operator stop must stop here. */
      ensureActive(signal);
    }
    let usage;
    try {
      usage = telemetry(work, role);
      if(study.profile&&usage){
        const {budget}=checkMarkers(study,job);
        check(usage.input===null||usage.input<=budget.bound.maxInputTokens,'BUDGET_WIRE_BOUND_MISMATCH');
        check(usage.output===null||usage.output<=budget.bound.maxOutputTokens,'BUDGET_WIRE_BOUND_MISMATCH');
      }
    } catch (error) {
      save(file('rejected'),study.profile&&['BUDGET_WIRE_BOUND_MISMATCH','WIRE_MISMATCH'].includes(error.message)?{...id,budgetViolation:true}:id);
      throw error;
    }
    if (usage) save(file('usage'), usage);
  }
  const { submitted, started,budget } = checkMarkers(study, job);
  check(started, 'NO_WORK_TO_RECOVER');
  verifyTask(job);
  check(!existsSync(file('rejected')), 'REJECTED_CAPTURE');
  let report;
  try {
    report = await run('report');
  } catch {
    ensureActive(signal);
    // Only a failed read is recoverable. Binding failures still stop immediately.
    if (!recover) throw Error('READBACK_UNAVAILABLE');
    return { role, caseId: ticket.caseId, status: 'pending', reason: 'READBACK_UNAVAILABLE' };
  }
  if (report?.runId !== ticket.runId) {
    save(file('rejected'), id);
    throw Error('WRONG_REPORT');
  }
  if (!existsSync(file('report.json'))) {
    try {
      if (!(await stageReport(job, report)))
        return { role, caseId: ticket.caseId, status: 'pending' };
    } catch (error) {
      if (!existsSync(file('report.json')) && /^REPORT_/.test(error.message))
        save(file('rejected'), id);
      throw error;
    }
  }
  let captured;
  try {
    captured = await original(job);
  } catch (error) {
    save(file('rejected'), id);
    throw error;
  }
  const { answer, source } = captured;
  // A crash can leave an unscored file. Bind its exact bytes to this read
  // before allowing it to count, even when it already existed on disk.
  check(source.reportSha256 === digest(report), 'READBACK_CHANGED');
  check(answer.status !== 'pending', 'UNRESOLVED_CAPTURE');
  const row = attempt(job, answer, recover ? null : Date.now() - start);
  const result = score(study, job, row);
  const usage = existsSync(file('usage')) ? load(file('usage')) : null;
  validate();
  verifyTask(job);
  save(file('score'), {
    ...id,
    submitted,
    started,
    source,
    result,
    usageSha256: usage ? digest(usage) : null,
    ...(study.profile?{budgetReservationSha256:digest(budget),budgetSettledAtMs:Date.now()}:{})
  });
  return { role, caseId: ticket.caseId, status: result.status, verdict: result.verdict };
}

async function summarize(study) {
  const { plans, controls, jobs } = study;
  const rows = {},
    bodies = new Map(),
    arms = {},
    counts = {},
    diagnostics = {};
  for (const role of controls.roles) {
    rows[role] = [];
    diagnostics[role] = [];
  }
  const snapshots = [];
  for (const job of jobs) {
    const snap = await snapshot(study, job);
    snapshots.push(snap);
    if (!snap) continue;
    rows[job.role].push(snap);
    if (snap.usage) {
      const { requestSha256 } = snap.usage;
      check(!bodies.has(job.i) || bodies.get(job.i) === requestSha256, 'REQUEST_MISMATCH');
      bodies.set(job.i, requestSha256);
      diagnostics[job.role].push(snap.usage);
    }
  }
  study.verify();
  for (const role of controls.roles) {
    const records = rows[role],
      p = plans[role],
      facts = diagnostics[role];
    const complete = records.filter((r) => r.row?.status === 'completed');
    const observed = { ...unknown };
    if (complete.length && complete.every((r) => r.usage)) {
      const systems = new Set(complete.map((r) => r.usage.systemSha256));
      check(systems.size === 1, 'SYSTEM_DRIFT');
      Object.assign(observed, {
        providerSha256: hash(config(role).gateway.provider),
        modelRevisionSha256: hash(routes[role]),
        toolsSha256: hash('[]'),
        systemPromptSha256: [...systems][0]
      });
    }
    arms[role] = envelope(
      p,
      records.flatMap((s) => (s.row ? [s.row] : [])),
      observed
    );
    const report = grade(p, arms[role]).report;
    counts[role] = {
      planned: p.tickets.length,
      submitted: records.filter((r) => r.submitted).length,
      retrieved: report.summary.completed,
      passed: report.summary.passed,
      pending: records.filter((r) => r.pending).length,
      observedRequests: facts.length
    };
  }
  return { snapshots, counts, arms };
}

// Public-source, host-private read adapter. It exposes only the exact original
// slots, validated score metadata and pair counts, not answer text or config.
function projectStudyView(study,{snapshots,counts,arms},managed) {
  const {controls,plans,jobs,pin}=study;
  const slots=jobs.map((job,i)=>{
    const s=snapshots[i];
    let reservation;
    if(s?.budget){
      const {maximumMicrosUsd,policySha256,reservedAtMs,dayOffsetMinutes}=s.budget;
      const exposure=s.budgetViolation?null:slotExposure(s.budget,routes[job.role],study.profile.maxOutputTokens,{usage:s.usage,settledAtMs:s.settledAtMs},Date.now(),dayOffsetMinutes);
      reservation={maximumMicrosUsd,policySha256,day:budgetDay(reservedAtMs,dayOffsetMinutes),
        state:s.budgetViolation?'wire-bound-violation':exposure.unresolved?'held-unknown':'verified-usage'};
    }
    const state=!s?'not-started':s.rejected?'unverified-capture':s.result?'scored':
      s.started?'send-unknown':s.submitted?'submitted':'submission-unconfirmed';
    return {role:job.role,position:job.i,caseId:job.ticket.caseId,runId:job.ticket.runId,state,
      verdict:s?.result?.verdict??null,
      ...(s?.source?{evidence:{reportSha256:s.source.reportSha256,answerSha256:s.source.answerSha256}}:{}),
      ...(reservation?{reservation}:{})};
  });
  const pairs=[];
  for(const [i,left] of controls.roles.entries())for(const right of controls.roles.slice(i+1)) {
    try {
      const p=compare(plans[left],arms[left],plans[right],arms[right]);
      pairs.push({left,right,state:'comparable',axis:p.axis,byGroup:p.byGroup,
        pairedLatencyMs:p.pairedLatencyMs,unverifiedControls:p.unverifiedControls});
    } catch(error) {
      // Do not manufacture a pair from unmatched observations. Keep both
      // independent model counts readable; pair CLI retains its own error.
      pairs.push({left,right,state:'unavailable',reason:/^[A-Z_]+$/.test(error.message)?error.message:'PAIR_UNAVAILABLE'});
    }
  }
  return {schema:'fundlix-study-view@1',studySha256:pin,candidateSha:controls.commit,
    models:controls.roles.map(role=>({role,model:routes[role],summary:counts[role]})),summary:counts,slots,pairs,
    ...(study.profile?{requestProfile:profileSummary(study.profile,managed)}:managed?{managedLegacyReadonly:true}:{})};
}

async function projectStudyBudget(study,snapshots,policyPath){
  const {controls,jobs,pin}=study;
  const {doc,sha256:policySha256}=await readJson(policyPath);
  const policy=ordinaryBudget(doc);
  const models=controls.roles.map(role=>{
    const rows=snapshots.filter((_,i)=>jobs[i].role===role),model=routes[role];
    let observed=0,unknown=0,estimatedMicrosUsd=0,untouched=0,notStarted=0;
    for(const row of rows){
      if(!row){untouched++;continue;}
      if(!row.started){notStarted++;continue;}
      const cost=reportedCost(policy,model,row.usage);
      if(!cost){unknown++;continue;}
      observed++;estimatedMicrosUsd+=cost.estimatedMicrosUsd;
      check(Number.isSafeInteger(estimatedMicrosUsd),'BUDGET_OVERFLOW');
    }
    return {role,model,planned:rows.length,observed,unknown,untouched,notStarted,
      priceSourceSha256:policy.tariffs.get(model)?.sourceSha256??null,estimatedObservedMicrosUsd:observed?estimatedMicrosUsd:null};
  });
  // This historical Study has no frozen wire/price reservation or daily
  // timestamps. It is not an amount-authorized batch or a daily total.
  return {schema:'fundlix-study-budget-preview@1',studySha256:pin,policySha256,
    ordinaryLimitMicrosUsd:policy.ordinaryLimitMicrosUsd,releaseReservedMicrosUsd:policy.releaseReservedMicrosUsd,
    estimateScope:'observed-originals-whole-study-only',dailySpendVerified:false,executionAdmission:false,models};
}

export async function main([mode, path, ...args], emit = () => {},{signal,expectedPreparationSha,reserveOrdinarySlot}={}) {
  ensureActive(signal);
  const managed=isManagedStudyReservation(reserveOrdinarySlot);
  check(
    path &&
      ['preview', 'freeze', 'status', 'inspect', 'budget-preview', 'evidence', 'first', 'next', 'rest', 'recover', 'report', 'pair'].includes(mode),
    'USAGE'
  );
  if (mode === 'freeze'||mode==='preview') {
    const [repo, commit, ...roles] = args;
    const profile=roles.at(-2)==='--request-profile'?requestProfile((await readJson(roles.splice(-2,2)[1])).doc):undefined;
    check(!managed||profile,'MANAGED_LEGACY_STUDY_READONLY');
    check(repo && sha(commit), 'USAGE');
    const absolute=resolve(path),dir=join(realpathSync(dirname(absolute)),basename(absolute));
    const checkoutPath=realpathSync(repo);
    if(mode==='preview')return previewStudy(dir,checkoutPath,commit,roles,profile,managed);
    if(expectedPreparationSha!==undefined)
      check(previewStudy(dir,checkoutPath,commit,roles,profile).requestSha256===expectedPreparationSha,'STUDY_PREPARATION_CHANGED');
    const release=acquireWriter(dir+'.writer','STUDY_WRITER_BUSY');
    try{return await freeze(dir,realpathSync(repo),commit,roles,signal,profile);}
    finally{release();}
  }
  const [pin, ...tail] = args;
  const dir=realpathSync(path),mutating=['first','next','rest','recover'].includes(mode);
  const release=mutating?acquireWriter(dir+'.writer','STUDY_WRITER_BUSY'):()=>{};
  try {
  const study = openStudy(dir, pin);
  const { controls, plans, jobs } = study;
  if (mode==='evidence'){
    check(tail.length===2,'USAGE');
    const [role,caseId]=tail;
    const job=jobs.find(j=>j.role===role&&j.ticket.caseId===caseId);
    check(job,'EVIDENCE_NOT_VERIFIED');
    const snap=await snapshot(study,job);
    check(snap?.result&&snap.source?.answerSha256&&snap.row?.answerSha256===snap.source.answerSha256,'EVIDENCE_NOT_VERIFIED');
    const question=new TextDecoder('utf-8',{fatal:true}).decode(bytes(job.question));
    study.verify();
    const {verdict,value,basis,references}=snap.result;
    return originalAnswerView({frozenSha256:pin,source:snap.source,question,answer:snap.row.answer,verdict,fields:{value,basis,references}});
  }
  const { snapshots, counts, arms } = await summarize(study);
  if (mode === 'inspect') {
    check(!tail.length||(tail.length===2&&tail[0]==='--budget-policy'),'USAGE');
    const view=projectStudyView(study,{snapshots,counts,arms},managed);
    if(tail.length){
      try{view.budget=await projectStudyBudget(study,snapshots,tail[1]);}
      catch{view.budget={schema:'fundlix-study-budget-unavailable@1',executionAdmission:false,reason:'PRICE_POLICY_UNAVAILABLE'};}
    }
    return view;
  }
  if (mode==='budget-preview') {
    check(tail.length===1,'USAGE');
    return projectStudyBudget(study,snapshots,tail[0]);
  }
  if (mode === 'status') {
    check(!tail.length, 'USAGE');
    return counts;
  }
  if (mode === 'report' || mode === 'pair') {
    check(
      tail.length === (mode === 'pair' ? 2 : 1) &&
        tail.every((role) => controls.roles.includes(role)),
      'USAGE'
    );
    const [a, b] = tail;
    return mode === 'report'
      ? grade(plans[a], arms[a]).report
      : compare(plans[a], arms[a], plans[b], arms[b]);
  }
  const recover = mode === 'recover';
  // The bounded project is ready for no-paid preparation, not a proof of
  // shared dollar admission. Unlike legacy manually operated historical
  // studies, a new bounded study may not cross this seam without the real
  // host reservation integration. Do not consume a slot or call native.
  check(recover||!study.profile||managed,'ORDINARY_ADMISSION_REQUIRED');
  check(recover||!managed||study.profile,'MANAGED_LEGACY_STUDY_READONLY');
  check(tail.length === (recover ? 1 : 2) && (recover || tail[1] === '--live'), 'USAGE');
  const repo = realpathSync(tail[0]);
  const first = jobs.filter((j) => j.i === 0);
  if (mode === 'rest')
    check(
      first.every((_, i) => snapshots[i]),
      'FIRST_NOT_STARTED'
    );
  const next = jobs.findIndex((_, n) => !snapshots[n]);
  let unavailable = false;
  for (const [n, job] of jobs.entries()) {
    const s = snapshots[n];
    if (
      recover
        ? !s?.pending || !existsSync(job.file('work'))
        : s || (mode === 'first' && job.i !== 0) || (mode === 'next' && n !== next)
    )
      continue;
    const event = await collect(
      study,
      job,
      repo,
      recover,
      recover ? undefined : process.env.ETF_OPENAI_API_KEY,
      signal,reserveOrdinarySlot
    );
    emit(event);
    if (event.reason === 'READBACK_UNAVAILABLE') unavailable = true;
    if (event.status === 'pending' && !recover) break;
  }
  check(!unavailable, 'READBACK_UNAVAILABLE');
  ensureActive(signal);
  return (await summarize(study)).counts;
  } finally {release();}
}
if (isMain(import.meta)) {
  const controller=new AbortController();let interrupted=0;
  const stop=code=>{if(!interrupted){interrupted=code;controller.abort();}};
  const terminate=()=>stop(143),interrupt=()=>stop(130);
  process.on('SIGTERM',terminate);process.on('SIGINT',interrupt);
  try {
    const output = await main(process.argv.slice(2), (row) => console.error(JSON.stringify(row)),{signal:controller.signal});
    process.stdout.write(selectionJson(output));
  } catch (error) {
    // CLI exceptions may contain child stderr, arguments or private reports.
    console.error(/^[A-Z_]+$/.test(error?.message) ? error.message : 'STUDY_COMMAND_FAILED');
    process.exitCode = 2;
  } finally {
    process.off('SIGTERM',terminate);process.off('SIGINT',interrupt);
    if(interrupted)process.exitCode=interrupted;
  }
}
