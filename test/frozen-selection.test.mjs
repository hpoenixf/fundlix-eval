import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { freezeSelection, pairFrozen, selectionJson, verifySelection } from '../src/frozen-selection.mjs';

const path=n=>fileURLToPath(new URL(n,import.meta.url));
const old=path('../examples/native/v1.4-cli-cases.json'), v2=path('../examples/native/v1.4-cli-cases-v2.json');
const strata=path('../examples/native/frozen-strata.json'), cli=path('../src/cli-batch.mjs');
const prep=path('../src/prepare-cli-smoke.mjs');
const load=async f=>JSON.parse(await readFile(f));
const book=await load(old), plan=await load(strata);
const fixture=await load(path('../examples/native/lantern.report.json'));
const exec=promisify(execFile);
const node=(script,...args)=>exec(process.execPath,[script,...args],{env:{}});
const output=async(...args)=>JSON.parse((await node(cli,...args)).stdout);
const hash=x=>createHash('sha256').update(x).digest('hex');
async function workspace(t){
  const d=await mkdtemp(join(dirname(path('./frozen-selection.test.mjs')),'.selection-'));
  t.after(()=>rm(d,{recursive:true,force:true}));return d;
}
async function put(dir,task,text) {
  const r=structuredClone(fixture);r.runId=task.runId;
  Object.assign(r.publication.receipt,{runId:task.runId,rootId:task.runId});
  r.publication.content.text=text;
  Object.assign(r.answer,{text,bytes:Buffer.byteLength(text),sha256:hash(text)});
  await writeFile(join(dir,task.reportFile),JSON.stringify(r)+'\n');
}
async function create(d,seed,bookPath=old){
  const out=join(d,seed+'-selection.json');
  const {stdout}=await node(cli,'freeze',bookPath,strata,seed);
  await writeFile(out,stdout);return out;
}
async function lane(d,name,selection,prefix) {
  const batch=join(d,name);
  await node(prep,'prepare-frozen',batch,prefix,selection);
  return {batch,tasks:(await load(join(batch,'tasks.json'))).tasks};
}

test('permuted casebook, strata and candidate order yields exactly the same frozen bytes and hash', async t=>{
  const d=await workspace(t), permuted=structuredClone(book), flipped=structuredClone(plan);
  permuted.cases.reverse(); flipped.strata.reverse();
  for (const x of flipped.strata) x.candidates.reverse();
  const b=join(d,'book.json'), p=join(d,'plan.json');
  await writeFile(b,JSON.stringify(permuted));await writeFile(p,JSON.stringify(flipped));
  const a=(await node(cli,'freeze',old,strata,'preview-1')).stdout;
  const z=(await node(cli,'freeze',b,p,'preview-1')).stdout;
  assert.equal(a,z); assert.equal(hash(a),hash(z));
  const chosen=JSON.parse(a);
  assert.deepEqual(chosen.strata.map(s=>s.selected.length),[2,2,1]);
  assert.equal(verifySelection(chosen,book).length,5);
});
test('custom rubric revisions can freeze and plan without becoming native smoke profiles', async t => {
  const d = await workspace(t), custom = await load(v2);
  for (const c of custom.cases) c.rubric.version = '3';
  const bookPath = join(d, 'custom.json'), selectedPath = join(d, 'selection.json');
  await writeFile(bookPath, JSON.stringify(custom));
  const selected = await output('freeze', bookPath, strata, 'custom');
  assert.equal(selected.rubricVersion, '3');
  assert.equal(verifySelection(selected, custom).length, 5);
  await writeFile(selectedPath, selectionJson(selected));
  const matrix = await output('matrix', bookPath, selectedPath, path('../examples/native/agent-model-matrix.json'));
  assert.equal(matrix.rubricVersion, '3');
  assert.equal(matrix.plannedResultSlots, 20);
  await assert.rejects(node(prep, 'prepare-frozen', join(d, 'native'), 'custom', selectedPath),
    e => e.stderr.includes('INVALID_FROZEN_SELECTION'));
  custom.cases[0].rubric.version = '4';
  assert.throws(() => freezeSelection(custom, plan, 'custom'), /MIXED_OR_UNSUPPORTED_RUBRIC/);
  for (const v of ['0', '03', 3]) {
    for (const c of custom.cases) c.rubric.version = v;
    assert.throws(() => freezeSelection(custom, plan, 'custom'), /positive integer string/);
  }
});

