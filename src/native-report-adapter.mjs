// Offline adapter for the public Fundlix Project CLI's original text readback.
import { createHash } from 'node:crypto';
import { constants,openSync,closeSync,fstatSync,lstatSync,readSync,realpathSync } from 'node:fs';
import { mkdir, open, realpath, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isMain } from './is-main.mjs';
import {rejectDuplicateJsonKeys} from './read-local-json.mjs';

const MAX_JSON = 2 * 1024 * 1024;
const MANIFEST = 'fundlix-cli-report-manifest@1';
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fields = (v, names) => object(v) && Object.keys(v).length === names.length && names.every((k) => Object.hasOwn(v, k));
const valid = (v, pattern) => typeof v === 'string' && pattern.test(v);
const digest = (v) => createHash('sha256').update(v).digest('hex');
const sha = /^[a-f0-9]{64}$/;
const caseId = /^[a-z][a-z0-9-]{0,63}$/;
const runId = /^[a-z0-9][a-z0-9._:-]{0,127}$/;
export const validCaseId = value => valid(value, caseId);
export const validRunId = value => valid(value, runId);
const version = /^[1-9][0-9]*$/;
const kinds = new Set(['published-answer', 'degraded-answer', 'partial-answer', 'report']);
const statuses = new Set(['completed', 'failed', 'cancelled', 'active', 'unknown']);

function require(value, code) {
  if (!value) throw new Error(code);
}

// Usage is a separate original-request authority. Neither run report nor field
// presence in #403's opt-in run-work diagnostics provides verified token counts.
export function project(spec, report, reportSha256) {
  const base = { caseId: spec.caseId, caseVersion: spec.caseVersion, rubricVersion: spec.rubricVersion };
  const source = { ...base, promptSha256: spec.promptSha256, runId: spec.runId, reportSha256, answerSha256: null, usage: 'unknown' };
  if (reportSha256 === null) return { row: { ...base, status: 'pending' }, source: { ...source, state: 'no-report' } };
  require(object(report) && report.runId === spec.runId && kinds.has(report.kind) && statuses.has(report.status),
    'REPORT_IDENTITY_OR_SHAPE');
  const unknown = typeof report.code === 'string' && /(?:^|_)UNKNOWN(?:_|$)/.test(report.code);
  if (unknown || report.status === 'unknown' || report.status === 'active') {
    return { row: { ...base, status: 'pending' }, source: { ...source, state: 'unresolved' } };
  }
  if (report.status === 'failed' || report.status === 'cancelled') {
    const reason = report.status === 'cancelled' ? 'Fundlix Run was cancelled.' : 'Fundlix Run failed.';
    return { row: { ...base, status: 'failed', reason }, source: { ...source, state: report.status } };
  }
  // An artifact report, partial answer, or degraded publication is not this
  // bounded original-text profile. Do not silently choose another field.
  require(report.kind === 'published-answer' && report.publicationStatus === 'published', 'REPORT_NOT_ORIGINAL_TEXT');
  const a = report.answer, p = report.publication, r = p?.receipt;
  require(object(a) && typeof a.text === 'string' && a.text.length <= 50_000 && a.text.trim().length > 0 &&
    a.text.isWellFormed() && !a.text.includes('\0') && a.verification === 'at-publication' && valid(a.sha256, sha) &&
    a.bytes === Buffer.byteLength(a.text, 'utf8') && digest(a.text) === a.sha256, 'REPORT_ANSWER_INTEGRITY');
  require(object(p) && object(p.content) && p.content.text === a.text && object(r) &&
    r.schemaVersion === 'publication-receipt@1' && r.runId === spec.runId && r.rootId === spec.runId &&
    r.blockId === 'answer' && r.deliveryOrdinal === 1 && [1, 2, 3].includes(r.revision) &&
    valid(r.payloadHash, sha) && valid(r.bindingHash, sha), 'REPORT_PUBLICATION_BINDING');
  // Modern publication@1 text readback carries a typed content envelope. Its
  // payload hash is SHA-256(JSON.stringify({type: 'text', text})), independent
  // of the raw answer hash. Keep legacy untyped historical reports replayable;
  // that older profile cannot assert a verified payload hash.
  if (Object.hasOwn(p.content, 'type')) {
    require(fields(p.content, ['type', 'text']) && p.content.type === 'text' &&
      r.payloadHash === digest(JSON.stringify({ type: 'text', text: a.text })), 'REPORT_PUBLICATION_PAYLOAD');
  }
  return { row: { ...base, status: 'completed', answer: a.text },
    source: { ...source, state: 'verified-original-text', answerSha256: a.sha256 } };
}

