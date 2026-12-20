import { evaluate } from '@fundlix/eval/core';
import { readFileSync } from 'node:fs';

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
process.stdout.write(JSON.stringify({ verdict, points, maximum }) + '\n');