test('a missing candidate or underfilled required stratum fails, as do overrides of frozen choices', ()=>{
  const missing=structuredClone(plan);missing.strata[2].candidates=[];
  assert.throws(()=>freezeSelection(book,missing,'seed'),/MISSING_STRATUM_COVERAGE/);
  const incomplete=structuredClone(book);
  incomplete.cases=incomplete.cases.filter(c=>c.id!=='missing-holdings');
  assert.throws(()=>freezeSelection(incomplete,plan,'seed'),/STRATUM_CASE_UNAVAILABLE/);
  const duplicate=structuredClone(plan);duplicate.strata[1].candidates.push(duplicate.strata[0].candidates[0]);
  assert.throws(()=>freezeSelection(book,duplicate,'seed'),/DUPLICATE_STRATUM_CASE/);
  const altered=freezeSelection(book,plan,'seed');altered.strata[0].selected.reverse();
  assert.throws(()=>verifySelection(JSON.parse(selectionJson(altered)),book),/FROZEN_SELECTION_MISMATCH/);
});
test('same frozen manifest pairs scored native reports and similarly rebound v2 regrades; other seeds/rubrics fail', async t=>{
  const d=await workspace(t), selection=await create(d,'preview-1');
  const a=await lane(d,'left',selection,'one'), b=await lane(d,'right',selection,'two');
  assert.deepEqual(a.tasks.map(t=>t.caseId),b.tasks.map(t=>t.caseId));
  assert.notEqual(a.tasks[0].runId,b.tasks[0].runId);
  for (const x of [a,b]) {
    const task=x.tasks[0], c=book.cases.find(c=>c.id===task.caseId);
    await put(x.batch,task,c.rubric.criteria[0].acceptedLines[0]+(x===a?'。':''));
    await node(prep,'seal',x.batch);
  }
  const l=await output('score',a.batch), r=await output('score',b.batch);
  const paired=await output('pair',l.outputDirectory,r.outputDirectory);
  assert.equal(paired.total,5); assert.equal(paired.scoredOnBoth,1);
  assert.deepEqual(paired.outcomeBreakdown,{bothPass:0,leftWins:0,rightWins:1,neitherPass:0,unpaired:4});
  assert.deepEqual([paired.left.pass,paired.right.pass],[0,1]);
  assert.doesNotMatch(JSON.stringify(paired),/reportSha256|answerSha256|published-answer|prompt|runId/i);
  assert.notEqual((await load(join(l.outputDirectory,'provenance.json'))).manifestSha256,
    (await load(join(r.outputDirectory,'provenance.json'))).manifestSha256);
  // A rewritten result digest cannot make internally inconsistent scoring
  // evidence into an independent pass in the installed batch pair consumer.
  const resultPath=join(l.outputDirectory,'result.json'), proofPath=join(l.outputDirectory,'provenance.json');
  const raw=await readFile(resultPath), proof=await readFile(proofPath);
  const altered=JSON.parse(raw), row=altered.results.find(r=>r.verdict==='fail');
  assert.equal(row.criteria[0].status,'not-met');
  row.points=row.passPoints; row.verdict='pass';
  altered.summary.fail--; altered.summary.pass++;
  const mutated=JSON.stringify(altered,null,2)+'\n';
  try {
    await writeFile(resultPath,mutated);
    await writeFile(proofPath,JSON.stringify({...JSON.parse(proof),resultSha256:hash(mutated)}));
    await assert.rejects(node(cli,'pair',l.outputDirectory,r.outputDirectory),e=>
      e.stderr.trim().endsWith('INVALID_OR_UNBOUND_SCORE') && e.stdout==='');
  } finally {
    await writeFile(resultPath,raw); await writeFile(proofPath,proof);
  }
  assert.deepEqual(await output('pair',l.outputDirectory,r.outputDirectory),paired);
  const lr=await output('regrade',a.batch), rr=await output('regrade',b.batch);
  const replay=await output('pair',lr.outputDirectory,rr.outputDirectory);
  assert.deepEqual([replay.left.pass,replay.right.pass],[1,1]);
  assert.deepEqual(replay.outcomeBreakdown,{bothPass:1,leftWins:0,rightWins:0,neitherPass:0,unpaired:4});
  assert.notEqual(replay.appliedRubricSha256,paired.appliedRubricSha256);
  const regradeFile=join(rr.outputDirectory,'provenance.json');
  const regradeOriginal=await readFile(regradeFile);
  const changedRegrade=JSON.parse(regradeOriginal);
  assert.equal(changedRegrade.records[0].rubricVersion,'1');
  changedRegrade.records[0].rubricVersion='2';
  try {
    await writeFile(regradeFile,JSON.stringify(changedRegrade));
    await assert.rejects(node(cli,'pair',lr.outputDirectory,rr.outputDirectory),e=>
      e.stderr.trim().endsWith('PAIR_RUN_BINDING_INVALID') && e.stdout==='');
  } finally {await writeFile(regradeFile,regradeOriginal);}
  assert.deepEqual(await output('pair',lr.outputDirectory,rr.outputDirectory),replay);
  await assert.rejects(node(cli,'pair',l.outputDirectory,rr.outputDirectory),e=>e.stderr.includes('PAIR_RUBRIC_MISMATCH'));
  const c=await lane(d,'other',await create(d,'another-seed'),'three');
  const different=await output('score',c.batch);
  await assert.rejects(node(cli,'pair',l.outputDirectory,different.outputDirectory),
    e=>e.stderr.includes('PAIR_SELECTION_MISMATCH'));
  const provenanceFile=join(r.outputDirectory,'provenance.json');
  const original=await readFile(provenanceFile);
  await writeFile(provenanceFile,JSON.stringify({...JSON.parse(original),sourceType:'synthetic-fixture'}));
  await assert.rejects(node(cli,'pair',l.outputDirectory,r.outputDirectory),
    e=>e.stderr.includes('PAIR_SOURCE_TYPE_MISMATCH'));
  await writeFile(provenanceFile,original);
  await writeFile(join(r.outputDirectory,'result.json'),'{}');
  await assert.rejects(node(cli,'pair',l.outputDirectory,r.outputDirectory),
    e=>e.stderr.includes('INVALID_OR_UNBOUND_SCORE'));
});
test('native pair refuses reused Run slots even when the score directory is copied', async t=>{
  const d=await workspace(t), selection=await create(d,'independence-replay');
  const a=await lane(d,'left',selection,'control'), b=await lane(d,'right',selection,'treatment');
  const first=book.cases.find(c=>c.id===a.tasks[0].caseId);
  const answer=first.rubric.criteria[0].acceptedLines[0];
  for (const input of [a,b]) {
    await put(input.batch,input.tasks[0],answer);
    for (const [index,status,code] of [[1,'failed','TOOL_FAILED'],[2,'active',null],[3,'cancelled','CANCELLED']]) {
      const task=input.tasks[index];
      const file=join(input.batch,task.reportFile);
      await put(input.batch,task,answer);
      const report=await load(file);
      await writeFile(file,JSON.stringify({...report,status,code}));
    }
    await node(prep,'seal',input.batch);
  }
  const l=await output('score',a.batch), r=await output('score',b.batch);
  // Independent Runs can really have identical score bytes (and even identical answer text).
  assert.deepEqual(await readFile(join(l.outputDirectory,'result.json')),await readFile(join(r.outputDirectory,'result.json')));
  assert.equal((await output('pair',l.outputDirectory,r.outputDirectory)).scoredOnBoth,1);
  const copied=join(d,'copied-score');
  await cp(l.outputDirectory,copied,{recursive:true});
  for (const duplicate of [l.outputDirectory,copied]) {
    await assert.rejects(node(cli,'pair',l.outputDirectory,duplicate),e=>
      e.stderr.trim().endsWith('PAIR_RUN_REUSED') && e.stdout==='');
  }
  const filepath=join(r.outputDirectory,'provenance.json');
  const original=await readFile(filepath);
  const right=JSON.parse(original);
  assert.deepEqual(right.records.map(record=>record.state).sort(),
    ['cancelled','failed','no-report','unresolved','verified-original-text']);
  const installed=path('../bin/fundlix-eval.mjs');
  const clean=await node(installed,'batch','pair',l.outputDirectory,r.outputDirectory);
  for (const [mutate,code] of [
    [record=>Object.assign(record,{state:'no-report',reportSha256:null,answerSha256:null}), 'PAIR_RUN_BINDING_INVALID'],
    [record=>{record.answerSha256=null}, 'PAIR_RUN_BINDING_INVALID'],
    [record=>{record.reportSha256=null}, 'PAIR_RUN_BINDING_INVALID'],
    [record=>{record.promptSha256='f'.repeat(64)}, 'PAIR_PROMPT_MISMATCH'],
    [record=>{record.caseVersion='9'}, 'PAIR_RUN_BINDING_INVALID'],
    [record=>{record.rubricVersion='9'}, 'PAIR_RUN_BINDING_INVALID']
  ]) {
    const changed=structuredClone(right);
    mutate(changed.records.find(record=>record.state==='verified-original-text'));
    try {
      await writeFile(filepath,JSON.stringify(changed));
      await assert.rejects(node(installed,'batch','pair',l.outputDirectory,r.outputDirectory), e=>
        e.stderr.trim().endsWith(code) && e.stdout==='');
    } finally { await writeFile(filepath,original); }
  }
  assert.equal((await node(installed,'batch','pair',l.outputDirectory,r.outputDirectory)).stdout,clean.stdout);
  right.records.at(-1).runId=a.tasks[0].runId;
  await writeFile(filepath,JSON.stringify(right));
  // A reused pending slot (even mapped to a different case) isn't an independent planned comparison.
  await assert.rejects(node(cli,'pair',l.outputDirectory,r.outputDirectory),e=>
    e.stderr.trim().endsWith('PAIR_RUN_REUSED') && e.stdout==='');
  right.records.pop();
  await writeFile(filepath,JSON.stringify(right));
  await assert.rejects(node(cli,'pair',l.outputDirectory,r.outputDirectory),e=>
    e.stderr.trim().endsWith('PAIR_RUN_BINDING_INVALID') && e.stdout==='');
});

