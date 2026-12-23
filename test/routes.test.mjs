import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditOrder } from '../analysis/order.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { digest, hash } from '../pilot/freeze.mjs';
import { freezeRoutes, compareRoutes, diagnoseRoutes } from '../analysis/routes.mjs';

function setup(three = false) {
  const controls = {
    harnessSha256: hash('fixture'), systemPromptSha256: hash('same prompt'),
    toolsSha256: hash('none'), decodingSha256: hash('same'), limitsSha256: hash('same caps')
  };
  const config = {
    schema: 'fundlix-route-config@1', population: 'synthetic-fixture', studyId: 'test',
    controls, routes: { claude: three ? { provider: 'third', revision: 'claude-test' } : null, gpt: { provider: 'fake', revision: 'gpt-test' },
      deepseek: { provider: 'mock', revision: 'deepseek-test' } }
  };
  const frozen = freezeRoutes(config);
  const capture = role => {
    const p = frozen.plans[role], { provider, revision } = config.routes[role];
    const { systemPromptSha256, toolsSha256, decodingSha256 } = controls;
    const { caseId, runId } = p.tickets[0];
    const answer = '107 USDm | FY2025 | A';
    return {
      schema: 'fundlix-pilot-evidence@1', planSha256: digest(p),
      observed: { systemPromptSha256, toolsSha256, decodingSha256, providerSha256: hash(provider),
        modelRevisionSha256: hash(revision) }, unknownReason: null,
      attempts: [{ caseId, runId, status: 'completed', answer, answerSha256: hash(answer),
        latencyMs: 12, costMicrosUsd: null, costEvidence: 'unknown', handling: null }]
    };
  };
  return [frozen, { schema: 'fundlix-route-evidence@1', planSha256: digest(frozen),
    evidence: { claude: three ? capture('claude') : null, gpt: capture('gpt'), deepseek: capture('deepseek') } }];
}

test('counterbalance each order five times and retain all missing slots without substitution', () => {
  const [p, e] = setup();
  const counts = Object.groupBy(p.order, r => r.roles.join('/'));
  assert.deepEqual(Object.values(counts).map(a => a.length), [5, 5, 5, 5, 5, 5]);
  const result = compareRoutes(p, e);
  assert.equal(result.planned, 90);
  assert.equal(result.reports.claude.status, 'NO_ROUTE');
  assert.equal(result.reports.claude.accuracy, null);
  assert.equal(result.reports.gpt.report.summary.passed, 1);
  assert.equal(result.reports.gpt.report.summary.costMicrosUsd.total, null);
  assert.equal(result.reports.gpt.report.summary.latencyMs.p95, 12);
  assert.deepEqual(result.pairs.map(x => x.unpaired), [30, 30, 29]);
  assert.equal(result.pairs[2].stats.bothPass, 1);
  assert.doesNotMatch(JSON.stringify(result), /107 USDm/);
  e.evidence.gpt = null;
  assert.equal(compareRoutes(p, e).reports.gpt.status, 'NO_CAPTURE');
});

test('reject changed controls, population, route aliases, stale runs and reused cohorts', () => {
  for (const mutate of [
    (p, e) => e.evidence.claude = e.evidence.gpt,
    (p, e) => e.evidence.gpt.attempts[0].runId = 'other',
    (p, e) => e.evidence.gpt.observed.decodingSha256 = hash('different'),
    (p, e) => e.evidence.gpt.observed.modelRevisionSha256 = hash('different'),
    (p, e) => e.evidence.gpt.observed.providerSha256 = hash('different'),
    p => p.config.population = 'operator-capture',
    p => p.config.studyId = 'revised',
    p => p.order.reverse(),
    p => p.config.routes.gpt.revision = 'gpt-latest'
  ]) {
    const [p, e] = setup();
    mutate(p, e);
    assert.throws(() => compareRoutes(p, e));
  }
});

