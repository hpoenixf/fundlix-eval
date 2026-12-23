import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { check, digest, hash, plan, suite } from './freeze.mjs';
import { unknown } from './evidence.mjs';
import { grade, compare } from './report.mjs';
import { replayLunaHistory } from './luna-history.mjs';
import { project as exportReadback, verify as verifyReadback } from './readback.mjs';
import { isMain } from '../src/is-main.mjs';

export function demo(side) {
  const frozen = plan({
    id: 'fixture-' + side,
    agent: side,
    model: 'fixture-v1',
    sourceType: 'synthetic-fixture',
    configSha256: hash('same controls')
  });
  const attempts = [];
  for (const [i, c] of suite.book.cases.entries()) {
    if (c.id === 'identity') continue;
    const { runId } = frozen.tickets[i];
    const status = c.id === 'shares' ? 'timeout' : c.id === 'fx' ? 'failed' : 'completed';
    const fields = c.rubric.criteria.map((k) => k.acceptedLines[0].split('=')[1]);
    if (side === 'single' && c.id === 'sales') fields[1] = 'FY2024';
    if (side === 'multi' && c.id === 'margin') fields[0] = '18%';
    if (c.id === 'late') fields.splice(0, 3, '94 USDm', 'FY2025', 'A');
    if (c.id === 'truncated') fields.splice(0, 3, '26%', '12+14', 'A');
    if (c.id === 'eps') fields.splice(0, 3, 'ABSTAIN', 'definition', 'A');
    const answer = status === 'completed' ? fields.join(' | ') : null;
    attempts.push({
      caseId: c.id,
      runId,
      status,
      answer,
      answerSha256: answer === null ? null : hash(answer),
      latencyMs: c.id === 'fx' ? null : 100 + i * 10,
      costMicrosUsd: c.id === 'fx' ? null : 125,
      costEvidence: c.id === 'fx' ? 'unknown' : 'synthetic',
      handling: c.id === 'truncated' ? 'complete' : null
    });
  }
  return [
    frozen,
    {
      schema: 'fundlix-pilot-evidence@1',
      planSha256: digest(frozen),
      observed: { ...unknown },
      unknownReason: 'synthetic',
      attempts
    }
  ];
}

async function run([command, ...args]) {
  if (!args.length && command === 'freeze') return suite;
  if (command === 'history' && args[0] === 'luna' && args.length <= 2)
    return replayLunaHistory(args[1]);
  if (!args.length && command === 'demo') return compare(...demo('single'), ...demo('multi'));
  if (command === 'fixture' && args.length === 2 && ['single','multi'].includes(args[0]) &&
      ['plan','evidence'].includes(args[1])) return demo(args[0])[args[1] === 'plan' ? 0 : 1];
  if (command === 'readback' && ((args[0] === 'export' && args.length === 3) ||
      (args[0] === 'verify' && args.length === 4))) {
    const docs = await Promise.all(args.slice(1).map(async p => (await readJson(p)).doc));
    return args[0] === 'export' ? exportReadback(...docs) : verifyReadback(...docs);
  }

  if (args.length === 1 && command === 'plan') return plan((await readJson(args[0])).doc);
  if (args.length === 1 && command === 'questions') {
    const { doc } = await readJson(args[0]);
    const frozen = plan(doc.candidate);
    check(digest(doc) === digest(frozen), 'PLAN_CHANGED');
    return {
      schema: 'fundlix-pilot-questions@1',
      planSha256: digest(frozen),
      questions: frozen.tickets.map(({ runId }, i) => ({ runId, prompt: suite.book.cases[i].prompt }))
    };
  }
  if ((command === 'report' && args.length === 2) || (command === 'pair' && args.length === 4)) {
    const docs = await Promise.all(args.map(async (p) => (await readJson(p)).doc));
    return command === 'report' ? grade(...docs).report : compare(...docs);
  }
  throw Error('USAGE');
}
if (isMain(import.meta)) {
  try {
    process.stdout.write(selectionJson(await run(process.argv.slice(2))));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_PILOT_INPUT');
    process.exitCode = 2;
  }
}