test('a directly prepared v2 selection uses v2 and a five-case denominator', async t=>{
  const d=await workspace(t), x=await lane(d,'v2',await create(d,'v2-preview',v2),'v2-demo');
  assert.equal(x.tasks.length,5);
  const result=await output('score',x.batch);
  assert.equal(result.rubricVersion,'2');
  assert.equal(result.scoring.unscored,5);
  assert.equal(result.provider.realRequests,null);
  const y=await lane(d,'v2-other',join(d,'v2-preview-selection.json'),'v2-other');
  const second=await output('score',y.batch);
  const pair=await output('pair',result.outputDirectory,second.outputDirectory);
  assert.equal(pair.total,5);
  assert.equal(pair.scoredOnBoth,0);
  assert.equal(pair.outcomeBreakdown.unpaired,5);
  const bad=join(d,'invalid.json'); await writeFile(bad,'null');
  await assert.rejects(node(prep,'prepare-frozen',join(d,'refused'),'v2-demo',bad),
    e=>e.stderr.includes('INVALID_FROZEN_SELECTION'));
});

// Equal arm totals can hide distinct failures; vetoes are scored non-passes, not missing answers.
test('pair breakdown separates all five outcomes without changing archived report shape', ()=>{
  const selected=freezeSelection(book,plan,'same-totals');
  const caseIds=verifySelection(selected,book).map(c=>c.id);
  const score=verdicts=>({resultSha256:'a'.repeat(64),
    result:{schema:'fundlix-eval-result@1',results:caseIds.map((caseId,i)=>({caseId,caseVersion:'1',rubricVersion:'1',verdict:verdicts[i]}))},
    provenance:{resultSha256:'a'.repeat(64),sourceType:'synthetic-fixture',selection:{schema:selected.schema,sha256:'b'.repeat(64),appliedRubricSha256:'c'.repeat(64),caseIds}}});
  const left=score(['pass','pass','fail','blocked','unscored']);
  const right=score(['pass','blocked','pass','fail','fail']);
  const archived=pairFrozen(left,right);
  const result=pairFrozen(left,right,{includeOutcomeBreakdown:true});
  assert.equal(result.left.pass,result.right.pass);
  assert.equal(result.scoredOnBoth,4);
  assert.deepEqual(result.outcomeBreakdown,{bothPass:1,leftWins:1,rightWins:1,neitherPass:1,unpaired:1});
  assert.equal(Object.values(result.outcomeBreakdown).reduce((a,b)=>a+b,0),result.total);
  const {outcomeBreakdown,...existing}=result;
  assert.deepEqual(existing,archived);
});

