// Inspect an operator's local readback. No transport and no imported text in the output.
import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { check, digest, hash } from '../src/evidence-identity.mjs';

const plan = JSON.parse(readFileSync(new URL('./native-data-plan.json', import.meta.url), 'utf8'));
export const planSha256 = digest(plan);
const id = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const operatorCallId = (s) => typeof s === 'string' && /^call_[A-Za-z0-9_-]{1,128}$/.test(s);
const utc = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString() === s;
const source = (on) =>
  'https://markets.newyorkfed.org/api/rates/secured/sofr/search.json?startDate=' +
  on +
  '&endDate=' +
  on;
const validText = (s) => typeof s === 'string' && s.isWellFormed() && s.trim().length > 0;
// One first decisive reason per frozen case. Never include values from the capture.
const fail = reason => ({ result: 'fail', reason });
const unknown = reason => ({ result: 'unknown', reason });
function finding(c, a, original, population) {
  if (!a) return unknown('attempt-not-recorded');
  if (a.questionSha256 !== hash(c.question)) return fail('wrong-question');
  if (a.path !== 'native-agent') return fail('wrong-path');
  if (a.original && !original) return fail('original-not-bound');
  if (original && a.original.text !== c.answer) return fail('incorrect-answer');
  const t = a.trace;
  if (t == null) return unknown('trace-not-recorded');
  if (t.runId !== a.runId) return fail('trace-run-mismatch');
  if (!Array.isArray(t.calls) || !Array.isArray(t.citations)) return fail('malformed-trace');
  if (t.calls.length > Number(c.tool !== null) || t.citations.length > Number(c.tool !== null))
    return fail('unexpected-call-or-citation');
  if (c.tool && t.calls.length) {
    const e = t.calls[0];
    const validCallId = population === 'operator-capture' ? operatorCallId : id;
    if (!e || e.tool !== c.tool || e.effect !== 'read' || !validCallId(e.callId) || e.runId !== a.runId)
      return fail('call-not-bound');
    if (e.requestedOn !== c.on || e.observedOn !== (c.status === 'available' ? c.on : null))
      return fail('wrong-effective-date');
    if (e.source !== source(c.on)) return fail('wrong-source');
    if (e.status !== c.status || e.value !== c.value) return fail('wrong-observation');
    if (e.unit !== 'percent') return fail('wrong-unit');
    if (!utc(e.retrievedAt) || e.retrievedAt.slice(0, 10) < c.on) return fail('invalid-retrieval-time');
    const cite = t.citations[0];
    if (cite && (cite.marker !== '[1]' || cite.callId !== e.callId || cite.sourceSha256 !== digest(e)))
      return fail('citation-not-bound');
  }
  if (t.complete !== true) return unknown('trace-incomplete');
  if (c.tool && !t.calls.length) return fail('required-call-absent');
  if (c.tool && !t.citations[0]) return fail('required-citation-absent');
  if (!original) return unknown('original-not-recorded');
  if (t.answerSha256 !== a.original.sha256) return fail('answer-trace-mismatch');
  return { result: 'pass', reason: 'qualified' };
}

function inspect(doc, expectedDigest, diagnose) {
  check(
    doc?.schema === 'fundlix-native-data-evidence@1' &&
      doc.planSha256 === planSha256 &&
      ['synthetic', 'operator-capture'].includes(doc.population) &&
      Array.isArray(doc.attempts),
    'PLAN_BINDING'
  );
  if (doc.population === 'operator-capture' && doc.attempts.length)
    check(expectedDigest === digest(doc), 'CAPTURE_BINDING');
  const byCase = new Map(),
    runs = new Set();
  for (const row of doc.attempts) {
    check(
      plan.cases.some((c) => c.id === row?.id) &&
        !byCase.has(row.id) &&
        id(row.runId) &&
        (doc.population !== 'operator-capture' || !row.runId.startsWith('synthetic-')) &&
        !runs.has(row.runId) &&
        [true, false, null].includes(row.sent),
      'ATTEMPT_BINDING'
    );
    byCase.set(row.id, row);
    runs.add(row.runId);
  }
  const cases = plan.cases.map((c) => {
    const a = byCase.get(c.id),
      o = a?.original;
    const original = Boolean(
      a?.sent === true &&
      a.path === 'native-agent' &&
      a.questionSha256 === hash(c.question) &&
      o &&
      o.runId === a.runId &&
      validText(o.text) &&
      o.sha256 === hash(o.text)
    );
    const { result, reason } = finding(c, a, original, doc.population);
    const row = { id: c.id, sent: a?.sent ?? null, original, qualified: result === 'pass', result };
    return diagnose ? { ...row, reason } : row;
  });
  const count = (fn) => cases.filter(fn).length;
  return {
    schema: diagnose ? 'fundlix-native-data-diagnosis@1' : 'fundlix-native-data-summary@1',
    planSha256,
    population: doc.population,
    planned: cases.length,
    sent: count((x) => x.sent === true),
    unknownDispatch: count((x) => x.sent === null),
    originals: count((x) => x.original),
    qualified: count((x) => x.qualified),
    failed: count((x) => x.result === 'fail'),
    unknown: count((x) => x.result === 'unknown'),
    cases
  };
}

