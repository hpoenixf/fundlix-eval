// Offline comparison of standalone answer sets. Only collectCandidate invokes a caller-supplied agent.
import { createHash } from 'node:crypto';
import { isMain } from '../src/is-main.mjs';
import { evaluate, runEvaluation } from '../index.mjs';
import { planMatrix } from '../src/comparison-matrix.mjs';
import { selectionJson, verifySelection } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

function check(value, code) {
  if (!value) throw Error(code);
}
const hash = (value) => createHash('sha256').update(selectionJson(value)).digest('hex');
const empty = { schema: 'fundlix-eval-answers@1', answers: [] };
const captureSchema = 'fundlix-agent-answers@1';

function prepare(book, selection, config) {
  const plan = planMatrix(book, selection, config);
  return {
    plan,
    planSha256: hash(plan),
    selected: { schema: book.schema, cases: verifySelection(selection, book) }
  };
}

export async function collectCandidate(book, selection, config, id, sourceType, answer) {
  const { plan, planSha256, selected } = prepare(book, selection, config);
  check(
    plan.candidates.some((c) => c.id === id),
    'UNKNOWN_CANDIDATE'
  );
  check(['synthetic-fixture', 'operator-capture'].includes(sourceType), 'INVALID_SOURCE');
  const { answers } = await runEvaluation(selected, answer);
  const record = { schema: captureSchema, planSha256, id, sourceType, answers };
  return { ...record, captureSha256: hash(record) };
}

export function compareCandidates(book, selection, config, captures) {
  const { plan, planSha256, selected } = prepare(book, selection, config);
  const byId = new Map();
  let sourceType = null;
  for (const c of captures) {
    check(
      c?.schema === captureSchema &&
        c.planSha256 === planSha256 &&
        plan.candidates.some((x) => x.id === c.id),
      'INVALID_CAPTURE_BINDING'
    );
    check(!byId.has(c.id), 'DUPLICATE_CAPTURE');
    check(
      ['synthetic-fixture', 'operator-capture'].includes(c.sourceType) &&
        (sourceType === null || c.sourceType === sourceType),
      'INVALID_SOURCE'
    );
    const { captureSha256, ...record } = c;
    check(hash(record) === captureSha256, 'CAPTURE_CHANGED');
    sourceType = c.sourceType;
    check(c.answers?.schema === empty.schema, 'INVALID_ANSWERS');
    byId.set(c.id, c.answers);
  }
  const candidates = plan.candidates.map(({ id, agent, model }) => {
    const { summary, results } = evaluate(selected, byId.get(id) ?? empty);
    const rows = results.map(({ caseId, status, verdict }) => ({ caseId, status, verdict }));
    const execution = { completed: 0, failed: 0, pending: 0, missing: 0 };
    for (const { status } of rows) execution[status]++;
    return {
      id,
      agent,
      model,
      summary,
      rows,
      strictRate: summary.pass / summary.total,
      observedPassRate: execution.completed ? summary.pass / execution.completed : null,
      execution,
      retrieved: execution.completed
    };
  });
  const scores = new Map(candidates.map((c) => [c.id, c.rows]));
  const pairs = plan.comparisons.map(({ left, right, factor }) => {
    const totals = { leftWins: 0, rightWins: 0, bothPass: 0, neitherPass: 0, unpaired: 0 };
    for (const [i, a] of scores.get(left).entries()) {
      const b = scores.get(right)[i];
      check(a.caseId === b.caseId, 'CASE_MISMATCH');
      if (a.verdict === 'unscored' || b.verdict === 'unscored') totals.unpaired++;
      else if (a.verdict === 'pass') totals[b.verdict === 'pass' ? 'bothPass' : 'leftWins']++;
      else totals[b.verdict === 'pass' ? 'rightWins' : 'neitherPass']++;
    }
    return { left, right, factor, ...totals };
  });
  return {
    schema: 'fundlix-agent-comparison@1',
    planSha256,
    sourceType,
    candidateIdentity: 'declared',
    plannedResultSlots: plan.plannedResultSlots,
    candidates,
    pairs,
    excluded: plan.excluded,
    unpaired: plan.unpaired
  };
}

if (isMain(import.meta)) {
  try {
    const paths = process.argv.slice(2);
    check(paths.length >= 3, 'USAGE');
    const [book, selection, config, ...captures] = await Promise.all(
      paths.map(async (f) => (await readJson(f)).doc)
    );
    process.stdout.write(selectionJson(compareCandidates(book, selection, config, captures)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error?.message) ? error.message : 'INVALID_MATRIX_INPUT');
    process.exitCode = 2;
  }
}
