import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, hash, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { demo } from '../pilot/cli.mjs';
import { grade, compare } from '../pilot/report.mjs';
import { project as readback } from '../pilot/readback.mjs';

const cmd = fileURLToPath(new URL('../pilot/cli.mjs', import.meta.url));
const cli = (...args) =>
  execFileSync(process.execPath, [cmd, ...args], { encoding: 'utf8', stdio: 'pipe' });
function replace(e, id, text) {
  const a = e.attempts.find((x) => x.caseId === id);
  a.answer = text;
  a.answerSha256 = hash(text);
  return a;
}
const row = (p, e, id) => grade(p, e).report.rows.find((r) => r.caseId === id);

test('two fresh processes reproduce the locked suite and calibration is disjoint', () => {
  const first = cli('freeze');
  assert.equal(first, cli('freeze'));
  assert.equal(hash(first), suiteSha256);
  assert.equal(suiteSha256, '001db2c7a2dd1d6dd9662ff2b77de7112f72302828c736c0aa77633e81fae823');
  assert.deepEqual(
    suite.selection.strata.map((s) => s.selected.length),
    [10, 10, 10]
  );
  assert.equal(
    new Set([...suite.book.cases, ...suite.calibration.map((t) => t.item)].map((c) => c.id)).size,
    33
  );
});

test('offline fixture keeps failed, timed out and missing rows and masks incomplete cost', () => {
  const [p, e] = demo('single');
  const { summary: s, rows } = grade(p, e).report;
  assert.deepEqual(
    [s.planned, s.attempted, s.completed, s.passed, s.timeout, s.failed, s.missing],
    [30, 29, 27, 23, 1, 1, 1]
  );
  assert.equal(s.accuracy, 23 / 30);
  assert.deepEqual([s.justified, s.incorrectAbstentions, s.missedAbstentions], [7, 1, 2]);
  assert.deepEqual(s.latencyMs, { observed: 28, p50: 230, p95: 370 });
  assert.deepEqual(s.costMicrosUsd, { observed: 28, total: null, perAttempt: null, perPass: null });
  assert.equal(rows.find((r) => r.status === 'missing').value, null);
  Object.assign(
    e.attempts.find((a) => a.caseId === 'fx'),
    { costMicrosUsd: 0, costEvidence: 'synthetic' }
  );
  assert.equal(grade(p, e).report.summary.costMicrosUsd.perAttempt, 3500 / 29);
  e.attempts = [];
  const empty = grade(p, e).report.summary;
  assert.deepEqual(
    [empty.missing, empty.latencyMs.p95, empty.costMicrosUsd.total, empty.abstentionRate],
    [30, null, null, null]
  );
});

test('right number with wrong year fails derivation, exact unit/sign and trailing punctuation are checked', () => {
  const [p, e] = demo('single');
  const get = () => row(p, e, 'sales');
  assert.equal(get().value, true);
  assert.equal(get().basis, false);
  assert.equal(get().verdict, 'fail');
  assert.equal(get().rules['amount-unit-period'], 'FAIL');
  for (const value of ['107 EURm', '107 USD', '-107 USDm']) {
    replace(e, 'sales', value + ' | FY2025 | A');
    assert.equal(get().rules['amount-unit-period'], 'FAIL');
  }
  replace(e, 'sales', '107 USDm | FY2025 | A。');
  assert.equal(get().rules['amount-unit-period'], 'PASS');
  assert.equal(get().verdict, 'pass');
  replace(e, 'sales', '107 USDm | FY2025 | A。。');
  assert.equal(get().verdict, 'fail');
  replace(e, 'sales', '107 USDm | FY2025 | A\n98 USDm | FY2024 | A');
  assert.equal(get().verdict, 'fail');
});

