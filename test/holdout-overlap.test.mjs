import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { auditHoldoutOverlap } from '../calibration/overlap.mjs';
import { example } from '../calibration/example.mjs';
import { calibrate } from '../calibration/report.mjs';
import { digest } from '../pilot/freeze.mjs';

function fixture() {
  const { plan, votes } = example();
  plan.items = plan.items.slice(0, 4);
  votes.items = votes.items.slice(0, 4);
  plan.items[2].sourcesSha256 = plan.items[0].sourcesSha256;
  plan.items[3].sourcesSha256 = plan.items[0].sourcesSha256;
  votes.planSha256 = digest(plan);
  const book = [
    {id:'dev-a',prompt:'Calculate the remaining household cash after the scheduled school fee in March.',checks:['PRIVATE FIXTURE ANSWER']},
    {id:'dev-b',prompt:'Calculate the remaining household cash after the scheduled school fee in March.'},
    {id:'test-a',prompt:'Calculate the remaining household cash after the scheduled school fee this March.'},
    {id:'test-b',prompt:'What currency was used for reporting overseas dividend income?'}
  ];
  return {plan,votes,book};
}

test('old calibration is valid yet renamed cross-split wording is surfaced, without leaking content', () => {
  const {plan,votes,book} = fixture();
  assert.equal(calibrate(plan,votes).splits.holdout.planned,2);
  const before = JSON.stringify({plan,book});
  const result = auditHoldoutOverlap(plan,book,digest(book));
  assert.equal(result.status,'review-suggested');
  assert.equal(result.advisory,true);
  assert.deepEqual(result.findings,[
    {developmentId:'dev-a',holdoutId:'test-a',reason:'near-question-wording'},
    {developmentId:'dev-b',holdoutId:'test-a',reason:'near-question-wording'}
  ]);
  assert.deepEqual(result.coverage,{plannedPairs:4,comparedPairs:4,missingIds:[]});
  assert.equal(JSON.stringify({plan,book}),before);
  assert.doesNotMatch(JSON.stringify(result),/household|PRIVATE FIXTURE ANSWER|school fee/);
  const reversed = [...book].reverse();
  assert.deepEqual(auditHoldoutOverlap(plan,reversed,digest(reversed)).findings,result.findings);
});

test('normalization catches surface changes; independent same-source questions are not flagged', () => {
  const {plan,book} = fixture();
  book[2].prompt = 'ＣＡＬＣＵＬＡＴＥ the remaining household cash after the scheduled school fee in March!';
  const result = auditHoldoutOverlap(plan,book,digest(book));
  assert.ok(result.findings.every((f) => f.reason === 'normalized-question-match'));
  book[2].prompt = 'What is the duration of a five year mortgage refinancing contract?';
  assert.equal(auditHoldoutOverlap(plan,book,digest(book)).status,'no-lexical-signal');
});

test('missing or unusable material is not treated as clean, and positives retain incomplete coverage', () => {
  const {plan,book} = fixture();
  book.pop();
  let result = auditHoldoutOverlap(plan,book,digest(book));
  assert.equal(result.status,'review-suggested');
  assert.deepEqual(result.coverage,{plannedPairs:4,comparedPairs:2,missingIds:['test-b']});
  book[2].prompt = 'short';
  result = auditHoldoutOverlap(plan,book,digest(book));
  assert.equal(result.status,'coverage-incomplete');
  assert.equal(result.coverage.comparedPairs,0);
  assert.deepEqual(result.coverage.missingIds,['test-a','test-b']);
});

test('binding, duplicate IDs, non-synthetic population and existing overlap rules fail closed', () => {
  const {plan,book} = fixture();
  assert.throws(() => auditHoldoutOverlap(plan,book,'0'.repeat(64)),/OVERLAP_BOOK_BINDING/);
  const dup = [...book,book[0]];
  assert.throws(() => auditHoldoutOverlap(plan,dup,digest(dup)),/OVERLAP_BOOK_ROW/);
  assert.throws(() => auditHoldoutOverlap({...plan,population:'operator-capture'},book,digest(book)),/PUBLIC_SYNTHETIC_ONLY/);
  plan.items[2].family=plan.items[0].family;
  assert.throws(() => auditHoldoutOverlap(plan,book,digest(book)),/SAMPLE_OVERLAP/);
});

test('shared source strengthens a lexical clue, but neither alone nor a complete paraphrase proves leakage', () => {
  const {plan,book} = fixture();
  book[2].prompt = 'Estimate the remaining household cash after paying the school fee in March.';
  const result = auditHoldoutOverlap(plan,book,digest(book));
  assert.deepEqual(result.findings,[
    {developmentId:'dev-a',holdoutId:'test-a',reason:'shared-source-near-question-wording'}
  ]);
  plan.items[2].sourcesSha256 = plan.items[1].sourcesSha256;
  assert.deepEqual(auditHoldoutOverlap(plan,book,digest(book)).findings,[
    {developmentId:'dev-b',holdoutId:'test-a',reason:'shared-source-near-question-wording'}
  ]);
});

