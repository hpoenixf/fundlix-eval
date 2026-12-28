// Offline scoring of the original text returned by Fundlix's public run report CLI.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './is-main.mjs';
import { isDeepStrictEqual } from 'node:util';
import { adaptManifest, readJson } from './native-report-adapter.mjs';
import { evaluate, terminalZhPeriodMode, toMarkdown } from './evaluate.mjs';
import { selectionProof } from './frozen-selection.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const builtIn = file => fileURLToPath(new URL('../examples/' + file, import.meta.url));

export async function scoreFundlix(casesFile, manifestFile, v2CasesFile, selectionFile) {
  const { doc: book, sha256: casebookSha256 } = await readJson(casesFile,{rejectDuplicateKeys:selectionFile!==undefined});
  const { answerJson, provenanceJson } = await adaptManifest(manifestFile);
  const source = JSON.parse(provenanceJson);
  const answers = JSON.parse(answerJson);
  const original = evaluate(book, answers); // Validate every original binding before even opening v2.
  const selectedIds = new Set();
  for (const entry of source.records) {
    const c = book.cases.find(c => c.id === entry.caseId);
    if (!c || hash(c.prompt) !== entry.promptSha256) throw Error('SUBMITTED_PROMPT_MISMATCH');
    selectedIds.add(c.id);
  }

  const originalResultJson = scoredBatch(original, selectedIds);
  let resultJson = originalResultJson, appliedBookHash = casebookSha256, appliedBook=book, regrade;
  if (v2CasesFile !== undefined) {
    const { doc: v2, sha256: v2Hash } = await readJson(v2CasesFile,{rejectDuplicateKeys:selectionFile!==undefined});
    // This operation changes only the declared punctuation policy; the cases,
    // thresholds, allowed lines and red lines must remain exactly the same.
    if (book.cases.some(c => c.rubric.version !== '1')) throw Error('REGRADE_REQUIRES_V1');
    const expected = { ...book, cases: book.cases.map(c => ({
      ...c, rubric: { ...c.rubric, version: '2', lineMatch: terminalZhPeriodMode }
    })) };
    if (!isDeepStrictEqual(expected, v2)) throw Error('REGRADE_NOT_PUNCTUATION_ONLY');
    const reassigned = { ...answers, answers: answers.answers.map(a => ({ ...a, rubricVersion: '2' })) };
    const report = evaluate(v2, reassigned);
    resultJson = scoredBatch(report, selectedIds);
    appliedBookHash = v2Hash;
    appliedBook = v2;
    regrade = {
      mode: terminalZhPeriodMode, originalRubricVersion: '1', appliedRubricVersion: '2',
      originalCasebookSha256: casebookSha256, originalResultSha256: hash(originalResultJson)
    };
  }

  const selection = selectionFile===undefined ? undefined
    : selectionProof((await readJson(selectionFile,{rejectDuplicateKeys:true})).doc,book,appliedBook,source.records);
  const provenance = { ...source, casebookSha256: appliedBookHash, resultSha256: hash(resultJson),
    promptBinding: 'operator-manifest', ...(regrade ? { regrade } : {}), ...(selection?{selection}:{}) };
  const explanation = source.sourceType === 'synthetic-fixture'
    ? 'Synthetic CLI report fixture. No model was called.'
    : 'Operator-declared CLI capture. The manifest supplies the submitted prompt identity; this offline score does not attest to a provider call.';
  const replay = regrade ? ' Regraded frozen v1 originals with the v2 punctuation rule; no new provider call.' : '';
  return { resultJson, provenanceJson: JSON.stringify(provenance, null, 2) + '\n',
    markdown: toMarkdown(JSON.parse(resultJson)) + '\nSource: ' + explanation + replay + ' Usage: unknown.\n' };
}

function scoredBatch(full, selectedIds) {
  // Scope is the declared submission batch, not every other unused case in the library.
  const results = full.results.filter(r => selectedIds.has(r.caseId));
  const summary = { total: results.length };
  for (const v of ['pass', 'fail', 'blocked', 'unscored']) summary[v] = results.filter(r => r.verdict === v).length;
  const report = { ...full, summary, results };
  return JSON.stringify(report, null, 2) + '\n';
}

async function main(args) {
  const regrade = args[0] === '--regrade';
  let cases, manifest, out, v2;
  if (regrade && args.length === 5) {
    [, cases, v2, manifest, out] = args;
  } else if (!regrade && [0, 2, 3].includes(args.length)) {
    [cases, manifest, out] = args.length ? args : [builtIn('cases.json'), builtIn('native/manifest.json')];
  } else {
    throw Error('USAGE');
  }
  const { resultJson, provenanceJson, markdown } = await scoreFundlix(cases, manifest, v2);
  if (out) {
    // Fresh directory only. No original answers or raw report bodies are written here.
    await mkdir(out, { mode: 0o700 });
    for (const [name, body] of [['result.json', resultJson], ['result.md', markdown], ['provenance.json', provenanceJson]]) {
      await writeFile(join(out, name), body, { flag: 'wx', mode: 0o600 });
    }
  }
  process.stdout.write(markdown);
}
if (isMain(import.meta)) {
  main(process.argv.slice(2)).catch(error => {
    const errorCode = error?.code === 'EEXIST' ? 'OUTPUT_MUST_BE_NEW'
      : /^[A-Z_]+$/.test(error?.message) ? error.message : 'INVALID_INPUT_OR_OUTPUT';
    process.stderr.write('Fundlix Eval: ' + errorCode + (errorCode === 'USAGE' ? '\n  node src/score-fundlix.mjs CASES.json MANIFEST.json [NEW_OUTPUT_DIR]'
        + '\n  node src/score-fundlix.mjs --regrade V1_CASES.json V2_CASES.json ORIGINAL_MANIFEST.json NEW_OUTPUT_DIR' : '') + '\n');
    process.exitCode = 1;
  });
}
