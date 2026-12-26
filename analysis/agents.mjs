// Descriptive cross-harness comparison. Unlike a controlled pilot pair,
// the system prompts, collection dates and default settings may differ.
import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { check, digest, groups, hash, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { validateObserved } from '../pilot/evidence.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { planMatrix } from '../src/comparison-matrix.mjs';
import { describe, study, validPilotJudgment } from './paired.mjs';

const load = (name) =>
  JSON.parse(readFileSync(new URL('../pilot/results/' + name + '.json', import.meta.url)));

export function agentHistory(data = load('opencode'), baseline = load('models')) {
  study(baseline);
  const a = baseline.reports.luna,
    b = data.report;
  const { controls } = data;
  const candidate = {
    id: 'oc-luna',
    agent: 'opencode',
    model: 'openai/gpt-6-luna',
    sourceType: 'operator-capture',
    configSha256: digest(controls)
  };
  validateObserved(b.observed, b.unknownReason, candidate.sourceType);
  const matrix = planMatrix(suite.book, suite.selection, {
    schema: 'fundlix-eval-matrix-config@1',
    candidates: ['fundlix', 'opencode'].map((agent) => ({
      id: agent,
      agent,
      model: candidate.model
    }))
  });
  check(
    data.schema === 'fundlix-agent-history@1' &&
      data.suiteSha256 === suiteSha256 &&
      controls.suiteSha256 === suiteSha256 &&
      controls.baseline === a.evidenceSha256 &&
      controls.model === baseline.controls.models.luna &&
      controls.model === 'gpt-6-luna' &&
      b.schema === a.schema &&
      b.suiteSha256 === suiteSha256 &&
      b.sourceType === a.sourceType &&
      b.candidateSha256 === digest(candidate) &&
      b.planSha256 === digest(plan(candidate)) &&
      b.controlsSha256 === candidate.configSha256 &&
      b.selectionSha256 === matrix.selectionSha256 &&
      b.observed.providerSha256 === a.observed.providerSha256 &&
      b.observed.toolsSha256 === a.observed.toolsSha256,
    'AGENT_BINDING'
  );
  check(
    new Set(data.unverified).size === data.unverified.length &&
      data.unverified.every((id) => matrix.caseIds.includes(id)) &&
      b.observed.modelRevisionSha256 === (data.unverified.length ? null : hash(controls.model)) &&
      data.providerConfirmed + data.unverified.length === data.submitted &&
      data.submitted === b.rows.length &&
      // This archive declares all planned slots submitted. A missing slot is
      // not an attempt and therefore cannot establish route coverage.
      b.rows.every((row) => row.status !== 'missing'),
    'ROUTE_COVERAGE'
  );
  for (const [i, row] of b.rows.entries()) {
    check(row.group === suite.evidence[i].group && validPilotJudgment(row), 'AGENT_VERDICT');
  }
  const subset = (keep) => describe(a.rows.filter(keep), b.rows.filter(keep));
  return {
    schema: 'fundlix-agent-description@1',
    design: 'historical',
    studySha256: digest([a, data]),
    matrix,
    overall: describe(a.rows, b.rows),
    // No verified route means no subgroup estimate, not a failed overall analysis.
    confirmedOnly: data.providerConfirmed === 0
      ? null
      : subset((r) => !data.unverified.includes(r.caseId)),
    byGroup: Object.fromEntries(groups.map((g) => [g, subset((r) => r.group === g)])),
    rows: { fundlix: a.rows, opencode: b.rows }
  };
}
if (isMain(import.meta))
  process.stdout.write(selectionJson(agentHistory()));
