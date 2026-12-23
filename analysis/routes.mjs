// Offline only. Freeze a fresh cross-provider cohort before accepting any evidence.
import { isDeepStrictEqual } from 'node:util';
import { isMain } from '../src/is-main.mjs';
import { check, digest, hash, hex, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { grade } from '../pilot/report.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { describe } from './paired.mjs';

const roles = ['claude', 'gpt', 'deepseek'];
const keys = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj, k));
const slug = x => typeof x === 'string' && /^[a-z0-9][a-z0-9.-]{0,47}$/.test(x);
const controlKeys = ['harnessSha256', 'systemPromptSha256', 'toolsSha256', 'decodingSha256',
  'limitsSha256'];
const runtimeKeys = ['harnessSha256', 'limitsSha256'];
const orders = roles.map((_, i) => [...roles.slice(i), ...roles.slice(0, i)]);
orders.push(...orders.map(order => [...order].reverse()));

export function freezeRoutes(config) {
  check(keys(config, ['schema', 'population', 'studyId', 'controls', 'routes']) &&
    config.schema === 'fundlix-route-config@1' && slug(config.studyId) &&
    ['operator-capture', 'synthetic-fixture'].includes(config.population) &&
    keys(config.controls, controlKeys) && Object.values(config.controls).every(hex) &&
    keys(config.routes, roles), 'INVALID_PROTOCOL');
  const plans = {};
  for (const role of roles) {
    const route = config.routes[role];
    if (route === null) {
      plans[role] = null;
      continue;
    }
    check(keys(route, ['provider', 'revision']) && slug(route.provider) && slug(route.revision) &&
      route.revision.startsWith(role + '-') && !/(?:^|-)(latest|auto|default)$/.test(route.revision),
      'INVALID_ROUTE');
    plans[role] = plan({
      id: 'route-' + role, agent: 'single', model: route.provider + '/' + route.revision,
      configSha256: digest(config), sourceType: config.population
    });
  }
  return {
    schema: 'fundlix-route-plan@1', suiteSha256, config: structuredClone(config), plans,
    order: suite.book.cases.map(({ id }, i) => ({ caseId: id, roles: [...orders[i % 6]] }))
  };
}

export function compareRoutes(frozen, captures) {
  return analyze(frozen, captures, false);
}

export function diagnoseRoutes(frozen, captures) {
  return analyze(frozen, captures, true);
}

// Only project frozen case identities and evaluated flags. Never include
// the full route report, the provider envelope, or original answer text.
export function compareRouteDifferences(frozen, captures) {
  const view = diagnoseRoutes(frozen, captures);
  const incompatible = status => status === 'INCOMPARABLE' || status === 'UNVERIFIED';
  const project = row => ({
    status: row?.status ?? null, verdict: row?.verdict ?? null, value: row?.value ?? null,
    basis: row?.basis ?? null, references: row?.references ?? null
  });
  return {
    schema: 'fundlix-route-differences@1', population: view.population,
    planSha256: view.planSha256, evidenceSha256: view.evidenceSha256,
    suiteSha256: view.suiteSha256, declaredOnly: view.declaredOnly,
    planned: view.planned,
    pairs: view.pairs.map(pair => {
      const a = view.reports[pair.left], b = view.reports[pair.right];
      const invalid = incompatible(a.status) || incompatible(b.status);
      const rows = frozen.order.map(({ caseId }, i) => {
        const left = project(a.report?.rows[i]), right = project(b.report?.rows[i]);
        const outcome = invalid ? 'incomparable'
          : left.status !== 'completed' || right.status !== 'completed' ? 'unpaired'
          : left.verdict === right.verdict ? (left.verdict === 'pass' ? 'bothPass' : 'bothFail')
          : left.verdict === 'pass' ? 'leftWins' : 'rightWins';
        const differences = Object.fromEntries(['value', 'basis', 'references'].map(key =>
          [key, invalid || left[key] === null || right[key] === null ? null : left[key] !== right[key]]));
        return { caseId, group: suite.evidence[i].group, left, right, outcome, differences };
      });
      return { ...pair, leftRouteStatus: a.status, rightRouteStatus: b.status, rows };
    })
  };
}

// Version 2 adds one observation for every attempted Run, including failures.
// A null fingerprint means the operator could not observe that control.
function runtimeFindings(frozen, captures) {
  const attempts = new Map();
  for (const role of roles) {
    for (const a of captures.evidence[role]?.attempts ?? []) {
      check(!attempts.has(a.runId), 'DUPLICATE_RUN');
      attempts.set(a.runId, role);
    }
  }
  const findings = Object.fromEntries(roles.map(role => [role, {
    unknown: new Set(), mismatched: new Set(), reasons: new Set()
  }]));
  check(Array.isArray(captures.runtime) && captures.runtime.length === attempts.size,
    'RUNTIME_COVERAGE');
  for (const row of captures.runtime) {
    check(keys(row, ['runId', ...runtimeKeys, 'unknownReason']) && attempts.has(row.runId) &&
      runtimeKeys.every(k => row[k] === null || hex(row[k])), 'RUNTIME_BINDING');
    const entry = findings[attempts.get(row.runId)];
    const incomplete = runtimeKeys.some(k => row[k] === null);
    check(incomplete ? ['unavailable', 'not-recorded'].includes(row.unknownReason)
      : row.unknownReason === null, 'RUNTIME_REASON');
    if (incomplete) entry.reasons.add(row.unknownReason);
    attempts.delete(row.runId);
    for (const k of runtimeKeys) {
      if (row[k] === null) entry.unknown.add(k);
      else if (row[k] !== frozen.config.controls[k]) entry.mismatched.add(k);
    }
  }
  return findings;
}