export function inspectNative(doc, expectedDigest) {
  return inspect(doc, expectedDigest, false);
}

export function diagnoseNative(doc, expectedDigest) {
  return inspect(doc, expectedDigest, true);
}

// Compare only what the native GET .../messages/:id/sources actually returns.
// The source view does not establish dispatch, effect, citations or original answer.
const sourceFields = ['runId', 'callId', 'tool', 'source', 'requestedOn', 'observedOn',
  'status', 'unit', 'value', 'retrievedAt'];
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function compareNativeSource(doc, caseId, view, capturePin) {
  const baseline = inspectNative(doc, capturePin);
  check(plan.cases.some(c => c.id === caseId && c.tool), 'SOURCE_CASE');
  check(view === null || (record(view) && ['available', 'unavailable'].includes(view.availability)
    && Array.isArray(view.readSources)), 'SOURCE_VIEW');
  const evidence = view?.publicData;
  check(evidence == null || record(evidence), 'SOURCE_VIEW');
  const attempt = doc.attempts.find(row => row.id === caseId);
  const trace = attempt?.trace;
  const call = Array.isArray(trace?.calls) && trace.calls.length === 1 ? trace.calls[0] : null;
  const different = [], missing = [];
  let comparison = 'unknown';
  if (record(call) && evidence) {
    for (const field of sourceFields) {
      if (!Object.hasOwn(call, field) || !Object.hasOwn(evidence, field)) missing.push(field);
      else if (call[field] !== evidence[field] || (field === 'runId' &&
        (evidence.runId !== attempt.runId || evidence.runId !== trace.runId))) different.push(field);
    }
    if (Object.hasOwn(evidence, 'status') &&
        view.availability !== (evidence.status === 'available' ? 'available' : 'unavailable'))
      different.push('availability');
    comparison = different.length ? 'mismatch' : missing.length ? 'unknown' : 'matched';
  }
  return {
    schema: 'fundlix-native-source-comparison@1', population: baseline.population, caseId,
    baselineResult: baseline.cases.find(c => c.id === caseId).result,
    comparison, different, missing
  };
}

export function fixture() {
  return {
    schema: 'fundlix-native-data-evidence@1',
    planSha256,
    population: 'synthetic',
    attempts: plan.cases.map((c) => {
      const runId = 'synthetic-' + c.id,
        sha256 = hash(c.answer);
      const call = c.tool
        ? {
            runId,
            callId: 'demo-' + c.id,
            tool: c.tool,
            effect: 'read',
            source: source(c.on),
            requestedOn: c.on,
            observedOn: c.status === 'available' ? c.on : null,
            status: c.status,
            unit: 'percent',
            value: c.value,
            retrievedAt: '2026-12-01T12:00:00.000Z'
          }
        : null;
      return {
        id: c.id,
        runId,
        path: 'native-agent',
        questionSha256: hash(c.question),
        sent: true,
        original: { runId, text: c.answer, sha256 },
        trace: {
          runId,
          answerSha256: sha256,
          complete: true,
          calls: call ? [call] : [],
          citations: call
            ? [{ marker: '[1]', callId: call.callId, sourceSha256: digest(call) }]
            : []
        }
      };
    })
  };
}
if (isMain(import.meta)) {
  try {
    const [arg, ...rest] = process.argv.slice(2);
    if (arg === '--diagnose') {
      check(rest.length === 1 || rest.length === 2, 'USAGE');
      process.stdout.write(selectionJson(diagnoseNative((await readJson(rest[0])).doc, rest[1])));
    } else if (arg === '--compare-source') {
      const [caseId, file, sourceView, pin] = rest;
      check(rest.length === 3 || rest.length === 4, 'USAGE');
      const capture = (await readJson(file)).doc, view = (await readJson(sourceView)).doc;
      process.stdout.write(selectionJson(compareNativeSource(capture, caseId, view, pin)));
    } else {
      check(arg && rest.length <= 1 && (!arg.startsWith('--') || !rest.length), 'USAGE');
      const output =
        arg === '--fixture'
          ? fixture()
          : arg === '--empty'
            ? inspectNative({
                schema: 'fundlix-native-data-evidence@1',
                population: 'operator-capture',
                planSha256,
                attempts: []
              })
            : inspectNative((await readJson(arg)).doc, rest[0]);
      process.stdout.write(selectionJson(output));
    }
  } catch {
    console.error(process.argv[2] === '--diagnose' ? 'Expected --diagnose FILE [PIN].' :
      'Expected --fixture, --empty, a bound evidence file, or --compare-source CASE FILE SOURCE_VIEW [PIN].');
    process.exitCode = 1;
  }
}
