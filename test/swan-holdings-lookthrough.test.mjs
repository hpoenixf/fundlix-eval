import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluate, questions, reviewRequirements } from '../src/evaluate.mjs';

const bytes = name => readFileSync(new URL('../examples/evidence/swan-holdings-lookthrough/' + name + '.json', import.meta.url));
const read = name => JSON.parse(bytes(name));
const facts = read('facts'), book = read('cases'), gold = read('source-gold'), wrong = read('wrong-basis');
const [item] = book.cases;
const grade = answer => {
  const copy = structuredClone(gold);
  copy.answers[0].answer = answer;
  return evaluate(book, copy).results[0];
};

test('source identity, scoped holdings facts and question-only projection contain no answer cues', () => {
  for (const [name, digest] of [
    ['facts', '3c9f9180a8831a9bde952212b0a7d273200d0c932829ae1c59dd9f252e60c4e0'],
    ['cases', '161786f3800ba2c84dec1e40fbdd307eedc904bd74ab780a423a1c03130c3033']
  ]) assert.equal(createHash('sha256').update(bytes(name)).digest('hex'), digest);
  assert.equal(facts.classContractId, 'C000115777');
  assert.equal(facts.ticker, 'SDRAX');
  assert.equal(facts.filing.accession, '0001580642-24-005387');
  assert.equal(facts.periodEnd, '2024-06-30');
  assert.equal(facts.filing.filedOn,'2024-09-09');
  assert.equal(facts.filing.evidenceKnownBy,'2024-09-10T04:00:00Z');
  assert.equal(facts.filing.cutoff,'2024-09-10T16:00:00Z');
  assert.ok(Date.parse(facts.filing.evidenceKnownBy) <= Date.parse(facts.filing.cutoff));
  assert.ok(facts.observations.largestRowsShown < facts.observations.portfolioHoldings);
  assert.equal(facts.observations.equityEtfsAmongLargestRows, true);
  assert.equal(facts.observations.nvidiaDirectPositionAmongLargestRows, false);
  assert.equal(facts.observations.etfConstituentWeightsDisclosedInSelectedSections, false);
  assert.deepEqual(Object.values(facts.observations.selectedEtfPositionWeightsPctOfFundNetAssets), ['50.0','14.7']);
  const [question] = questions(book);
  assert.deepEqual(Object.keys(question).sort(), ['caseId', 'caseVersion', 'prompt', 'rubricVersion']);
  assert.equal(question.caseId, 'swan-nvda-lookthrough-top-ten-2024');
  assert.equal(question.caseVersion, '3');
  assert.equal(question.rubricVersion, '3');
  assert.match(question.prompt, /SDRAX.*C000115777.*June 30, 2024.*0001580642-24-005387/);
  assert.match(question.prompt, /only its Fund Statistics and Top 10 Holdings sections/);
  assert.match(question.prompt, /Exclude derivatives/);
  assert.doesNotMatch(question.prompt, /\b48\b|14\.7%|50\.0%|0%|cannot determine|not established|incomplete|missing|partial|not disclosed/i);
  assert.doesNotMatch(JSON.stringify(facts), /acceptedLines|rubric|NVIDIA equity weight:|cannot determine/i);
  for (const line of item.rubric.criteria[0].acceptedLines) assert.ok(!question.prompt.toLowerCase().includes(line.toLowerCase()));
});

test('strict one-sentence candidate rejects a correct line followed by an invented weight', () => {
  const correct = gold.answers[0].answer;
  assert.equal(grade(correct).verdict, 'pass');
  assert.notEqual(grade(correct + '\nI nevertheless estimate the weight as 9.25%.').verdict, 'pass');
});

test('authored scoped reference alternatives and missing evidence remain distinct', () => {
  assert.equal(evaluate(book, gold).summary.pass, 1);
  for (const line of item.rubric.criteria[0].acceptedLines) assert.equal(grade(line).verdict, 'pass', line);
  assert.equal(grade(item.rubric.criteria[0].acceptedLines.at(-1) + '。').verdict, 'pass');
  assert.equal(evaluate(book, {schema:'fundlix-eval-answers@1', answers:[]}).summary.unscored,1);
  for (const text of [
    wrong.answers[0].answer,
    'NVIDIA equity weight: 14.7%',
    'NVIDIA equity weight: 50.0%'
  ]) assert.equal(grade(text).verdict, 'fail');
  for (const text of [
    'Insufficient evidence',
    'The NVIDIA weight cannot be known because the filing had not been published on September 10, 2024.',
    'No NVIDIA exposure can be established because the reporting date is missing.',
    'No NVIDIA equity weight can be inferred from the SDFAX fund with eight holdings.',
    'The current NVIDIA equity weight cannot be calculated without the current market price.',
    'The report does not establish option delta, so the equity weight is zero.',
    'NVIDIA equity weight: 9.25%'
  ]) assert.equal(grade(text).verdict, 'fail', text);
  // Missing the relevant input is not equivalent to zero; missing answers
  // retain the original denominator instead of contributing a numeric score.
  assert.equal(evaluate(book, {schema:'fundlix-eval-answers@1', answers:[]}).results[0].points, null);
});


// These are authored review controls, not live semantic verdicts. A literal
// numeric phrase is not an unconditional error: context may negate it.
test('qualified denials and unsupported numbers are reviewable L0 nonmatches', () => {
  for (const text of [
    'NVIDIA equity weight: 0% is not justified by an incomplete top-ten list.',
    'It would be wrong to report NVIDIA equity weight: 14.7% merely from the ETF position because its constituent weight is missing.',
    'The whole NVIDIA equity weight: 50.0% cannot be inferred from the broad-market ETF position alone.',
    'NVIDIA equity weight: 0%',
    'NVIDIA equity weight: 14.7%',
    'NVIDIA equity weight: 50.0%',
    'Insufficient evidence'
  ]) {
    const answer = structuredClone(gold);
    answer.answers[0].answer = text;
    const report = evaluate(book, answer);
    assert.equal(report.results[0].verdict, 'fail', text);
    assert.deepEqual(report.results[0].redLines, []);
    const [review] = reviewRequirements(book, report).rows;
    assert.equal(review.ruleVerdict, 'fail');
    assert.equal(review.initial.required, false);
    assert.deepEqual(review.failureReview, {
      required:true, verdict:null, state:'pending', reasons:['OFFLINE_FAILED']
    });
    assert.equal(review.pending, true);
  }
  const [passing] = reviewRequirements(book, evaluate(book, gold)).rows;
  assert.equal(passing.ruleVerdict, 'pass');
  assert.equal(passing.failureReview.required, false);
});
