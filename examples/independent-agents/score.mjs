import { evaluate } from '@fundlix/eval/core';
import { readFileSync } from 'node:fs';

const own = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const core = import.meta.resolve('@fundlix/eval/core');
const installed = JSON.parse(readFileSync(new URL('../package.json', core), 'utf8'));
if (installed.name !== '@fundlix/eval' || installed.version !== own.dependencies['@fundlix/eval'] ||
    typeof evaluate !== 'function') {
  throw new Error('Unexpected installed Eval scoring package');
}
if (process.argv[2] === '--verify-installed') {
  process.stdout.write(JSON.stringify({ version: installed.version }) + '\n');
  process.exit(0);
}

const { prompt, answer } = JSON.parse(readFileSync(0, 'utf8'));
const result = evaluate({
  schema: 'fundlix-eval-cases@1',
  cases: [{
    id: 'corrected-source', version: '1', prompt,
    rubric: {
      version: '1', passPoints: 1,
      criteria: [{ id: 'exact-nav', label: 'Corrected NAV', points: 1, acceptedLines: ['更正后净值：1.18元'] }],
      redLines: [],
    },
  }],
}, {
  schema: 'fundlix-eval-answers@1',
  answers: [{ caseId: 'corrected-source', caseVersion: '1', rubricVersion: '1', status: 'completed', answer }],
});
const { verdict, points, maximum } = result.results[0];
process.stdout.write(JSON.stringify({ verdict, points, maximum, scorerVersion: installed.version }) + '\n');