test('export only bound frozen questions, in comparison order and without scoring material', async t => {
  const d = await workspace(t), bin = path('../bin/fundlix-eval.mjs');
  const selectionPath = await create(d, 'matrix-demo');
  const selected = await load(selectionPath);
  const allFields = c => ({caseId:c.id, caseVersion:c.version, rubricVersion:c.rubric.version, prompt:c.prompt});
  const ask = (...args) => node(bin, 'questions', ...args);
  const before = (await ask(old)).stdout;
  assert.equal(before, JSON.stringify(book.cases.map(allFields), null, 2)+'\n');
  const rows = JSON.parse((await ask(old, selectionPath)).stdout);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows, verifySelection(selected, book).map(allFields));
  assert.equal(new Set(rows.map(q => q.caseId)).size, 5);

  const changedBook = structuredClone(book), other = join(d, 'different.json');
  const omitted = changedBook.cases.find(c => !rows.some(q => q.caseId === c.id));
  omitted.rubric.criteria[0].label += ' revised';
  await writeFile(other, JSON.stringify(changedBook));
  const rejected = e => e.code === 1 && e.stdout === '' && e.stderr.includes('FROZEN_SELECTION_MISMATCH');
  await assert.rejects(ask(other, selectionPath), rejected);
  selected.strata[0].selected[0] = omitted.id;
  await writeFile(selectionPath, JSON.stringify(selected));
  await assert.rejects(ask(old, selectionPath), rejected);
  await assert.rejects(ask(old, selectionPath, 'extra'), e => e.code === 2 && !e.stdout);
});

