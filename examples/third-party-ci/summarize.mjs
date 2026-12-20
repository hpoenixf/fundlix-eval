import { readFileSync } from 'node:fs';

const result = JSON.parse(readFileSync(process.argv[2]));
const token = text => typeof text === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/u.test(text) ? text : 'invalid';
const tokens = values => values.map(token).join(', ') || 'none';
const candidate = result.candidate;
console.log('## Offline Eval: ' + token(result.outcome));
if (!candidate) {
  console.log('Reason: ' + token(result.reason));
} else {
  console.log('Cases: ' + Number(candidate.summary.total) + '; unscored: ' + Number(candidate.summary.unscored));
  console.log('| Case | Rule version | Before | After | Points | Veto IDs | Reasons |');
  console.log('| --- | --- | --- | --- | --- | --- | --- |');
  for (const row of candidate.rows) {
    console.log('| ' + [token(row.id), token(row.rubricVersion), token(row.before),
      token(row.verdict), row.points === null ? 'null' : Number(row.points), tokens(row.rules), tokens(row.reasons)].join(' | ') + ' |');
  }
}
console.log('\nLocal replay: run `npm ci --ignore-scripts` and use the gate command from the example README.');
