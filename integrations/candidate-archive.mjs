// Historical local evidence is not live admission, a signed receipt or an
// archive translator. This port only reads the operator's original format.
import { lstatSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { readBoundedNativeJson } from '../src/native-report-adapter.mjs';
import { inspectRun, inspectEvidence } from './candidate.mjs';

const sha = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const caseId = /^[a-z][a-z0-9-]{0,63}$/;
const valid = (value, pattern) => typeof value === 'string' && pattern.test(value);
function check(ok, code) { if(!ok)throw Error(code); }

// A local operator (or already-authorized host) independently registers these
// three values before retiring the checkout. Never derive trust by reading
// the archive's own freeze.json, or accept an archive path from a browser.
export async function inspectCandidateArchive(mode, archive, request, registered, selectedCase) {
  check((mode==='archive-inspect'&&selectedCase===undefined||mode==='archive-evidence'&&valid(selectedCase,caseId))&&
    typeof archive==='string'&&archive.length>0&&typeof request==='string'&&request.length>0,
    'USAGE');
  const {candidateSha,requestSha256,frozenSha256}=registered??{};
  check(valid(candidateSha,commit)&&valid(requestSha256,sha)&&valid(frozenSha256,sha),'INVALID_ARCHIVE_REGISTRATION');
  // The caller selects the directory and original request explicitly. No
  // HOME fallback, checkout lookup, Agent process, writer lock or gate.
  const dir=resolve(archive),requestPath=resolve(request);
  check(realpathSync(dir)===dir&&lstatSync(dir).isDirectory(),'ARCHIVE_PATH_INVALID');
  const {doc,sha256}=readBoundedNativeJson(requestPath);
  check(doc?.candidateSha===candidateSha&&valid(doc?.version,/^\d+\.\d+\.\d+$/)&&sha256===requestSha256,
    'REQUEST_CHANGED');
  const expected={candidateSha,requestPath,requestSha256,frozenSha256,boundedArchive:true};
  return mode==='archive-inspect'?inspectRun(dir,expected):inspectEvidence(dir,expected,selectedCase);
}

export async function archiveCli([mode,archive,request,candidateSha,requestSha256,frozenSha256,...tail]) {
  try{
    check(mode==='archive-inspect'&&tail.length===0||mode==='archive-evidence'&&tail.length===1,'USAGE');
    const view=await inspectCandidateArchive(mode,archive,request,{candidateSha,requestSha256,frozenSha256},tail[0]);
    console.log(JSON.stringify(view));
    process.exitCode=0;
  }catch(error){
    // Never include paths, original questions or answers in diagnostics.
    console.error(typeof error?.message==='string'&&/^[A-Z_]+$/.test(error.message)?error.message:'ARCHIVE_UNAVAILABLE');
    process.exitCode=2;
  }
}