test('audit order across routes without inferring submissions from role or capture order', () => {
  const [p, e] = setup();
  const ids = ['gpt', 'deepseek'].map(role => e.evidence[role].attempts[0].runId);
  const journal = { schema: 'fundlix-submissions@1', planSha256: digest(p), runIds: ids };
  const result = auditOrder(p, e, journal);
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.planned, 90);
  assert.equal(result.unavailable, 30);
  assert.equal(result.missing, 88);
  assert.equal(result.withoutSubmission, 0);
  assert.equal(result.withoutCapture, 0);
  assert.equal(auditOrder(p, e).status, 'UNKNOWN');
  ids.reverse();
  const reversed = auditOrder(p, e, journal);
  assert.equal(reversed.status, 'DEVIATION');
  assert.deepEqual(reversed.firstDeviation, {event: 2, ticket: 1, reason: 'OUT_OF_ORDER'});
  assert.doesNotMatch(JSON.stringify(reversed), /pilot-|107 USDm/);
  ids.reverse();
  ids.push(p.plans.gpt.tickets[1].runId);
  e.evidence.deepseek = null;
  assert.equal(auditOrder(p, e, journal).withoutCapture, 2);
  ids.push('unregistered');
  assert.throws(() => auditOrder(p, e, journal), /UNPLANNED_RUN/);
});

test('a control mismatch suppresses comparison, not independent submission-order evidence', () => {
  const [p, e] = extended();
  const ids = ['claude', 'gpt', 'deepseek'].map(role => e.evidence[role].attempts[0].runId);
  const journal = { schema: 'fundlix-submissions@1', planSha256: digest(p), runIds: ids };
  const clean = auditOrder(p, e, journal);
  assert.equal(clean.status, 'PARTIAL');
  assert.equal(Object.hasOwn(clean, 'routeControlExceptions'), false);

  e.runtime[0].limitsSha256 = hash('drifted cap');
  e.evidence.gpt.observed.providerSha256 = null;
  e.evidence.gpt.unknownReason = 'not-recorded';
  assert.throws(() => compareRoutes(p, e), /ROUTE_OR_CONTROL_MISMATCH/);
  const exceptions = {
    claude: { status: 'INCOMPARABLE', mismatched: ['limitsSha256'], unknown: [] },
    gpt: { status: 'UNVERIFIED', mismatched: [], unknown: ['providerSha256'] }
  };
  const partial = auditOrder(p, e, journal);
  assert.equal(partial.status, 'PARTIAL');
  assert.deepEqual(partial.routeControlExceptions, exceptions);
  assert.equal(partial.withoutSubmission, 1); // The second Claude attempt is not in the journal.
  assert.equal(auditOrder(p, e).status, 'UNKNOWN');
  for (const [sequence, reason] of [[[ids[2], ids[1]], 'OUT_OF_ORDER'], [[ids[0], ids[0]], 'REPEATED_RUN']]) {
    const audited = auditOrder(p, e, { ...journal, runIds: sequence });
    assert.equal(audited.status, 'DEVIATION');
    assert.equal(audited.firstDeviation.reason, reason);
    assert.deepEqual(audited.routeControlExceptions, exceptions);
    assert.doesNotMatch(JSON.stringify(audited), /107 USDm|pilot-|accuracy|reportSha256/);
  }
  assert.throws(() => auditOrder(p, e, { ...journal, runIds: ['foreign'] }), /UNPLANNED_RUN/);
  e.runtime.pop();
  assert.throws(() => auditOrder(p, e, journal), /RUNTIME_COVERAGE/);
});

test('full journal order can match while the model comparison remains ineligible', () => {
  const [p, e] = setup(true);
  for (const [role, lane] of Object.entries(e.evidence)) {
    lane.attempts = p.plans[role].tickets.map(({ caseId, runId }) =>
      ({ caseId, runId, status:'failed', answer:null, answerSha256:null,
        latencyMs:null, costMicrosUsd:null, costEvidence:'unknown', handling:null }));
  }
  const journal = { schema:'fundlix-submissions@1', planSha256:digest(p),
    runIds:p.order.flatMap(({roles}, i) => roles.map(role => p.plans[role].tickets[i].runId)) };
  e.evidence.deepseek.observed.toolsSha256 = hash('different tools');
  const result = auditOrder(p, e, journal);
  assert.deepEqual([result.status, result.distinct, result.withoutCapture, result.withoutSubmission],
    ['MATCH', 90, 0, 0]);
  assert.equal(result.routeControlExceptions.deepseek.status, 'INCOMPARABLE');
  assert.throws(() => compareRoutes(p, e), /ROUTE_OR_CONTROL_MISMATCH/);
  e.evidence.deepseek.attempts[0].runId = 'wrong';
  assert.throws(() => auditOrder(p, e, journal), /RUN_BINDING/);
});

