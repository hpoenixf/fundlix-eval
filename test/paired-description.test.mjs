import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, study } from '../analysis/paired.mjs';
const load = (key) =>
  JSON.parse(readFileSync(new URL('../pilot/results/' + key + '.json', import.meta.url)));
const rows = (values) =>
  values.map((x, i) => ({
    caseId: String(i),
    group: 'test',
    status: x === null ? 'missing' : 'completed',
    verdict: x === null ? 'unscored' : x ? 'pass' : 'fail',
    latencyMs: x === null ? null : 10,
    costMicrosUsd: null
  }));
test('all missingness bounds for three cases equal the extremes over every possible completion', () => {
  const choices = [0, 1, null];
  const expand = (a) => a.flatMap((x) => choices.map((y) => [...x, y]));
  const triples = expand(expand(expand([[]])));
  const sums = (v) =>
    v.reduce((a, x) => (x === null ? [...a, ...a.map((y) => y + 1)] : a.map((y) => y + x)), [0]);
  for (const a of triples)
    for (const b of triples) {
      const result = describe(rows(a), rows(b));
      const diffs = sums(a).flatMap((x) => sums(b).map((y) => (y - x) / 3));
      assert.deepEqual(result.rightMinusLeft.bounds, [Math.min(...diffs), Math.max(...diffs)]);
      assert.equal(result.unpaired + result.both, 3);
      assert.equal(
        result.leftWins + result.rightWins + result.bothPass + result.bothFail,
        result.both
      );
      assert.equal(result.left.plannedRate, a.filter(Boolean).length / 3);
    }
});
test('small exact paired test, reversal symmetry and no discordance', () => {
  const a = rows([1, 1, 1, 1, 1, 1]);
  const b = rows([0, 0, 0, 0, 0, 0]);
  const x = describe(a, b),
    y = describe(b, a);
  assert.equal(x.mcnemarExactTwoSided, 2 / 64);
  assert.equal(x.mcnemarExactTwoSided, y.mcnemarExactTwoSided);
  assert.equal(y.rightShareExact95[1], 1);
  assert.equal(x.rightShareExact95[0], 0);
  assert.ok(Math.abs(y.rightShareExact95[0] - Math.pow(0.025, 1 / 6)) < 1e-12);
  assert.equal(describe(a, a).mcnemarExactTwoSided, null);
  const none = describe(rows([null]), rows([null]));
  assert.equal(none.left.observedRate, null);
  assert.equal(none.rightMinusLeft.paired, null);
  assert.equal(none.rightShareExact95, null);
  assert.equal(none.left.costMicrosUsd.total, null);
  assert.equal(none.right.latencyMs.p50, null);
});
test('same-task latency preserves the denominator and never imputes timeouts or absent times', () => {
  const a = rows([1, 0, 1, 0, 0, 1, null]), b = rows([0, 1, 1, 1, 1, null, 0]);
  [0, 7, 30, 500, 0, 20, null].forEach((v, i) => { a[i].latencyMs = v; });
  [10, 7, 20, null, 5000, null, 70].forEach((v, i) => { b[i].latencyMs = v; });
  Object.assign(b[4], { status: 'timeout', verdict: 'unscored' });
  assert.deepEqual(describe(a, b).pairedLatencyMs, {
    planned: 7, incomplete: 3, missingLatency: 1, observed: 3,
    rightFaster: 1, tied: 1, rightSlower: 1, rightMinusLeftMs: { p50: 0, p95: 10 }
  });
  assert.deepEqual(describe(rows([1]), [{ ...rows([1])[0], latencyMs: null }]).pairedLatencyMs,
    { planned: 1, incomplete: 0, missingLatency: 1, observed: 0,
      rightFaster: 0, tied: 0, rightSlower: 0, rightMinusLeftMs: { p50: null, p95: null } });
});

