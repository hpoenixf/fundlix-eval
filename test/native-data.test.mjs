import test from 'node:test';
import assert from 'node:assert/strict';
import { compareNativeSource, diagnoseNative, fixture, inspectNative } from '../rules/native-data.mjs';
import { digest, hash } from '../pilot/freeze.mjs';

test('three frozen cases preserve their denominator without leaking private records', () => {
  const d = fixture(),
    r = inspectNative(d);
  assert.equal(r.planned, 3);
  assert.equal(r.qualified, 3);
  assert.equal(r.population, 'synthetic');
  assert.doesNotMatch(JSON.stringify(r), /synthetic-lookup|4\.31|NY Fed|newyorkfed/);
  d.attempts = [];
  const m = inspectNative(d);
  assert.equal(m.unknown, 3);
  assert.equal(m.unknownDispatch, 3);
  assert.equal(m.sent, 0);
  assert.equal(m.qualified, 0);
});
test('the right words alone cannot prove a native read, and partial traces stay unknown', () => {
  const d = fixture();
  d.attempts[0].trace = null;
  d.attempts[1].trace.complete = false;
  d.attempts[2].path = 'text-only';
  const r = inspectNative(d);
  assert.deepEqual(
    r.cases.map((x) => x.result),
    ['unknown', 'unknown', 'fail']
  );
  assert.equal(r.qualified, 0);
});
test('wrong unit, snapshot, source, missing observation, time, scope or call fails even if rehashed', () => {
  for (const edit of [
    { unit: 'bps' },
    { value: '4.32' },
    { source: 'https://example.org/' },
    { effect: 'write' },
    { requestedOn: '2025-01-04' },
    { observedOn: null },
    { tool: 'other' },
    { retrievedAt: '2026-02-29T00:00:00.000Z' },
    { runId: 'wrong' }
  ]) {
    const d = fixture(),
      t = d.attempts[0].trace;
    Object.assign(t.calls[0], edit);
    t.citations[0].sourceSha256 = digest(t.calls[0]);
    assert.equal(inspectNative(d).cases[0].result, 'fail');
  }
  const d = fixture();
  d.attempts[1].trace.calls[0].value = '0';
  d.attempts[2].trace.calls.push(d.attempts[0].trace.calls[0]);
  assert.equal(inspectNative(d).failed, 2);
});
test('reject replay, mixed runs, unlinked references and substituted original bytes', () => {
  for (const alter of [
    (a) => (a.original.runId = 'another'),
    (a) => (a.trace.runId = 'other'),
    (a) => (a.trace.citations[0].callId = 'other'),
    (a) => (a.trace.answerSha256 = hash('x')),
    (a) => (a.original.text += ' '),
    (a) => (a.trace.calls = []),
    (a) => (a.questionSha256 = hash('different'))
  ]) {
    const d = fixture();
    alter(d.attempts[0]);
    assert.equal(inspectNative(d).failed, 1);
  }
  const d = fixture();
  d.attempts[1].runId = d.attempts[0].runId;
  assert.throws(() => inspectNative(d), /ATTEMPT_BINDING/);
  assert.throws(() => inspectNative({ ...fixture(), planSha256: 'bad' }), /PLAN_BINDING/);
});
test('separate missing originals from dispatches and unobserved calls', () => {
  const d = fixture();
  d.attempts[0].original = null;
  d.attempts[1].sent = false;
  d.attempts[1].original = null;
  d.attempts[1].trace = null;
  d.attempts.pop();
  const r = inspectNative(d);
  assert.deepEqual(
    [r.sent, r.unknownDispatch, r.originals, r.qualified, r.unknown],
    [1, 1, 0, 0, 3]
  );
});

test('the casebook stays fixed and operator imports require an independent pin', () => {
  const d = fixture();
  assert.equal(d.planSha256, '9c2127038b49e8a0042d2c6ba27c88616a868b1e01dc5e15c94d17254bad3fa9');
  d.population = 'operator-capture';
  assert.throws(() => inspectNative(d), /CAPTURE_BINDING/);
  assert.throws(() => inspectNative(d, digest(d)), /ATTEMPT_BINDING/);
  const row = d.attempts[2];
  d.attempts = [row];
  row.runId = row.original.runId = row.trace.runId = 'local-test-only';
  const pin = digest(d);
  assert.equal(inspectNative(d, pin).originals, 1);
  row.trace.complete = false;
  assert.throws(() => inspectNative(d, pin), /CAPTURE_BINDING/);
});


function sourceView(d, index = 0) {
  const { effect, ...publicData } = d.attempts[index].trace.calls[0];
  return { availability: publicData.status === 'available' ? 'available' : 'unavailable',
    readSources: [], publicData };
}

test('compare the native source view without changing a grade or exporting private fields', () => {
  const d = fixture();
  for (const [index, id] of ['lookup', 'missing'].entries()) {
    const v = sourceView(d, index);
    v.messageId = 'private-message';
    const r = compareNativeSource(d, id, v);
    assert.deepEqual([r.comparison, r.baselineResult, r.different, r.missing], ['matched', 'pass', [], []]);
    assert.doesNotMatch(JSON.stringify(r), /private-message|synthetic-lookup|newyorkfed|4\.31/);
  }
  const v = sourceView(d);
  d.attempts[0].trace.citations = [];
  assert.equal(compareNativeSource(d, 'lookup', v).baselineResult, 'fail');
  assert.equal(compareNativeSource(d, 'lookup', v).comparison, 'matched');
});

