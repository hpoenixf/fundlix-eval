import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agentHistory } from '../analysis/agents.mjs';

const load = () =>
  JSON.parse(readFileSync(new URL('../pilot/results/opencode.json', import.meta.url)));
test('different agents on Luna have 30 scored pairs and 29 verified response models', () => {
  const doc = load();
  const { matrix, overall, confirmedOnly, byGroup } = agentHistory(doc);
  assert.deepEqual(matrix.comparisons, [{ left: 'fundlix', right: 'opencode', factor: 'agent' }]);
  assert.equal(matrix.plannedResultSlots, 60);
  assert.equal(overall.both, 30);
  assert.deepEqual(
    [overall.leftWins, overall.rightWins, overall.bothPass, overall.bothFail],
    [2, 6, 13, 9]
  );
  assert.deepEqual(
    [confirmedOnly.both, confirmedOnly.left.passed, confirmedOnly.right.passed],
    [29, 15, 18]
  );
  assert.equal(overall.right.latencyMs.observed, 29);
  assert.equal(overall.right.costMicrosUsd.total, null);
  assert.equal(doc.report.summary.passed, overall.right.passed);
  assert.equal(
    doc.report.summary.abstentionRate,
    doc.report.rows.filter((x) => x.abstained).length / 30
  );
  assert.deepEqual(doc.unverified, ['shares']);
  for (const [key, value] of Object.entries(byGroup))
    assert.equal(value.right.passed, doc.report.byGroup[key].passed);
  assert.doesNotMatch(
    JSON.stringify(doc),
    /"(?:answer|sessionID|runId|instructions|prompt|providerId|key)"|\/Users\/|sk-proj-/
  );
});
test('reject changed baseline, route evidence, order and verdict', () => {
  for (const alter of [
    (x) => (x.controls.baseline = '0'.repeat(64)),
    (x) => (x.controls.model = 'other'),
    (x) => x.report.rows.reverse(),
    (x) => (x.report.rows[0].verdict = 'fail'),
    (x) => x.providerConfirmed++,
    (x) => (x.unverified = ['unknown']),
    (x) => (x.report.observed.modelRevisionSha256 = '0'.repeat(64))
  ]) {
    const x = load();
    alter(x);
    assert.throws(() => agentHistory(x));
  }
});

test('cross-agent statistics require actual booleans for completed criterion judgments', () => {
  const x = load();
  const row = x.report.rows.find(r => r.caseId === 'sales');
  assert.deepEqual([row.value, row.basis, row.references, row.verdict], [true, true, true, 'pass']);
  assert.equal(agentHistory(x).overall.right.passed, 19);
  row.value = 'false';
  assert.throws(() => agentHistory(x), /AGENT_VERDICT/);
});

test('the independent archived agent arm must declare its unknown observation controls', () => {
  const data = load();
  assert.equal(data.report.observed.modelRevisionSha256, null);
  data.report.unknownReason = null;
  assert.throws(() => agentHistory(data), /OBSERVATION_INVALID/);
});