test('score only the issued frozen questions and retain the full-book denominator in a distinct receipt', async t => {
  const d = await workspace(t), bin = path('../bin/fundlix-eval.mjs'), selectionPath = await create(d, 'matrix-demo');
  const selection = await load(selectionPath), selected = verifySelection(selection, book);
  const input = join(d, 'answers.json'), out = join(d, 'scored');
  const answer = c => ({caseId:c.id, caseVersion:c.version, rubricVersion:c.rubric.version,
    status:'completed', answer:c.rubric.criteria[0].acceptedLines[0]});
  const answers = {schema:'fundlix-eval-answers@1',answers:selected.map(answer)};
  await writeFile(input, JSON.stringify(answers));
  const score = (...args) => node(bin, 'evaluate', old, input, ...args);
  const full = join(d, 'full');
  await score(full);
  assert.deepEqual((await load(join(full, 'result.json'))).summary, {total:10, pass:5, fail:0, blocked:0, unscored:5});
  const {stdout} = await score(out, selectionPath);
  const receipt = await load(join(out, 'result.json'));
  assert.equal(receipt.schema, 'fundlix-eval-frozen-result@1');
  assert.equal(receipt.summary, undefined);
  assert.deepEqual(receipt.scope, {selectionSha256:hash(selectionJson(selection)), casebookSha256:selection.casebookSha256,
    selectedCases:5,totalCases:10,releaseEligible:false});
  assert.deepEqual(receipt.result.summary, {total:5, pass:5, fail:0, blocked:0, unscored:0});
  assert.deepEqual(receipt.result.results.map(r=>r.caseId), selected.map(c=>c.id));
  assert.match(stdout, /5 of 10/);
  const markdown = await readFile(join(out, 'result.md'), 'utf8');
  assert.match(markdown, /5 of 10/);
  assert.ok(markdown.includes(receipt.scope.selectionSha256) && markdown.includes(receipt.scope.casebookSha256));
  for (const format of ['summary','junit']) await assert.rejects(node(bin, 'report-ci', join(out, 'result.json'), format),
    e => e.code === 1 && e.stdout === '' && e.stderr.includes('INVALID_RESULT_OR_INPUT'));
  await assert.rejects(node(path('../examples/contrib/coverage.mjs'), join(out, 'result.json')),
    e => e.code === 1 && e.stdout === '' && e.stderr.includes('expected a fundlix-eval-result@1'));
  // Even if a provenance file is supplied, the native reader rejects the sample schema.
  await writeFile(join(out, 'provenance.json'), '{}');
  await assert.rejects(node(bin, 'batch', 'pair', out, out),
    e => e.code === 1 && e.stdout === '' && e.stderr.includes('INVALID_OR_UNBOUND_SCORE'));
  const { gateExit } = await import('../integrations/candidate.mjs');
  assert.equal(gateExit(receipt, true), 1);
  answers.answers.pop();
  await writeFile(input, JSON.stringify(answers));
  const partial = join(d, 'partial');
  await score(partial, selectionPath);
  const missing = (await load(join(partial, 'result.json'))).result.results.at(-1);
  assert.deepEqual([missing.status,missing.points], ['missing',null]);
  answers.answers.push(answer(book.cases.find(c=>!selected.some(s=>s.id===c.id))));
  await writeFile(input, JSON.stringify(answers));
  const denied = join(d, 'denied');
  await assert.rejects(score(denied, selectionPath), e=>e.code===1 && e.stdout==='' && /unknown case/.test(e.stderr));
  await assert.rejects(readFile(denied), e=>e.code==='ENOENT');
  const stale = {...selection,casebookSha256:'0'.repeat(64)};
  await writeFile(selectionPath, JSON.stringify(stale));
  await assert.rejects(score(denied, selectionPath), e=>e.code===1 && e.stdout==='' && /FROZEN_SELECTION_MISMATCH/.test(e.stderr));
  await assert.rejects(readFile(denied), e=>e.code==='ENOENT');
});

