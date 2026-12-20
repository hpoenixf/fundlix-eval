import { readFileSync } from 'node:fs';
import { evaluate } from '../src/evaluate.mjs';
import { assess, catalog, example } from '../pilot/citations.mjs';
import { inspectNative, fixture } from '../rules/native-data.mjs';
import { digest } from '../pilot/freeze.mjs';
import { isMain } from '../src/is-main.mjs';

const read = name => JSON.parse(readFileSync(new URL('./' + name + '.json', import.meta.url)));
const binding = key => catalog().sources.find(source => source.binding.key === key).binding;
function veto(negative) {
  const cases = read('cases'), answers = read('answers');
  const answer = answers.answers.find(row => row.caseId === 'rainy-exhibit');
  if (!negative) answer.answer = answer.answer.replace('\nThe grant is guaranteed.', '');
  const row = evaluate(cases, answers).results.find(result => result.caseId === answer.caseId);
  return { points: row.points, maximum: row.maximum, verdict: row.verdict,
    rules: row.redLines.map(({ id, status }) => ({ id, status })) };
}

function cited(negative, id, claimId, key, replace) {
  const input = example(), item = input.cases.find(row => row.id === id);
  const reference = binding(key);
  item.retrieved.push(reference); // Identical retrieval in both variants.
  const claim = item.claims.find(row => row.id === claimId);
  if (negative) claim.citations = replace ? [reference] : [...claim.citations, reference];
  const out = assess(input);
  const row = out.cases.find(result => result.id === id).claims.find(result => result.id === claimId);
  return { asOf: out.asOf,
    citations: claim.citations.map(({ key, published, available }) => ({ key, published, available })),
    state: row.state, viaRetrieval: row.viaRetrieval, label: row.label ?? null,
    unavailable: row.unavailable };
}

function unit(negative) {
  const input = fixture(), attempt = input.attempts.find(row => row.id === 'lookup');
  const call = attempt.trace.calls[0];
  if (negative) {
    call.unit = 'bps';
    // Update the derivative digest so only the business meaning is different.
    attempt.trace.citations[0].sourceSha256 = digest(call);
  }
  const row = inspectNative(input).cases.find(result => result.id === 'lookup');
  return { unit: call.unit, value: call.value, original: row.original, qualified: row.qualified,
    result: row.result };
}

const scenarios = new Map([
  ['full-score-veto', veto],
  ['wrong-citation-revision', bad => cited(bad, 'growth', 'annual', 'quarter@1', true)],
  ['future-data', bad => cited(bad, 'conflict', 'abstain', 'late@1', false)],
  ['percent-vs-bps', unit]
]);
export function teachingRiskCases(id = 'all') {
  if (id !== 'all' && !scenarios.has(id)) throw new Error('UNKNOWN_CASE');
  return { sourceType: 'synthetic-fixture', releaseEvidence: false,
    cases: [...scenarios].filter(([key]) => id === 'all' || key === id)
      .map(([key, run]) => ({ id: key, positive: run(false), negative: run(true) })) };
}
if (isMain(import.meta)) {
  try {
    const [id, extra] = process.argv.slice(2);
    if (extra !== undefined) throw new Error('UNKNOWN_CASE');
    process.stdout.write(JSON.stringify(teachingRiskCases(id), null, 2) + '\n');
  } catch (error) {
    if (error.message !== 'UNKNOWN_CASE') throw error;
    process.stderr.write('Usage: node examples/teaching-risk-cases.mjs [all|full-score-veto|wrong-citation-revision|future-data|percent-vs-bps]\n');
    process.exitCode = 2;
  }
}
