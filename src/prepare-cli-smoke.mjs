// Offline handoff for the frozen v1.4 CLI release smoke. This does not run Fundlix.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMain } from './is-main.mjs';
import { readJson } from './native-report-adapter.mjs';
import { selectionJson, verifySelection } from './frozen-selection.mjs';

const bookFiles = {
  '1': new URL('../examples/native/v1.4-cli-cases.json', import.meta.url),
  '2': new URL('../examples/native/v1.4-cli-cases-v2.json', import.meta.url)
};
const schema = 'fundlix-cli-report-manifest@1';
const validRunId = x => typeof x === 'string' && /^[a-z0-9][a-z0-9._:-]{0,127}$/.test(x);
const validPrefix = x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(x);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = x => JSON.stringify(x, null, 2) + '\n';
const writeNew = (path, data) => writeFile(path, data, { flag: 'wx', mode: 0o600 });

function require(ok, why) {
  if (!ok) throw new Error(why);
}

function paths(id) {
  return { questionFile: 'questions/' + id + '.txt', reportFile: 'reports/' + id + '.report.json' };
}

async function loadBook(rubricVersion) {
  require(typeof rubricVersion === 'string' && Object.hasOwn(bookFiles, rubricVersion), 'INVALID_SUBMISSION_MANIFEST');
  const { doc, sha256 } = await readJson(bookFiles[rubricVersion]);
  return { doc, sha256 };
}

export async function prepare(directory, prefix, originalRunId, rubricVersion = originalRunId === undefined ? '2' : '1', sourceType = 'operator-capture', selection) {
  require(['operator-capture', 'synthetic-fixture'].includes(sourceType), 'INVALID_SOURCE_TYPE');
  require(validPrefix(prefix) && (originalRunId === undefined || validRunId(originalRunId)), 'INVALID_RUN_ID');
  require(rubricVersion === '1' || originalRunId === undefined, 'V2_REQUIRES_NEW_RUNS');
  const book = await loadBook(rubricVersion);
  require(!selection || originalRunId===undefined, 'FROZEN_SELECTION_REQUIRES_NEW_RUNS');
  const cases=selection?verifySelection(selection,book.doc):book.doc.cases;
  const rows = cases.map((c, i) => ({
    caseId: c.id, caseVersion: c.version, rubricVersion: c.rubric.version, promptSha256: hash(c.prompt),
    runId: i === 0 && originalRunId ? originalRunId : prefix + '-' + c.id, report: null
  }));
  require(rows.every(row => validRunId(row.runId)) && new Set(rows.map(r => r.runId)).size === rows.length,
    'INVALID_OR_DUPLICATE_RUN_ID');
  const tasks = rows.map((row, i) => ({ caseId: row.caseId, runId: row.runId, promptSha256: row.promptSha256,
    ...paths(row.caseId), action: i === 0 && originalRunId ? 'read-existing' : 'submit' }));
  await mkdir(directory, { mode: 0o700 });
  await mkdir(join(directory, 'questions'), { mode: 0o700 });
  await mkdir(join(directory, 'reports'), { mode: 0o700 });
  for (const [i, task] of tasks.entries()) await writeNew(join(directory, task.questionFile), cases[i].prompt);
  if (selection) await writeNew(join(directory,'selection.json'),selectionJson(selection));
  await writeNew(join(directory, 'tasks.json'), json({ casebookSha256: book.sha256, tasks }));
  await writeNew(join(directory, 'manifest.json'), json({ schema, sourceType, cases: rows }));
  return { tasks, casebookSha256: book.sha256 };
}

