// Offline comparison of standalone answer sets. Only collectCandidate invokes a caller-supplied agent.
import { createHash } from 'node:crypto';
import { isMain } from '../src/is-main.mjs';
import { runEvaluation } from '../index.mjs';
import { planMatrix } from '../src/comparison-matrix.mjs';
import { captureRecord, prepareMatrixScore } from '../src/scored-plan.mjs';
import { selectionJson, verifySelection } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

function check(value, code) {
  if (!value) throw Error(code);
}
const hash = (value) => createHash('sha256').update(selectionJson(value)).digest('hex');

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
  const record = captureRecord(planSha256,id,sourceType,answers);
  return { ...record, captureSha256: hash(record) };
}

export function compareCandidates(book,selection,config,captures) {
  const {inputs,finish}=prepareMatrixScore(prepare(book,selection,config),captures);
  return finish(inputs.map(input=>createHash('sha256').update(input).digest('hex')));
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
