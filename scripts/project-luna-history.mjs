import { readFileSync } from 'node:fs';
import { agentHistory } from '../analysis/agents.mjs';
import { hash } from '../pilot/freeze.mjs';

const revision = '38844c888fe6137bc05db1657c99638744cb729d';
const read = (name, expected) => {
  const bytes = readFileSync(new URL('../pilot/results/' + name + '.json', import.meta.url));
  if (hash(bytes) !== expected) throw new Error('HISTORICAL_SOURCE_MISMATCH');
  return JSON.parse(bytes);
};
const a = read('models', 'f3e989861fa6644adbd77a8d090e9cdd14d9ac904113f7809a2f576bafe4d6f2');
const b = read('opencode', '941f021a35df643d0614fc8cd1a4a659ae2b7e330a79d9810698888a3540f66d');
const original = agentHistory(b, a);
// Export only public Luna decisions, check flags and the historical timing
// observations needed to reproduce the published latency summary.
const project = rows => rows.map(({ caseId, group, status, verdict, value, basis, references, latencyMs }) =>
  ({ caseId, group, status, verdict, value, basis, references, latencyMs }));
const fixture = {
  schema: 'fundlix-luna-history-snapshot@1', sourceRevision: revision,
  suiteSha256: a.reports.luna.suiteSha256, selectionSha256: a.reports.luna.selectionSha256,
  evalRevision: a.controls.evalSha, fundlixRevision: a.controls.candidateSha,
  openCodeVersion: b.controls.version, requestedModel: a.controls.models.luna,
  openCodeUnverified: b.unverified,
  rows: { fundlix: project(original.rows.fundlix), opencode: project(original.rows.opencode) }
};
process.stdout.write(JSON.stringify(fixture, null, 2) + '\n');