test('diagnostics isolate a changed route and preserve the two comparable cohorts', () => {
  const [p, e] = setup(true);
  const before = compareRoutes(p, e);
  const c = e.evidence.claude;
  c.observed.modelRevisionSha256 = hash('other model');
  c.observed.decodingSha256 = null;
  c.unknownReason = 'not-recorded';
  assert.throws(() => compareRoutes(p, e), /ROUTE_OR_CONTROL_MISMATCH/);
  const result = diagnoseRoutes(p, e);
  assert.equal(result.planned, 90);
  const route = result.reports.claude;
  assert.equal(route.status, 'INCOMPARABLE');
  assert.deepEqual(route.mismatched, ['modelRevisionSha256']);
  assert.deepEqual(route.unknown, ['decodingSha256']);
  assert.equal(route.unknownReason, 'not-recorded');
  assert.equal(route.missing, 29);
  assert.equal(route.completed, 1);
  assert.equal(route.accuracy, null);
  assert.equal(route.report, null);
  assert.equal(route.latencyMs.p95, 12);
  assert.equal(route.costMicrosUsd.total, null);
  assert.deepEqual(result.pairs.map(x => x.stats), [null, null, before.pairs[2].stats]);
  assert.deepEqual(result.pairs.map(x => x.unpaired), [30, 30, 29]);
  assert.deepEqual(result.declaredOnly, ['harnessSha256', 'limitsSha256']);
  assert.doesNotMatch(JSON.stringify(result), /107 USDm|other model/);
});

test('both commands reject structural corruption even on an incomparable route', () => {
  for (const mutate of [
    (a, p, e) => e.planSha256 = hash('old'),
    a => a.answer += '!',
    a => a.runId = 'other',
    a => a.trace = 'secret',
    (a, p, e) => e.evidence.claude.attempts.push(a),
    (a, p) => p.order.reverse()
  ]) {
    const [p, e] = setup(true);
    e.evidence.claude.observed.toolsSha256 = hash('changed');
    mutate(e.evidence.claude.attempts[0], p, e);
    assert.throws(() => diagnoseRoutes(p, e));
    assert.throws(() => compareRoutes(p, e));
  }
});

test('diagnostics separate empty, unreachable and unverified routes without inventing quality', () => {
  const [p, e] = setup();
  e.evidence.gpt.attempts = [];
  e.evidence.deepseek.observed.providerSha256 = null;
  e.evidence.deepseek.unknownReason = 'unavailable';
  const result = diagnoseRoutes(p, e);
  assert.equal(result.reports.claude.status, 'NO_ROUTE');
  assert.equal(result.reports.gpt.status, 'NO_CAPTURE');
  assert.equal(result.reports.deepseek.status, 'UNVERIFIED');
  assert.deepEqual(result.reports.deepseek.unknown, ['providerSha256']);
  assert.ok(Object.values(result.reports).every(r => r.accuracy === null));
  assert.ok(result.pairs.every(r => r.stats === null && r.unpaired === 30));
});

function extended() {
  const [p, e] = setup(true);
  const { harnessSha256, limitsSha256 } = p.config.controls;
  const { caseId, runId } = p.plans.claude.tickets[1];
  e.evidence.claude.attempts.push({ caseId, runId, status: 'timeout', answer: null,
    answerSha256: null, latencyMs: 1000, costMicrosUsd: 8, costEvidence: 'synthetic', handling: null });
  e.schema = 'fundlix-route-evidence@2';
  e.runtime = Object.values(e.evidence).flatMap(x => x.attempts.map(a =>
    ({ runId: a.runId, harnessSha256, limitsSha256, unknownReason: null })));
  return [p, e];
}

test('bind observed harness and limits to every attempt, including a single timed-out run', () => {
  const [p, e] = extended();
  assert.deepEqual(compareRoutes(p, e).declaredOnly, []);
  const initial = diagnoseRoutes(p, e);
  const changed = e.runtime[1];
  changed.limitsSha256 = hash('larger budget');
  changed.harnessSha256 = null;
  changed.unknownReason = 'not-recorded';
  e.runtime.reverse();
  assert.throws(() => compareRoutes(p, e), /ROUTE_OR_CONTROL_MISMATCH/);
  const result = diagnoseRoutes(p, e);
  const c = result.reports.claude;
  assert.equal(c.status, 'INCOMPARABLE');
  assert.deepEqual(c.unknown, ['harnessSha256']);
  assert.deepEqual(c.runtimeUnknownReasons, ['not-recorded']);
  assert.deepEqual(c.mismatched, ['limitsSha256']);
  assert.equal(c.timeout, 1);
  assert.equal(c.attempted, 2);
  assert.equal(c.latencyMs.p95, 1000);
  assert.deepEqual(c.costMicrosUsd, { observed: 1, total: null, perAttempt: null });
  assert.deepEqual(result.pairs[2], initial.pairs[2]);
  assert.equal(result.pairs[0].stats, null);
  assert.equal(result.pairs[1].stats, null);
});