// A minimal explicit private evidence projection, not a raw native report.
// Call only after the existing original capture and score/marker reconciliation.
export function originalAnswerView({frozenSha256,source,question,answer,verdict,points=null,maximum=null,fields=null}) {
  require(valid(frozenSha256,sha)&&source?.state==='verified-original-text'&&
    valid(source.runId,runId)&&valid(source.caseId,caseId)&&
    valid(source.reportSha256,sha)&&valid(source.promptSha256,sha)&&valid(source.answerSha256,sha)&&
    typeof question==='string'&&digest(question)===source.promptSha256&&
    typeof answer==='string'&&digest(answer)===source.answerSha256,
    'EVIDENCE_NOT_VERIFIED');
  return {schema:'fundlix-eval-original-answer@1',frozenSha256,
    caseId:source.caseId,runId:source.runId,caseVersion:source.caseVersion,rubricVersion:source.rubricVersion,
    promptSha256:source.promptSha256,answerSha256:source.answerSha256,reportSha256:source.reportSha256,
    question,answer,verdict,points,maximum,fields};
}

// Synchronous custody reads preserve the original native fingerprint byte
// formula while ensuring a pipe, device, symlink or oversized input cannot
// stall it. Compare the opened file's identity to the still-selected path.
export function readBoundedNativeBytes(file) {
  require(realpathSync(file)===file,'NATIVE_RECEIPT_INPUT_MOVED');
  const selected=lstatSync(file);
  require(selected.isFile()&&selected.size<=MAX_JSON,'NATIVE_RECEIPT_INPUT_UNBOUNDED');
  const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  try {
    const before=fstatSync(fd);
    require(before.isFile()&&before.size<=MAX_JSON,'NATIVE_RECEIPT_INPUT_UNBOUNDED');
    require(before.dev===selected.dev&&before.ino===selected.ino&&before.size===selected.size&&
      before.mtimeMs===selected.mtimeMs&&before.ctimeMs===selected.ctimeMs,'NATIVE_RECEIPT_SNAPSHOT_CHANGED');
    const bytes=Buffer.alloc(before.size+1);
    let count=0;
    while(count<bytes.length){
      const n=readSync(fd,bytes,count,bytes.length-count,null);
      if(!n)break;
      count+=n;
    }
    const after=fstatSync(fd),path=lstatSync(file);
    require(count===before.size&&after.size===before.size&&before.mtimeMs===after.mtimeMs&&before.ctimeMs===after.ctimeMs&&
      path.isFile()&&path.dev===before.dev&&path.ino===before.ino&&path.size===after.size&&
      path.mtimeMs===after.mtimeMs&&path.ctimeMs===after.ctimeMs&&realpathSync(file)===file,'NATIVE_RECEIPT_SNAPSHOT_CHANGED');
    return bytes.subarray(0,count);
  }finally{closeSync(fd);}
}
export function readBoundedNativeJson(file) {
  const body=readBoundedNativeBytes(file);
  try{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(body),doc=JSON.parse(text);
    rejectDuplicateJsonKeys(text);
    return {doc,sha256:digest(body)};
  }catch(error){
    if(error?.message==='JSON_INPUT_DUPLICATE_KEY')throw Error('INPUT_DUPLICATE_JSON_KEY');
    throw Error('INPUT_NOT_UTF8_JSON');
  }
}

export async function readJson(file, {rejectDuplicateKeys=false}={}) {
  const fd = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await fd.stat();
    require(stat.isFile() && stat.size <= MAX_JSON, 'INPUT_NOT_BOUNDED_FILE');
    const bytes = Buffer.alloc(MAX_JSON + 1);
    let count = 0;
    while (count < bytes.length) {
      const { bytesRead } = await fd.read(bytes, count, bytes.length - count);
      if (!bytesRead) break;
      count += bytesRead;
    }
    require(count <= MAX_JSON, 'INPUT_NOT_BOUNDED_FILE');
    const body = bytes.subarray(0, count);
    try {
      const text=new TextDecoder('utf-8',{fatal:true}).decode(body),doc=JSON.parse(text);
      if(rejectDuplicateKeys)rejectDuplicateJsonKeys(text);
      return {doc,sha256:digest(body)};
    }catch(error){
      if(error?.message==='JSON_INPUT_DUPLICATE_KEY')throw Error('INPUT_DUPLICATE_JSON_KEY');
      throw Error('INPUT_NOT_UTF8_JSON');
    }
  } finally { await fd.close(); }
}

