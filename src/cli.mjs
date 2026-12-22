import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { evaluate, questions, toMarkdown } from './evaluate.mjs';

const maxBytes = 2 * 1024 * 1024;
async function readJson(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size > maxBytes) throw Error('expected a regular JSON input of at most 2 MiB');
  const bytes = await readFile(path);
  if (bytes.length > maxBytes) throw Error('JSON input exceeds 2 MiB');
  return JSON.parse(bytes.toString('utf8'));
}

const example = name => readJson(new URL('../examples/' + name + '.json', import.meta.url));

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
  if (args.length === 2 && args[0] === 'questions') {
    console.log(JSON.stringify(questions(await readJson(args[1])), null, 2));
    return;
  }
  const fresh = args.length === 4 && args[0] === 'evaluate';
  if (fresh) args = args.slice(1);
  if (args.length !== 3) throw Error('usage: node src/cli.mjs <cases.json> <answers.json> <output-directory>');
  const [casesPath, answersPath, out] = args;
  const report = evaluate(await readJson(casesPath), await readJson(answersPath));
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
  await writeFile(join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n', options);
  await writeFile(join(out, 'result.md'), toMarkdown(report), options);
  console.log(`Cases: ${report.summary.total}; pass: ${report.summary.pass}; fail: ${report.summary.fail}; blocked: ${report.summary.blocked}; unscored: ${report.summary.unscored}`);
  console.log(`Reports saved in ${out}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`Eval: ${error.message}`);
  process.exitCode = 1;
}