test('reject missing, duplicate, foreign and malformed runtime observations', () => {
  for (const change of [
    e => e.runtime.pop(),
    e => e.runtime[0].harnessSha256 = null,
    e => e.runtime[0].unknownReason = 'unavailable',
    e => e.runtime[0] = e.runtime[1],
    e => e.runtime[0].runId = 'different',
    e => e.runtime[0].limitsSha256 = 'unbound',
    e => e.runtime[0].text = 'private',
    e => e.schema = 'fundlix-route-evidence@1'
  ]) {
    const [p, e] = extended();
    change(e);
    for (const run of [compareRoutes, diagnoseRoutes]) assert.throws(() => run(p, e));
  }
});

test('diagnose CLI accepts unchanged files rejected by strict control comparison', t => {
  const [p, e] = extended();
  e.runtime[0].limitsSha256 = hash('other');
  const dir = mkdtempSync(join(tmpdir(), 'route-diagnostics-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = [p, e].map((input, i) => {
    const path = join(dir, i + '.json');
    writeFileSync(path, JSON.stringify(input));
    return path;
  });
  const cli = command => execFileSync(process.execPath, ['analysis/routes.mjs', command, ...files],
    { encoding: 'utf8', stdio: 'pipe' });
  assert.throws(() => cli('compare'), /ROUTE_OR_CONTROL_MISMATCH/);
  const data = JSON.parse(cli('diagnose'));
  assert.equal(data.schema, 'fundlix-route-diagnostics@1');
  assert.equal(data.evidenceSha256, digest(e));
  assert.equal(data.reports.claude.status, 'INCOMPARABLE');
  assert.equal(data.pairs[2].stats.both, 1);
  assert.doesNotMatch(JSON.stringify(data), /107 USDm|pilot-[a-f0-9]{24}/);
});

test('an empty envelope is not an observed model comparison (both evidence versions)', () => {
  for (const inputs of [setup(true), extended()]) {
    const [p, e] = inputs;
    const intact = compareRoutes(p, e);
    const empty = e.evidence.claude;
    const omitted = new Set(empty.attempts.map(a => a.runId));
    empty.attempts = [];
    if (e.runtime) e.runtime = e.runtime.filter(r => !omitted.has(r.runId));
    const output = compareRoutes(p, e);
    assert.deepEqual(output.reports.claude, {
      status: 'NO_CAPTURE', planned: 30, missing: 30, accuracy: null, report: null
    });
    assert.equal(output.planned, 90);
    assert.equal(diagnoseRoutes(p, e).reports.claude.status, 'NO_CAPTURE');
    assert.deepEqual(output.pairs.map(pair => pair.unpaired), [30, 30, 29]);
    assert.deepEqual(output.pairs.map(pair => pair.stats), [null, null, intact.pairs[2].stats]);
    const absent = structuredClone(e);
    absent.evidence.claude = null;
    const noEnvelope = compareRoutes(p, absent);
    assert.deepEqual(noEnvelope.reports, output.reports);
    assert.deepEqual(noEnvelope.pairs, output.pairs);
    assert.notEqual(noEnvelope.evidenceSha256, output.evidenceSha256);
    // Even an empty envelope must be bound to this plan and retain strict control checks.
    empty.observed.providerSha256 = hash('other');
    assert.throws(() => compareRoutes(p, e), /ROUTE_OR_CONTROL_MISMATCH/);
  }
});

test('a timed-out attempt remains recorded without claiming an observed answer', () => {
  const [p, e] = extended();
  const a = e.evidence.claude.attempts.shift();
  e.runtime = e.runtime.filter(r => r.runId !== a.runId);
  const result = compareRoutes(p, e);
  const claude = result.reports.claude;
  assert.equal(claude.status, 'RECORDED');
  assert.equal(claude.accuracy, null);
  assert.deepEqual([claude.report.summary.attempted, claude.report.summary.timeout, claude.missing], [1, 1, 29]);
  assert.equal(claude.report.summary.latencyMs.p95, 1000);
  assert.equal(claude.report.summary.costMicrosUsd.total, 8);
  assert.equal(result.pairs[0].stats.left.observedRate, null);
});