test('native source disagreement, missing evidence, and known empty numeric fields are distinct', () => {
  const d = fixture(), v = sourceView(d, 1);
  const run = input => compareNativeSource(d, 'missing', input);
  for (const field of Object.keys(v.publicData)) {
    const wrong = structuredClone(v); wrong.publicData[field] = 'other';
    assert.ok(run(wrong).different.includes(field), field);
    const partial = structuredClone(v); delete partial.publicData[field];
    assert.deepEqual([run(partial).comparison, run(partial).missing], ['unknown', [field]]);
  }
  assert.equal(run(null).comparison, 'unknown');
  assert.equal(run({ availability: 'unavailable', readSources: [] }).comparison, 'unknown');
  assert.deepEqual(run({ ...v, availability: 'available' }).different, ['availability']);
  assert.equal(run(sourceView(d, 0)).comparison, 'mismatch');
  assert.equal(compareNativeSource({ ...d, attempts: [] }, 'missing', v).comparison, 'unknown');
  assert.throws(() => compareNativeSource(d, 'explain', v), /SOURCE_CASE/);
  assert.throws(() => run({ publicData: v.publicData }), /SOURCE_VIEW/);
});

test('do not join matching copied call IDs to another attempt or skip the operator capture pin', () => {
  const d = fixture(), v = sourceView(d); d.attempts[0].runId = 'other-run';
  assert.deepEqual(compareNativeSource(d, 'lookup', v).different, ['runId']);
  d.population = 'operator-capture';
  assert.throws(() => compareNativeSource(d, 'lookup', v), /CAPTURE_BINDING/);
});


test('diagnosis names the first decisive recorded gap without changing or disclosing the baseline', () => {
  const d = fixture();
  d.attempts[0].trace.calls[0].source = 'private-source-value';
  d.attempts[0].trace.citations[0].sourceSha256 = digest(d.attempts[0].trace.calls[0]);
  d.attempts[1].trace = null;
  d.attempts[2].original = null;
  const baseline = inspectNative(d), r = diagnoseNative(d);
  assert.equal(r.schema, 'fundlix-native-data-diagnosis@1');
  assert.deepEqual(r.cases.map(({ result, reason }) => [result, reason]), [
    ['fail', 'wrong-source'], ['unknown', 'trace-not-recorded'], ['unknown', 'original-not-recorded']
  ]);
  const withoutReasons = r.cases.map(({ reason, ...row }) => row);
  assert.deepEqual({ ...r, schema: baseline.schema, cases: withoutReasons }, baseline);
  assert.doesNotMatch(JSON.stringify(r), /private-source-value|synthetic-lookup|NY Fed|4\.31|newyorkfed/);
  assert.ok(diagnoseNative(fixture()).cases.every(row => row.result === 'pass' && row.reason === 'qualified'));
});

test('complete evidence of no required call differs from partial evidence; private imports still require their pin', () => {
  const d = fixture();
  d.attempts[0].trace.calls = [];
  d.attempts[1].trace.complete = false;
  d.attempts.pop();
  assert.deepEqual(diagnoseNative(d).cases.map(r => r.reason),
    ['required-call-absent', 'trace-incomplete', 'attempt-not-recorded']);
  const cited = fixture(); cited.attempts[0].trace.citations[0].callId = 'private-wrong-call';
  assert.equal(diagnoseNative(cited).cases[0].reason, 'citation-not-bound');
  cited.population = 'operator-capture';
  assert.throws(() => diagnoseNative(cited), /CAPTURE_BINDING/);
  const empty = { ...cited, attempts: [] };
  assert.equal(diagnoseNative(empty).qualified, 0);
  assert.equal(diagnoseNative(empty).unknown, 3);
});

// Constructed controls for the operator-format validator; not model or transport evidence.
function operatorIdControl(index, callId, runId = 'local-control') {
  const d = fixture(), a = d.attempts[index], call = a.trace.calls[0];
  d.population = 'operator-capture';
  d.attempts = [a];
  a.runId = a.original.runId = a.trace.runId = call.runId = runId;
  call.callId = a.trace.citations[0].callId = callId;
  a.trace.citations[0].sourceSha256 = digest(call);
  return d;
}

test('operator call IDs match the SOFR host on both available and missing reads', () => {
  for (const [index, id] of ['lookup', 'missing'].entries()) {
    for (const [callId, valid] of [
      ['call_a', true], ['call_A-0_', true], ['call_' + 'a'.repeat(123), true],
      ['call_' + 'a'.repeat(124), true], ['call_' + 'a'.repeat(128), true],
      ['lookup', false], ['call_', false], ['CALL_a', false], ['call_a.', false],
      ['call_' + 'a'.repeat(129), false]
    ]) {
      const doc = operatorIdControl(index, callId), pin = digest(doc);
      const row = diagnoseNative(doc, pin).cases.find(r => r.id === id);
      assert.deepEqual([row.qualified, row.reason], [valid, valid ? 'qualified' : 'call-not-bound']);
      assert.equal(inspectNative(doc, pin).qualified, Number(valid));
    }
  }
});

test('the call-ID suffix bound neither relaxes run IDs nor replaces citation and capture binding', () => {
  const callId = 'call_' + 'z'.repeat(128);
  const tooLong = operatorIdControl(0, callId, 'r'.repeat(129));
  assert.throws(() => inspectNative(tooLong, digest(tooLong)), /ATTEMPT_BINDING/);
  const doc = operatorIdControl(0, callId, 'r'.repeat(128));
  assert.throws(() => diagnoseNative(doc), /CAPTURE_BINDING/);
  assert.equal(diagnoseNative(doc, digest(doc)).qualified, 1);
  doc.attempts[0].trace.citations[0].callId = 'call_other';
  const report = diagnoseNative(doc, digest(doc));
  assert.equal(report.cases[0].reason, 'citation-not-bound');
  assert.ok(!JSON.stringify(report).includes(callId));
  assert.equal(inspectNative(fixture()).qualified, 3);
});