function analyze(frozen, captures, diagnostic) {
  check(isDeepStrictEqual(frozen, freezeRoutes(frozen.config)), 'CHANGED_PROTOCOL');
  const extended = captures?.schema === 'fundlix-route-evidence@2';
  const fields = ['schema', 'planSha256', 'evidence'];
  if (extended) fields.push('runtime');
  check(keys(captures, fields) && (extended || captures.schema === 'fundlix-route-evidence@1') &&
    captures.planSha256 === digest(frozen) && keys(captures.evidence, roles), 'CAPTURE_BINDING');
  const runtime = extended ? runtimeFindings(frozen, captures) : null;
  const reports = {}, pairs = [];
  for (const role of roles) {
    const ticket = frozen.plans[role], envelope = captures.evidence[role];
    if (envelope === null) {
      reports[role] = { status: ticket ? 'NO_CAPTURE' : 'NO_ROUTE', planned: frozen.order.length,
        missing: frozen.order.length, accuracy: null, report: null };
      continue;
    }
    check(ticket, 'UNPLANNED_ROUTE');
    const { report } = grade(ticket, envelope);
    const route = frozen.config.routes[role];
    const { systemPromptSha256, toolsSha256, decodingSha256 } = frozen.config.controls;
    const expected = {
      providerSha256: hash(route.provider), modelRevisionSha256: hash(route.revision),
      systemPromptSha256, toolsSha256, decodingSha256
    };
    const unknown = [], mismatched = [];
    for (const [field, value] of Object.entries(expected)) {
      if (report.observed[field] === null) unknown.push(field);
      else if (report.observed[field] !== value) mismatched.push(field);
    }
    if (runtime) {
      unknown.push(...runtimeKeys.filter(k => runtime[role].unknown.has(k)));
      mismatched.push(...runtimeKeys.filter(k => runtime[role].mismatched.has(k)));
    }
    if (unknown.length || mismatched.length || (diagnostic && !report.summary.attempted)) {
      check(diagnostic, 'ROUTE_OR_CONTROL_MISMATCH');
      check(report.unknownReason !== 'synthetic' || frozen.config.population === 'synthetic-fixture',
        'POPULATION_MISMATCH');
      const { planned, attempted, completed, failed, timeout, missing, latencyMs,
        costMicrosUsd: { observed, total, perAttempt } } = report.summary;
      // Preserve observed work, but never publish a score under the wrong route.
      reports[role] = {
        status: !attempted ? 'NO_CAPTURE' : mismatched.length ? 'INCOMPARABLE' : 'UNVERIFIED',
        unknown, mismatched, unknownReason: report.unknownReason,
        runtimeUnknownReasons: runtime ? [...runtime[role].reasons].sort() : [],
        planned, attempted, completed, failed, timeout, missing, latencyMs,
        costMicrosUsd: { observed, total, perAttempt }, accuracy: null, report: null
      };
      continue;
    }
    // An initialized envelope with no attempts has no outcomes to compare.
    // A failed or timed-out attempt is still a record, even without an answer.
    const attempted = report.summary.attempted > 0;
    reports[role] = { status: attempted ? 'RECORDED' : 'NO_CAPTURE', planned: report.summary.planned,
      missing: report.summary.missing, accuracy: report.summary.completed ? report.summary.accuracy : null,
      report: attempted ? report : null };
  }
  for (const [i, left] of roles.entries()) {
    for (const right of roles.slice(i + 1)) {
      const a = reports[left].report, b = reports[right].report;
      const stats = a && b ? describe(a.rows, b.rows) : null;
      pairs.push({ left, right, scheduled: frozen.order.length,
        unpaired: stats?.unpaired ?? frozen.order.length, stats });
    }
  }
  return {
    schema: diagnostic ? 'fundlix-route-diagnostics@1' : 'fundlix-route-comparison@1',
    ...(diagnostic || extended ? { declaredOnly: extended ? [] : [...runtimeKeys] } : {}),
    population: frozen.config.population,
    planSha256: digest(frozen), evidenceSha256: digest(captures), suiteSha256,
    planned: frozen.order.length * roles.length, reports, pairs };
}

if (isMain(import.meta)) {
  try {
    const [cmd, ...paths] = process.argv.slice(2);
    check((cmd === 'freeze' && paths.length === 1) ||
      (['compare', 'diagnose', 'differences'].includes(cmd) && paths.length === 2), 'USAGE');
    const args = await Promise.all(paths.map(async p => (await readJson(p)).doc));
    const run = { freeze: freezeRoutes, diagnose: diagnoseRoutes, compare: compareRoutes,
      differences: compareRouteDifferences }[cmd];
    process.stdout.write(selectionJson(run(...args)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_INPUT');
    process.exitCode = 2;
  }
}