export async function collect(directory) {
  const { doc } = await readJson(join(directory, 'manifest.json'));
  require(doc?.schema === schema && ['operator-capture', 'synthetic-fixture'].includes(doc.sourceType) && Array.isArray(doc.cases),
    'INVALID_SUBMISSION_MANIFEST');
  const version = doc.cases[0]?.rubricVersion;
  const { doc:book, sha256: casebookSha256 } = await loadBook(version);
  const selectionFile=join(directory,'selection.json');
  let selection;
  try { selection=(await readJson(selectionFile,{rejectDuplicateKeys:true})).doc; }
  catch(e) { if (e?.code!=='ENOENT') throw e; }
  const cases=selection===undefined?book.cases:verifySelection(selection,book);
  require(doc.cases.length === cases.length, 'INVALID_SUBMISSION_MANIFEST');
  const unique = new Set();
  let captures = 0;
  const rows = [], reportHashes = [];
  for (const [i, row] of doc.cases.entries()) {
    const c = cases[i];
    require(row && Object.keys(row).length === 6 && row.caseId === c.id && row.caseVersion === c.version &&
      row.rubricVersion === c.rubric.version && row.report === null && row.promptSha256 === hash(c.prompt) &&
      validRunId(row.runId) && !unique.has(row.runId), 'INVALID_SUBMISSION_MANIFEST');
    unique.add(row.runId);
    const {questionFile, reportFile} = paths(c.id);
    require(hash(await readFile(join(directory, questionFile))) === row.promptSha256, 'SUBMISSION_QUESTION_BYTES_CHANGED');
    try {
      const { doc: report, sha256 } = await readJson(join(directory, reportFile));
      require(report?.runId === row.runId, 'REPORT_RUN_ID_MISMATCH');
      rows.push({ ...row, report: reportFile });
      reportHashes.push(sha256);
      captures++;
    } catch (e) {
      if (e?.code !== 'ENOENT') throw e;
      rows.push(row);
      reportHashes.push(null);
    }
  }
  return { manifest: { schema, sourceType: doc.sourceType, cases: rows }, captures, reportHashes,
    casebookSha256, version, total: rows.length, selectionFile:selection===undefined?undefined:selectionFile };
}

export async function seal(directory, outputName = 'manifest.ready.json') {
  require(typeof outputName === 'string' && /^manifest\.[a-z0-9][a-z0-9-]{0,59}\.json$/.test(outputName),
    'INVALID_OUTPUT_NAME');
  const { manifest, captures, total } = await collect(directory);
  await writeNew(join(directory, outputName), json(manifest));
  return { captures, total, outputName };
}

async function main([command, directory, ...rest]) {
  require(directory, 'USAGE');
  if (command==='prepare-frozen' && rest.length===2) {
    const selection=(await readJson(rest[1],{rejectDuplicateKeys:true})).doc;
    require(['1','2'].includes(selection?.rubricVersion),'INVALID_FROZEN_SELECTION');
    const {tasks,casebookSha256}=await prepare(directory,rest[0],undefined,selection.rubricVersion,'operator-capture',selection);
    console.log('Prepared '+tasks.length+' frozen selections. casebook SHA-256: '+casebookSha256+'. No model was called.');
  } else if ((command === 'prepare' && [1, 2].includes(rest.length)) || (command === 'prepare-v2' && rest.length === 1)) {
    // A supplied original run identifies the legacy bridge; fresh submissions use v2.
    const version = rest.length === 2 ? '1' : '2';
    const { tasks, casebookSha256 } = await prepare(directory, rest[0], rest[1], version);
    console.log('Prepared ' + tasks.length + ' frozen questions. casebook SHA-256: ' + casebookSha256);
    console.log('Use tasks.json for question paths and Run IDs. No model was called.');
  } else if (command === 'seal' && rest.length <= 1) {
    const { captures, total, outputName } = await seal(directory, ...rest);
    console.log('Attached ' + captures + '/' + total + ' captures to ' + outputName + '. Missing reports remain unscored.');
  } else {
    throw Error('USAGE');
  }
}
if (isMain(import.meta)) {
  main(process.argv.slice(2)).catch(error => {
    const code = error?.code === 'EEXIST' ? 'OUTPUT_MUST_BE_NEW'
      : /^[A-Z_]+$/.test(error?.message) ? error.message : 'INVALID_INPUT_OR_OUTPUT';
    console.error('CLI smoke: ' + code + (code === 'USAGE'
      ? '\n  node src/prepare-cli-smoke.mjs prepare NEW_PRIVATE_DIR RUN_PREFIX [EXISTING_LANTERN_RUN_ID]\n'
        + '  node src/prepare-cli-smoke.mjs prepare-v2 NEW_PRIVATE_DIR RUN_PREFIX\n'
        + '  node src/prepare-cli-smoke.mjs prepare-frozen NEW_PRIVATE_DIR RUN_PREFIX SELECTION.json\n'
        + '  node src/prepare-cli-smoke.mjs seal PRIVATE_DIR [manifest.NAME.json]' : ''));
    process.exitCode = 1;
  });
}
