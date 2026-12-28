import test from 'node:test';
import assert from 'node:assert/strict';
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