async function safeReportPath(parent, path) {
  // Small portable relative layout; no URLs, absolute paths or parent escapes.
  require(valid(path, /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.json$/) && path.length <= 256,
    'MANIFEST_REPORT_PATH');
  const target = resolve(parent, path), offset = relative(parent, target);
  require(offset && offset !== '..' && !offset.startsWith('..' + sep) && !isAbsolute(offset) &&
    await realpath(target) === target, 'MANIFEST_REPORT_PATH');
  return target;
}

export async function adaptManifest(manifestPath,options) {
  const root = await realpath(dirname(resolve(manifestPath)));
  const { doc, sha256: manifestSha256 } = await readJson(manifestPath,options);
  return projectManifest(root, doc, manifestSha256,options);
}

// Score a derived one-case manifest without materializing a file just to read a run.
// The manifest hash uses the same bytes as the candidate writer's JSON snapshot.
export async function adaptDerivedManifest(parent, doc,options) {
  return projectManifest(await realpath(parent), doc, digest(JSON.stringify(doc) + '\n'),options);
}

async function projectManifest(root, doc, manifestSha256,options) {
  require(fields(doc, ['schema', 'sourceType', 'cases']) && doc.schema === MANIFEST &&
    ['synthetic-fixture', 'operator-capture'].includes(doc.sourceType) && Array.isArray(doc.cases) &&
    doc.cases.length >= 1 && doc.cases.length <= 200, 'MANIFEST_SHAPE');
  const cases = new Set(), runs = new Set(), usedReports = new Set();
  const answers = { schema: 'fundlix-eval-answers@1', answers: [] };
  const provenance = { schema: 'fundlix-eval-native-provenance@1', sourceType: doc.sourceType, manifestSha256, records: [] };
  let answerBytes = 0;
  for (const row of doc.cases) {
    require(fields(row, ['caseId', 'caseVersion', 'rubricVersion', 'promptSha256', 'runId', 'report']) &&
      valid(row.caseId, caseId) && valid(row.promptSha256, sha) && valid(row.caseVersion, version) && row.caseVersion.length <= 40 &&
      valid(row.rubricVersion, version) && row.rubricVersion.length <= 40 && validRunId(row.runId) &&
      !cases.has(row.caseId) && !runs.has(row.runId), 'MANIFEST_CASE_OR_RUN');
    cases.add(row.caseId); runs.add(row.runId);
    let result = null;
    if (row.report !== null) {
      const file = await safeReportPath(root, row.report);
      require(!usedReports.has(file), 'MANIFEST_DUPLICATE_REPORT');
      usedReports.add(file);
      result = await readJson(file,options);
    }
    const { row: answer, source } = project(row, result?.doc, result?.sha256 ?? null);
    answerBytes += Buffer.byteLength(JSON.stringify(answer), 'utf8');
    require(answerBytes <= MAX_JSON - 2048, 'ANSWERS_TOO_LARGE');
    answers.answers.push(answer);
    provenance.records.push(source);
  }
  const answerJson = JSON.stringify(answers) + '\n';
  provenance.answersSha256 = digest(answerJson);
  return { answerJson, provenanceJson: JSON.stringify(provenance, null, 2) + '\n' };
}

async function main(args) {
  require(args.length === 2, 'USAGE');
  const [manifestPath, out] = args;
  const { answerJson, provenanceJson } = await adaptManifest(manifestPath);
  // Fresh directory only. Finish the provenance snapshot before publishing
  // answers; each file appears complete and is owner-read-only where supported.
  await mkdir(out, { mode: 0o700 });
  await writeFile(join(out, '.provenance.pending'), provenanceJson, { flag: 'wx', mode: 0o400 });
  await rename(join(out, '.provenance.pending'), join(out, 'provenance.json'));
  await writeFile(join(out, '.answers.pending'), answerJson, { flag: 'wx', mode: 0o400 });
  await rename(join(out, '.answers.pending'), join(out, 'answers.json'));
  process.stdout.write('Wrote answers.json and provenance.json (offline; no usage inferred).\n');
}

if (isMain(import.meta)) {
  main(process.argv.slice(2)).catch((error) => {
    const code = typeof error?.message === 'string' && /^[A-Z_]+$/.test(error.message)
      ? error.message : error?.code === 'EEXIST' ? 'OUTPUT_MUST_BE_NEW' : 'FILE_UNAVAILABLE';
    const detail = code === 'USAGE' ? ': node src/native-report-adapter.mjs MANIFEST.json NEW_OUTPUT_DIR' : '';
    process.stderr.write(`Native report adapter: ${code}${detail}\n`);
    process.exitCode = 1;
  });
}