test('bind each published cohort, including incomplete experiments', () => {
  const [lt, la, ta] = study(load('models')).pairs;
  assert.equal(lt.holmOverall, 2 * lt.overall.mcnemarExactTwoSided);
  assert.equal(la.holmOverall, 3 * la.overall.mcnemarExactTwoSided);
  assert.equal(ta.holmOverall, 1);
  assert.equal(ta.overall.discordant, 1);
  assert.equal(ta.overall.right.latencyMs.p50 - ta.overall.left.latencyMs.p50, -38);
  assert.deepEqual(ta.overall.pairedLatencyMs, { planned: 30, incomplete: 0,
    missingLatency: 0, observed: 30, rightFaster: 12, tied: 0, rightSlower: 18,
    rightMinusLeftMs: { p50: 106, p95: 919 } });
  const terra = study(load('terra')).pairs[0];
  assert.deepEqual(terra.overall.rightMinusLeft.bounds, [-1 / 30, 3 / 30]);
  assert.equal(terra.overall.rightMinusLeft.paired, 1 / 28);
  assert.equal(terra.overall.right.latencyMs.p50, 8646);
  assert.equal(terra.byGroup.gap.leftWins, 1);
  assert.equal(terra.overall.mcnemarExactTwoSided, 1);
  const early = study(load('phase1')).pairs[0];
  assert.equal(early.overall.mcnemarExactTwoSided, 0.6875);
  assert.equal(early.overall.right.observedRate, 10 / 25);
  const stopped = study(load('astra-stopped'));
  assert.equal(stopped.stopped, 'operator-cost');
  assert.equal(stopped.pairs[0].overall.unpaired, 22);
  assert.equal(stopped.pairs[0].holmOverall, null);
});
test('reject changed controls, stale bindings, mixed populations and contradictory rows', () => {
  for (const mutate of [
    (x) => (x.controls.model = 'another'),
    (x) => (x.report.right.planSha256 = x.report.left.planSha256),
    (x) => (x.report.right.selectionSha256 = 'bad'),
    (x) => (x.report.left.sourceType = 'synthetic-fixture'),
    (x) => (x.report.right.observed.toolsSha256 = 'other'),
    (x) => x.report.right.rows.reverse(),
    (x) => (x.report.left.rows[0].value = false),
    (x) => (x.report.left.rows[0].costMicrosUsd = -1)
  ]) {
    const data = load('terra');
    mutate(data);
    assert.throws(() => study(data));
  }
});

test('historical statistics reject invalid criterion types rather than treating text as a pass', () => {
  const data = load('models'), row = data.reports.luna.rows.find(r => r.caseId === 'eps');
  assert.deepEqual([row.value, row.basis, row.references, row.verdict], [false, true, true, 'fail']);
  assert.equal(study(data).pairs[0].overall.left.passed, 15);
  for (const value of ['false', 0, null, undefined]) {
    row.value = value;
    // Even a downstream verdict calculated with JavaScript truthiness must not validate itself.
    row.verdict = value ? 'pass' : 'fail';
    assert.throws(() => study(data), /VERDICT/);
  }
  const stopped = load('astra-stopped');
  const missing = stopped.report.left.rows.find(r => r.status === 'missing');
  assert.equal(missing.value, null);
  missing.value = false;
  assert.throws(() => study(stopped), /VERDICT/);
});

test('an archived pair cannot promote absent controls to verified by dropping the reason', () => {
  const archived = load('models');
  assert.ok(study(archived).pairs.every(p => p.unverifiedControls));
  for (const reason of [undefined, null, 'synthetic']) {
    const doc = structuredClone(archived);
    for (const report of Object.values(doc.reports)) {
      assert.equal(report.observed.decodingSha256, null);
      if (reason === undefined) delete report.unknownReason;
      else report.unknownReason = reason;
    }
    assert.throws(() => study(doc), reason === 'synthetic' ? /POPULATION_MISMATCH/ : /OBSERVATION_INVALID/);
  }
  // A complete declared comparison is still representable; this is a constructed control, not a live result.
  const complete = structuredClone(archived);
  for (const report of Object.values(complete.reports)) {
    report.observed.decodingSha256 = '1'.repeat(64);
    report.unknownReason = null;
  }
  assert.ok(study(complete).pairs.every(p => !p.unverifiedControls));
});
