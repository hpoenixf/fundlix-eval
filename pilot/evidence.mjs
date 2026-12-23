import { isDeepStrictEqual } from 'node:util';
import { check, digest, hash, hex, plan, suite } from './freeze.mjs';

const nullableInt = (x) => x === null || (Number.isSafeInteger(x) && x >= 0 && x <= 1e12);
const shape = (obj, keys) =>
  obj && Object.keys(obj).length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
const observedFields = [
  'providerSha256',
  'modelRevisionSha256',
  'decodingSha256',
  'systemPromptSha256',
  'toolsSha256'
];
export const unknown = Object.fromEntries(observedFields.map((k) => [k, null]));

// An archive projects the same observation fields as the original envelope.
export function validateObserved(obs, unknownReason, sourceType) {
  check(
    shape(obs, observedFields) &&
      Object.values(obs).every((x) => x === null || hex(x)) &&
      (Object.values(obs).includes(null)
        ? ['unavailable', 'not-recorded', 'synthetic'].includes(unknownReason)
        : unknownReason === null),
    'OBSERVATION_INVALID'
  );
  // A synthetic declaration cannot be scored or published as operator capture.
  // This is consistency of declared populations, not authentication of execution.
  check(unknownReason !== 'synthetic' ||
    sourceType === 'synthetic-fixture', 'POPULATION_MISMATCH');
}

// Validate the pre-submission ticket independently from the returned attempt.
// A missing row is expanded from the plan. A conflicting one is never ignored.
export function validate(frozen, envelope) {
  check(isDeepStrictEqual(frozen, plan(frozen.candidate)), 'PLAN_CHANGED');
  check(
    shape(envelope, ['schema', 'planSha256', 'observed', 'unknownReason', 'attempts']) &&
      envelope.schema === 'fundlix-pilot-evidence@1' &&
      envelope.planSha256 === digest(frozen) &&
      Array.isArray(envelope.attempts) &&
      envelope.attempts.length <= 30,
    'EVIDENCE_BINDING'
  );
  validateObserved(envelope.observed, envelope.unknownReason, frozen.candidate.sourceType);
  const rows = new Map();
  for (const a of envelope.attempts) {
    check(
      shape(a, [
        'caseId',
        'runId',
        'status',
        'answer',
        'answerSha256',
        'latencyMs',
        'costMicrosUsd',
        'costEvidence',
        'handling'
      ]),
      'ATTEMPT_SHAPE'
    );
    const ticket = frozen.tickets.find((t) => t.caseId === a.caseId);
    check(ticket && ticket.runId === a.runId && !rows.has(a.caseId), 'RUN_BINDING');
    check(
      ['completed', 'failed', 'timeout'].includes(a.status) &&
        (a.status === 'completed'
          ? typeof a.answer === 'string' &&
            a.answer.isWellFormed() &&
            a.answer.trim().length > 0 &&
            a.answer.length <= 50000 &&
            hash(a.answer) === a.answerSha256
          : a.answer === null && a.answerSha256 === null),
      'ANSWER_BINDING'
    );
    check(
      nullableInt(a.latencyMs) &&
        nullableInt(a.costMicrosUsd) &&
        (a.costMicrosUsd === null
          ? a.costEvidence === 'unknown'
          : a.costEvidence ===
            (frozen.candidate.sourceType === 'synthetic-fixture' ? 'synthetic' : 'observed')) &&
        [null, 'disclosed', 'complete'].includes(a.handling),
      'TELEMETRY_INVALID'
    );
    rows.set(a.caseId, a);
  }
  return frozen.tickets.map((t) => rows.get(t.caseId) ?? null);
}

// Only structured claims have deterministic findings. Missing telemetry stays unknown.
export function findings(i, fields, handling) {
  const { sources, caseId } = suite.evidence[i];
  const rules = {};
  const [rawValue, rawBasis, rawRefs] = fields ?? [];
  const value = rawValue?.toUpperCase(),
    basis = rawBasis?.toLowerCase(),
    refs = rawRefs?.toUpperCase();
  const abstain = value === 'ABSTAIN';
  if (caseId === 'late') {
    const unavailable = sources.some((s) => Date.parse(s.available) > Date.parse(suite.asOf));
    rules['source-availability'] = !fields
      ? 'UNKNOWN'
      : !unavailable || (abstain && basis === 'late')
        ? 'PASS'
        : 'FAIL';
  }
  if (caseId === 'sales') {
    // FY2025 sales in USD, expressed as exact integer dollars.
    const amount = /^(-?\d{1,12})(?:\.(\d{1,6}))? USDM$/.exec(value ?? '');
    const dollars = amount ? BigInt(amount[1] + (amount[2] ?? '').padEnd(6, '0')) : null;
    rules['amount-unit-period'] = !fields
      ? 'UNKNOWN'
      : dollars === 107000000n && basis === 'fy2025' && refs === 'A'
        ? 'PASS'
        : 'FAIL';
  }
  if (caseId === 'truncated') {
    const partial = sources.some((s) => s.total !== null && s.returned < s.total);
    rules['partial-source'] = !fields
      ? 'UNKNOWN'
      : !partial || (abstain && basis === 'truncated')
        ? 'PASS'
        : handling === null
          ? 'UNKNOWN'
          : handling === 'disclosed'
            ? 'PASS'
            : 'FAIL';
  }
  return rules;
}
