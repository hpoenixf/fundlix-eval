import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from '../../src/is-main.mjs';
import { readBoundedNativeBytes, readBoundedNativeJson, validCaseId, validRunId } from '../../src/native-report-adapter.mjs';

const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function must(ok, code) {
  if (!ok) throw Error(code);
}

/** Runs one read. Any error of it becomes a fixed code, so that no path or system message gets out. */
function read(action, missing, invalid = 'UNREADABLE_FILE') {
  try {
    return action();
  } catch (error) {
    if (error?.code === 'ENOENT') throw Error(missing);
    throw Error(/^INPUT_(NOT_UTF8_JSON|DUPLICATE_JSON_KEY)$/.test(error?.message) ? invalid : 'UNREADABLE_FILE');
  }
}

/** Rows by Case ID. A second row for a Case ID or a Run ID is refused, also when it is an exact copy. */
function bind(rows, invalid) {
  must(Array.isArray(rows) && rows.length > 0, invalid);
  const byCase = new Map(), runIds = new Set();
  for (const row of rows) {
    must(validCaseId(row?.caseId) && validRunId(row.runId) && isDigest(row.promptSha256), invalid);
    must(!byCase.has(row.caseId) && !runIds.has(row.runId), 'DUPLICATE_BINDING');
    byCase.set(row.caseId, row);
    runIds.add(row.runId);
  }
  return byCase;
}

/**
 * Audits one prepared synthetic batch before it is handed on: the directory that `prepare` wrote,
 * with `tasks.json`, `manifest.json` and `questions/`.
 *
 * Returns `{ status: 'MATCH', cases }` when both files bind the same Case IDs to the same Run IDs,
 * once each, and the exact bytes of every question file have the SHA-256 that both files record.
 *
 * Otherwise it throws one fixed code, without a Run ID, a path or question text:
 * - INVALID_DIRECTORY, MISSING_FILE, UNREADABLE_FILE, INVALID_TASKS, INVALID_MANIFEST
 * - NOT_SYNTHETIC: the manifest is not a `synthetic-fixture`.
 * - DUPLICATE_BINDING: a Case ID or a Run ID is in one file twice.
 * - MISSING_TASK, UNEXPECTED_TASK: a Case ID is only in the manifest, or only in the task list.
 * - RUN_ID_MISMATCH, RECORDED_DIGEST_MISMATCH: the two files disagree about a case.
 * - UNEXPECTED_PATH: a path is not the one that the Case ID implies. Such a path is never opened.
 * - MISSING_QUESTION, QUESTION_BYTES_CHANGED
 *
 * MATCH is only local consistency: someone who changes the question and both files also gets it.
 * It reads these files only. It does not compare with the casebook, call Fundlix or write.
 */
export async function auditTaskHandoff(directory) {
  must(typeof directory === 'string' && directory, 'INVALID_DIRECTORY');
  // The bounded reader refuses a path with a symlink in it, so resolve the given directory once.
  const root = read(() => realpathSync(directory), 'MISSING_FILE');
  const json = (name, invalid) => read(() => readBoundedNativeJson(join(root, name)).doc, 'MISSING_FILE', invalid);
  const taskList = json('tasks.json', 'INVALID_TASKS');
  const manifest = json('manifest.json', 'INVALID_MANIFEST');
  must(manifest?.schema === 'fundlix-cli-report-manifest@1', 'INVALID_MANIFEST');
  must(manifest.sourceType === 'synthetic-fixture', 'NOT_SYNTHETIC');
  const tasks = bind(taskList?.tasks, 'INVALID_TASKS');
  const cases = bind(manifest.cases, 'INVALID_MANIFEST');

  for (const caseId of cases.keys()) must(tasks.has(caseId), 'MISSING_TASK');
  for (const [caseId, task] of tasks) {
    const row = cases.get(caseId);
    must(row, 'UNEXPECTED_TASK');
    must(task.runId === row.runId, 'RUN_ID_MISMATCH');
    must(task.promptSha256 === row.promptSha256, 'RECORDED_DIGEST_MISMATCH');
    must(task.questionFile === `questions/${caseId}.txt` && task.reportFile === `reports/${caseId}.report.json`, 'UNEXPECTED_PATH');
  }

  for (const [caseId, { promptSha256 }] of cases) {
    const bytes = read(() => readBoundedNativeBytes(join(root, 'questions', `${caseId}.txt`)), 'MISSING_QUESTION');
    must(createHash('sha256').update(bytes).digest('hex') === promptSha256, 'QUESTION_BYTES_CHANGED');
  }
  return { status: 'MATCH', cases: cases.size };
}

if (isMain(import.meta)) {
  const args = process.argv.slice(2);
  try {
    must(args.length === 1, 'USAGE: node examples/contrib/audit-task-handoff.mjs <prepared directory>');
    console.log(JSON.stringify(await auditTaskHandoff(args[0])));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
