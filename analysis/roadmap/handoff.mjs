import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fingerprint, candidateRule } from '../../integrations/candidate.mjs';
import { project, readJson } from '../../src/native-report-adapter.mjs';
import { evaluate } from '../../src/evaluate.mjs';
import { isMain } from '../../src/is-main.mjs';
import { check, hash, hex } from '../../pilot/freeze.mjs';

export async function handoff(directory, records = []) {
  const dir = realpathSync(directory);
  const read = (name) => JSON.parse(readFileSync(join(dir, name)));
  const { candidateSha, frozen } = read('freeze.json');
  const plan = read('plan.json');
  const { tasks, casebookSha256 } = read('batch/tasks.json');
  const manifest = read('batch/manifest.json');
  const book = await readJson(join(dir, 'batch/release-casebook.json'));
  check(
    /^[a-f0-9]{40}$/.test(candidateSha) &&
      candidateSha === plan.candidateSha &&
      fingerprint(dir) === frozen &&
      book.sha256 === casebookSha256,
    'FROZEN_INPUT_CHANGED'
  );
  // Historical local handoff directories predate a versioned plan schema.
  // A modern plan must use the same frozen rule as candidate execution.
  const legacy = !Object.hasOwn(plan, 'schema');
  if (legacy) check(!['questionCount', 'minQualified', 'minPassRateBps', 'caseGroups']
    .some(k => Object.hasOwn(plan, k)), 'INVALID_BATCH_POLICY');
  const planned = legacy ? 10 : candidateRule(plan).planned;
  check(
    manifest.sourceType === 'operator-capture' &&
      [tasks, plan.cases, manifest.cases, book.doc.cases].every(x => Array.isArray(x) && x.length === planned) &&
      ['caseId', 'runId'].every((k) => new Set(tasks.map((t) => t[k])).size === planned),
    'INVALID_BATCH'
  );
  const bills = new Map(),
    unsent = new Set();
  for (const r of records) {
    check(
      r.candidateSha === candidateSha &&
        r.frozen === frozen &&
        tasks.some((t) => t.runId === r.runId && t.caseId === r.caseId),
      'INVALID_RECEIPT'
    );
    if (r.kind === 'unsubmitted') {
      unsent.add(r.runId);
      continue;
    }
    check(r.kind === 'bill' && Number.isSafeInteger(r.fen) && r.fen >= 0, 'INVALID_BILL');
    check(!bills.has(r.runId) || bills.get(r.runId) === r.fen, 'CONFLICTING_BILL');
    bills.set(r.runId, r.fen);
  }
  const rows = [];
  for (const [i, { caseId, runId, promptSha256 }] of tasks.entries()) {
    const item = manifest.cases[i],
      c = book.doc.cases[i],
      p = plan.cases[i];
    check(
      item.runId === runId &&
        item.caseId === caseId &&
        p.caseId === caseId &&
        c.id === caseId &&
        item.caseVersion === c.version &&
        item.rubricVersion === c.rubric.version &&
        p.caseVersion === c.version &&
        p.rubricVersion === c.rubric.version &&
        item.promptSha256 === promptSha256 &&
        hash(c.prompt) === promptSha256 &&
        p.promptSha256 === promptSha256,
      'WRONG_TICKET'
    );
    function marker(s) {
      try {
        return read(caseId + '.' + s);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    const signs = ['reserved', 'submitted', 'attempt', 'sent'].filter((k) => {
      const value = marker(k);
      check(value === undefined || value === runId, 'WRONG_RUN');
      return value !== undefined;
    });
    const readback = marker('readback'),
      score = marker('score.json');
    const absent = unsent.has(runId);
    check(
      !absent ||
        (!signs.length && !bills.has(runId) && readback === undefined && score === undefined),
      'CONFLICTING_DISPATCH'
    );
    let verdict = null;
    const reportPath = join(dir, 'batch/reports', caseId + '.report.json');
    let report;
    try {
      report = await readJson(reportPath);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    check(!report || !absent, 'CONFLICTING_DISPATCH');
    if (report) check(report.doc.runId === runId, 'WRONG_RUN');
    if (readback !== undefined) {
      check(hex(readback) && report?.sha256 === readback, 'READBACK_CHANGED');
      const { row, source } = project(item, report.doc, readback);
      if (source.answerSha256) {
        const [result] = evaluate(
          { schema: book.doc.schema, cases: [c] },
          { schema: 'fundlix-eval-answers@1', answers: [row] }
        ).results;
        verdict = result.verdict;
        if (score !== undefined)
          check(
            isDeepStrictEqual(score, {
              frozen,
              source,
              verdict,
              points: result.points,
              maximum: result.maximum
            }),
            'SCORE_CHANGED'
          );
      }
    }
    check(score === undefined || verdict, 'UNBOUND_SCORE');
    rows.push({
      caseId,
      dispatch: absent
        ? 'unsubmitted'
        : verdict || signs.includes('sent')
          ? 'confirmed'
          : signs.length || report || bills.has(runId)
            ? 'pending'
            : 'unknown',
      verdict,
      fen: absent ? null : (bills.get(runId) ?? null)
    });
  }
  check(fingerprint(dir) === frozen, 'FROZEN_INPUT_CHANGED');
  const knownFen = rows.reduce((n, r) => n + (r.fen ?? 0), 0);
  check(Number.isSafeInteger(knownFen), 'BILL_OVERFLOW');
  const missing = rows.filter((r) => r.dispatch !== 'unsubmitted' && r.fen === null).length;
  const count = (fn) => rows.filter(fn).length;
  return {
    planned,
    passed: count((r) => r.verdict === 'pass'),
    failed: count((r) => r.verdict && r.verdict !== 'pass'),
    unscored: count((r) => !r.verdict),
    pending: count((r) => r.dispatch === 'pending'),
    unsubmitted: count((r) => r.dispatch === 'unsubmitted'),
    unknown: count((r) => r.dispatch === 'unknown'),
    cost: { knownFen, missing, totalFen: missing ? null : knownFen },
    rows
  };
}
if (isMain(import.meta))
  console.log(
    JSON.stringify(
      await handoff(
        process.argv[2],
        process.argv[3] ? JSON.parse(readFileSync(process.argv[3])) : []
      ),
      null,
      2
    )
  );