test('freeze rejects duplicate question or stratum keys before producing a portable proof',async t=>{
  const d=await workspace(t),raw=await readFile(old,'utf8'),strataRaw=await readFile(strata,'utf8');
  const a=join(d,'ambiguous-book.json'),s=join(d,'ambiguous-strata.json');
  const valid=await node(cli,'freeze',old,strata,'wire-test');
  for(const duplicate of [
    raw.replace(/"prompt"\s*:/,'"prompt":"alternate fictional prompt","prompt":'),
    raw.replace(/"prompt"\s*:/,'"prompt":"alternate fictional prompt","pr'+String.fromCharCode(92)+'u006fmpt":')
  ]){
    await writeFile(a,duplicate);
    await assert.rejects(node(cli,'freeze',a,strata,'wire-test'),e=>e.stderr.includes('INPUT_DUPLICATE_JSON_KEY')&&e.stdout==='');
  }
  await writeFile(s,strataRaw.replace(/"count"\s*:/,'"count":0,"count":'));
  await assert.rejects(node(cli,'freeze',old,s,'wire-test'),e=>e.stderr.includes('INPUT_DUPLICATE_JSON_KEY')&&e.stdout==='');
  const frozen=join(d,'selection.json'),ambiguous=valid.stdout.replace(/"seed"\s*:/,'"seed":"alternate","seed":');
  await writeFile(frozen,ambiguous);
  await assert.rejects(node(prep,'prepare-frozen',join(d,'incorrect'),'wire',frozen),e=>e.stderr.includes('INPUT_DUPLICATE_JSON_KEY'));
  await writeFile(frozen,valid.stdout);
  await node(prep,'prepare-frozen',join(d,'correct'),'wire',frozen);
  assert.equal((await node(cli,'freeze',old,strata,'wire-test')).stdout,valid.stdout);
});