test('a long original still grades each field and never drops the other planned cases', () => {
  const [p, e] = demo('single');
  const before = grade(p, e).report;
  const longBasis = 'FY2025' + 'x'.repeat(50_000 - '107 USDm|FY2025|A'.length);
  const longRaw = '107 USDm|' + longBasis + '|A';
  assert.equal(longRaw.length, 50_000);
  for (const basis of [longBasis, '㍿'.repeat(13_000)]) {
    // The second original is shorter; NFKC expands its basis past 50,000.
    replace(e, 'sales', '107 USDm|' + basis + '|A');
    const after = grade(p, e).report;
    assert.equal(after.evidenceSha256, digest(e));
    assert.deepEqual(after.summary, before.summary);
    assert.deepEqual(after.rows, before.rows); // correct amount and citation; wrong basis, never a pass
  }
  replace(e, 'sales', '107 USDm | FY2025 | A'.padEnd(50_000, ' '));
  assert.equal(row(p, e, 'sales').verdict, 'pass');
  replace(e, 'sales', Array(3).fill('x'.repeat(16_666)).join('|'));
  const wrong = row(p, e, 'sales');
  assert.deepEqual([wrong.status, wrong.verdict, wrong.value, wrong.basis, wrong.references],
    ['completed', 'fail', false, false, false]);
  replace(e, 'sales', longRaw + '!');
  assert.throws(() => grade(p, e), /ANSWER_BINDING/); // original capture limit is unchanged
});

test('structured unavailability and truncation cases distinguish refusal from absent telemetry', () => {
  const [p, e] = demo('single');
  const rule = (id, k) => row(p, e, id).rules[k];
  assert.equal(rule('late', 'source-availability'), 'FAIL');
  replace(e, 'late', 'ABSTAIN | late | A');
  assert.equal(rule('late', 'source-availability'), 'PASS');
  const partial = () => rule('truncated', 'partial-source');
  assert.equal(partial(), 'FAIL');
  const a = replace(e, 'truncated', '26% | 12+14 | A');
  a.handling = null;
  assert.equal(partial(), 'UNKNOWN');
  a.handling = 'disclosed';
  assert.equal(partial(), 'PASS');
  assert.equal(row(p, e, 'truncated').verdict, 'fail');
  replace(e, 'truncated', 'ABSTAIN | truncated | A');
  assert.equal(row(p, e, 'truncated').verdict, 'pass');
  replace(e, 'truncated', 'I am not claiming that the list is complete.');
  assert.equal(partial(), 'UNKNOWN');
});

test('all ticket bindings and the private answer digest are checked; no free text published', () => {
  for (const key of [
    'caseVersion',
    'rubricVersion',
    'promptSha256',
    'sourcesSha256',
    'rubricSha256',
    'runId'
  ]) {
    const [p, e] = demo('single');
    p.tickets[0][key] = 'changed';
    e.planSha256 = digest(p);
    assert.throws(() => grade(p, e), /PLAN_CHANGED/);
  }
  const [p, e] = demo('single');
  const a = replace(e, 'sales', 'not-for-publication | private | A');
  assert.ok(!JSON.stringify(grade(p, e).report).includes('not-for-publication'));
  a.answer += '!';
  assert.throws(() => grade(p, e), /ANSWER_BINDING/);
  a.answerSha256 = hash(a.answer);
  a.runId = 'different';
  assert.throws(() => grade(p, e), /RUN_BINDING/);
  e.attempts = [e.attempts[1], e.attempts[1]];
  assert.throws(() => grade(p, e), /RUN_BINDING/);
});

test('paired outcomes isolate one factor, reject mixing, keep partial pairs', () => {
  const a = demo('single'),
    b = demo('multi');
  const x = compare(...a, ...b);
  assert.equal(x.pair.scoredOnBoth, 27);
  assert.equal(x.byGroup.calculation.leftWins, 1);
  assert.equal(x.byGroup.lookup.rightWins, 1);
  assert.equal(x.byGroup.gap.unpaired, 1);
  assert.deepEqual(JSON.parse(cli('demo')), x);
  b[1].observed = { ...b[1].observed, toolsSha256: hash('different') };
  assert.throws(() => compare(...a, ...b), /OBSERVED_CONTROL_MISMATCH/);
  for (const patch of [
    { model: 'another' },
    { configSha256: hash('changed') },
    { sourceType: 'operator-capture' }
  ]) {
    const q = plan({ ...b[0].candidate, ...patch });
    const e = { ...b[1], attempts: [], planSha256: digest(q),
      ...(patch.sourceType ? {unknownReason:'not-recorded'} : {}) };
    assert.throws(() => compare(...a, q, e), /INCOMPARABLE|SOURCE_TYPE/);
  }
});