test('Chinese prompt light edits share character evidence and no raw text is returned', () => {
  const {plan,book} = fixture();
  book[0].prompt = '请根据家庭现有现金和三月份必须支付的学费，计算三月底剩余可用现金金额。';
  book[1].prompt = '说明这只基金所披露的历史年化管理费用口径及其来源。';
  book[2].prompt = '请根据家庭现有现金和三月份要支付的学费，计算三月底剩余可用现金金额。';
  const result = auditHoldoutOverlap(plan,book,digest(book));
  assert.deepEqual(result.findings,[
    {developmentId:'dev-a',holdoutId:'test-a',reason:'near-question-wording'}
  ]);
  assert.doesNotMatch(JSON.stringify(result),/家庭|学费|可用现金/);
});

test('native published casebook is compared without extracting or repinning only its cases', () => {
  const {plan} = fixture();
  const book = JSON.parse(readFileSync(new URL('../examples/cases.json', import.meta.url), 'utf8'));
  plan.items.forEach((item, i) => { item.id = item.family = book.cases[i].id; });
  const flat = auditHoldoutOverlap(plan,book.cases,digest(book.cases));
  const before = JSON.stringify(book);
  const result = auditHoldoutOverlap(plan,book,digest(book));
  assert.deepEqual(result.coverage,{plannedPairs:4,comparedPairs:4,missingIds:[]});
  assert.deepEqual(result.findings,flat.findings);
  assert.equal(result.status,flat.status);
  assert.equal(result.casebookSha256,digest(book));
  assert.notEqual(result.casebookSha256,flat.casebookSha256);
  assert.equal(JSON.stringify(book),before);
  assert.throws(() => auditHoldoutOverlap(plan,book,digest(book.cases)),/OVERLAP_BOOK_BINDING/);
  assert.throws(() => auditHoldoutOverlap(plan,book.cases,digest(book)),/OVERLAP_BOOK_BINDING/);

  // The exact same prompt pair yields the same advisory signal, but a rubric
  // revision changes the complete native identity even if the prompts agree.
  book.cases[2].prompt=book.cases[0].prompt;
  const pin=digest(book);
  const repeated=auditHoldoutOverlap(plan,book,pin);
  assert.ok(repeated.findings.some(x=>x.developmentId===book.cases[0].id &&
    x.holdoutId===book.cases[2].id && x.reason==='normalized-question-match'));
  book.cases[0].rubric.criteria[0].acceptedLines[0]='fictional revised rubric line';
  assert.throws(() => auditHoldoutOverlap(plan,book,pin),/OVERLAP_BOOK_BINDING/);
  const revised=auditHoldoutOverlap(plan,book,digest(book));
  assert.deepEqual(revised.findings,repeated.findings);
  assert.doesNotMatch(JSON.stringify(revised),/fictional revised rubric line|fictional workshop/);
});

test('native envelope uses the existing strict case validator; flat inputs retain coverage semantics', () => {
  const {plan} = fixture();
  const book = JSON.parse(readFileSync(new URL('../examples/cases.json', import.meta.url), 'utf8'));
  plan.items.forEach((item, i) => { item.id = item.family = book.cases[i].id; });
  for (const edit of [
    x=>{x.schema='fundlix-eval-cases@2';},
    x=>{x.extra='unexpected';},
    x=>{x.cases=[];},
    x=>{x.cases[1].id=x.cases[0].id;},
    x=>{x.cases[0].id='';},
    x=>{delete x.cases[0].prompt;},
    x=>{x.cases[0].extra='unexpected';},
    x=>{x.cases[0].rubric.passPoints=999;},
  ]) {
    const invalid=structuredClone(book);edit(invalid);
    assert.throws(() => auditHoldoutOverlap(plan,invalid,digest(invalid)),/OVERLAP_BOOK_ROW/);
  }
  const oversized={...book,cases:Array(201).fill(book.cases[0])};
  assert.throws(() => auditHoldoutOverlap(plan,oversized,digest(oversized)),/OVERLAP_BOOK_LIMIT/);
  assert.equal(auditHoldoutOverlap(plan,[],digest([])).status,'coverage-incomplete');
  const long=structuredClone(book);
  long.cases[0].prompt='x'.repeat(4001);
  const partial=auditHoldoutOverlap(plan,long,digest(long));
  assert.equal(partial.coverage.comparedPairs,2);
  assert.deepEqual(partial.coverage.missingIds,[long.cases[0].id]);
});

test('CLI compares the original casebook file and rejects an extracted-array digest', t => {
  const {plan}=fixture();
  const caseFile=fileURLToPath(new URL('../examples/cases.json',import.meta.url));
  const book=JSON.parse(readFileSync(caseFile,'utf8'));
  plan.items.forEach((item,i)=>{item.id=item.family=book.cases[i].id;});
  const dir=mkdtempSync(join(tmpdir(),'fundlix-casebook-overlap-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const planFile=join(dir,'plan.json');writeFileSync(planFile,JSON.stringify(plan));
  const cli=fileURLToPath(new URL('../calibration/overlap.mjs',import.meta.url));
  const run=pin=>spawnSync(process.execPath,[cli,planFile,caseFile,pin],{encoding:'utf8',timeout:10000});
  const good=run(digest(book));
  assert.equal(good.status,0,good.stderr);
  assert.deepEqual(JSON.parse(good.stdout),auditHoldoutOverlap(plan,book,digest(book)));
  const bad=run(digest(book.cases));
  assert.equal(bad.status,1);
  assert.equal(bad.stdout,'');
});
