import { createHash } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { evaluate, questions, toMarkdown } from './evaluate.mjs';
import { readLocalJson } from './read-local-json.mjs';

const maxBytes = 2 * 1024 * 1024;
const readJson = path => readLocalJson(path, maxBytes);

const example = name => readJson(new URL('../examples/' + name + '.json', import.meta.url));

async function readPlan(bookPath, selectionPath) {
  const book = await readJson(bookPath);
  if (selectionPath === undefined) return { book };
  const { verifySelection, selectionJson } = await import('./frozen-selection.mjs');
  const selection = await readJson(selectionPath);
  const cases = verifySelection(selection, book);
  return { book: { schema: book.schema, cases }, scope: {
    selectionSha256: createHash('sha256').update(selectionJson(selection)).digest('hex'),
    casebookSha256: selection.casebookSha256, selectedCases: cases.length, totalCases: book.cases.length,
    releaseEligible: false
  } };
}

async function main(args) {
  if (args.length === 1 && args[0] === 'offline') {
    console.log('Synthetic offline example. No model was called.');
    console.log(toMarkdown(evaluate(await example('cases'), await example('answers'))));
    return;
  }
  if (args.length === 2 && args[0] === '--example' && ['cases', 'answers'].includes(args[1])) {
    console.log(JSON.stringify(await example(args[1]), null, 2));
    return;
  }
  if (args[0] === 'questions' && (args.length === 2 || args.length === 3)) {
    const { book } = await readPlan(args[1], args[2]);
    console.log(JSON.stringify(questions(book), null, 2));
    return;
  }
  const fresh = args[0] === 'evaluate' && (args.length === 4 || args.length === 5);
  if (fresh) args = args.slice(1);
  else if (args.length !== 3) throw Error('usage: node src/cli.mjs <cases.json> <answers.json> <output-directory>');
  const [casesPath, answersPath, out, selectionPath] = args;
  const { book, scope } = await readPlan(casesPath, selectionPath);
  const report = evaluate(book, await readJson(answersPath));
  const receipt = scope ? { schema: 'fundlix-eval-frozen-result@1', scope, result: report } : report;
  const notice = scope ? `Frozen selection: ${scope.selectedCases} of ${scope.totalCases} casebook cases. Not a release qualification.` : '';
  const markdown = scope
    ? `# Frozen sample score\n\n${notice}\n\nSelection SHA-256: ${scope.selectionSha256}\n\nFull casebook SHA-256: ${scope.casebookSha256}\n\n${toMarkdown(report)}`
    : toMarkdown(report);
  // Reserve an entire report, not two independently writable files. No check-then-write race.
  if (fresh) {
    await mkdir(dirname(out), { recursive: true, mode: 0o700 });
    try {
      await mkdir(out, { mode: 0o700 });
    } catch (error) {
      if (error.code === 'EEXIST') throw Error('output already exists; choose a new output directory');
      throw error;
    }
  } else {
    // Legacy three-positional source/demo command intentionally refreshes its scratch reports.
    await mkdir(out, { recursive: true });
  }
  const options = { flag: fresh ? 'wx' : 'w', mode: 0o600 };
  await writeFile(join(out, 'result.json'), JSON.stringify(receipt, null, 2) + '\n', options);
  await writeFile(join(out, 'result.md'), markdown, options);
  if (notice) console.log(notice);
  console.log(`Cases: ${report.summary.total}; pass: ${report.summary.pass}; fail: ${report.summary.fail}; blocked: ${report.summary.blocked}; unscored: ${report.summary.unscored}`);
  console.log(`Reports saved in ${out}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`Eval: ${error.message}`);
  process.exitCode = 1;
}