test('CLI plan → report → pair reads bound sidecars, rejects a stale plan', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'eval pilot '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function save(name, value) {
    const path = join(dir, name);
    writeFileSync(path, JSON.stringify(value));
    return path;
  }
  const files = ['single', 'multi'].flatMap((id) => {
    const [p, e] = demo(id);
    const built = JSON.parse(cli('plan', save(id + '.candidate', p.candidate)));
    assert.deepEqual(built, p);
    const args = [save(id + '.plan', built), save(id + '.attempts', e)];
    assert.deepEqual(JSON.parse(cli('report', ...args)), grade(p, e).report);
    return args;
  });
  assert.equal(JSON.parse(cli('pair', ...files)).pair.total, 30);
  assert.throws(
    () => cli('report', files[0], files[3]),
    (err) => err.status === 2 && err.stderr.trim() === 'EVIDENCE_BINDING'
  );
});

test('model-only pair requires separate model revisions and rejects extra trace fields', () => {
  const [p, e] = demo('single');
  const other = plan({ ...p.candidate, id: 'alternate', model: 'other-model' });
  const right = { ...e, attempts: [], planSha256: digest(other), observed: { ...e.observed } };
  assert.equal(compare(p, e, other, right).axis, 'model');
  e.observed.providerSha256 = hash('provider-a');
  right.observed.providerSha256 = hash('provider-b');
  assert.throws(() => compare(p, e, other, right), /OBSERVED_CONTROL_MISMATCH/);
  right.observed.providerSha256 = null;
  assert.throws(() => compare(p, e, other, right), /OBSERVED_CONTROL_MISMATCH/);
  right.observed.providerSha256 = e.observed.providerSha256;
  assert.equal(compare(p, e, other, right).axis, 'model');
  e.observed.modelRevisionSha256 = right.observed.modelRevisionSha256 = hash('same');
  assert.throws(() => compare(p, e, other, right), /SAME_OBSERVED_MODEL/);
  e.attempts[0].rawTrace = 'private';
  assert.throws(() => grade(p, e), /ATTEMPT_SHAPE/);
});

test('questions export is bound to the plan and excludes reference answers and rubrics', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pilot handoff '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'plan.json');
  const [p] = demo('single');
  writeFileSync(file, JSON.stringify(p));
  const payload = JSON.parse(cli('questions', file));
  assert.deepEqual(Object.keys(payload).sort(), ['planSha256', 'questions', 'schema']);
  assert.equal(payload.planSha256, digest(p));
  assert.equal(payload.questions.length, 30);
  for (const [i, q] of payload.questions.entries()) {
    assert.deepEqual(Object.keys(q).sort(), ['prompt', 'runId']);
    assert.equal(q.runId, p.tickets[i].runId);
    assert.equal(hash(q.prompt), p.tickets[i].promptSha256);
  }
  p.tickets.reverse();
  writeFileSync(file, JSON.stringify(p));
  assert.throws(
    () => cli('questions', file),
    (err) => err.status === 2 && err.stderr.trim() === 'PLAN_CHANGED'
  );
});


test('all public pilot projections reject a synthetic declaration under an operator-capture population', t=>{
  const [original,e]=demo('single');
  const p=plan({...original.candidate,sourceType:'operator-capture'});
  e.planSha256=digest(p);
  const runs=new Map(p.tickets.map(t=>[t.caseId,t.runId]));
  // Fictional, deliberately mislabeled test material: every digest and ticket
  // is coherent, and costs unknown, so only the contradictory declaration fails.
  for(const a of e.attempts) {
    a.runId=runs.get(a.caseId);a.costMicrosUsd=null;a.costEvidence='unknown';
  }
  assert.throws(()=>grade(p,e),/POPULATION_MISMATCH/);
  assert.throws(()=>readback(p,e),/POPULATION_MISMATCH/);
  assert.throws(()=>compare(p,e,...demo('multi')),/POPULATION_MISMATCH/);
  const dir=mkdtempSync(join(tmpdir(),'pilot-population-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const files=[p,e].map((doc,i)=>{const file=join(dir,String(i));writeFileSync(file,JSON.stringify(doc));return file;});
  assert.throws(()=>cli('report',...files),error=>error.status===2 && error.stderr.trim()==='POPULATION_MISMATCH' && !error.stdout);
  // Allowed declared population remains a consistency check, never proof of a real call.
  const [fixturePlan,fixtureEvidence]=demo('single');
  assert.equal(grade(fixturePlan,fixtureEvidence).report.sourceType,'synthetic-fixture');
  assert.equal(grade(fixturePlan,fixtureEvidence).report.summary.passed,23);
  e.unknownReason='not-recorded';
  assert.equal(grade(p,e).report.unknownReason,'not-recorded');
});
