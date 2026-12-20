import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { compareRouteDifferences, diagnoseRoutes, freezeRoutes } from '../analysis/routes.mjs';
import { digest, hash, suite } from '../pilot/freeze.mjs';

function evidence(third = true) {
  const controls = Object.fromEntries(['harnessSha256', 'systemPromptSha256', 'toolsSha256',
    'decodingSha256', 'limitsSha256'].map(key => [key, hash('same-fixture-' + key)]));
  const roles = ['claude', 'gpt', 'deepseek'];
  const routes = Object.fromEntries(roles.map(role => [role, { provider: 'fixture-' + role,
    revision: role + '-synthetic-v1' }]));
  if (!third) routes.claude = null;
  const frozen = freezeRoutes({ schema: 'fundlix-route-config@1', population: 'synthetic-fixture',
    studyId: 'synthetic-differences', controls, routes });
  const captures = { schema: 'fundlix-route-evidence@1', planSha256: digest(frozen),
    evidence: Object.fromEntries(roles.map(role => {
      const plan = frozen.plans[role];
      if (!plan) return [role, null];
      const { systemPromptSha256, toolsSha256, decodingSha256 } = controls;
      const attempts = plan.tickets.map(({ caseId, runId }, i) => {
        const [value, basis, ref] = suite.book.cases[i].rubric.criteria
          .map(({ acceptedLines: [line] }) => line.slice(line.indexOf('=') + 1));
        const wrong = (role === 'gpt' && i < 10) || (role === 'deepseek' && i >= 10 && i < 20);
        const answer = [value, wrong ? 'synthetic-bad-basis' : basis, ref].join(' | ');
        return { caseId, runId, status: 'completed', answer, answerSha256: hash(answer),
          latencyMs: null, costMicrosUsd: null, costEvidence: 'unknown', handling: null };
      });
      return [role, { schema: 'fundlix-pilot-evidence@1', planSha256: digest(plan),
        observed: { providerSha256: hash(routes[role].provider), modelRevisionSha256: hash(routes[role].revision),
          systemPromptSha256, toolsSha256, decodingSha256 }, unknownReason: null, attempts }];
    })) };
  return [frozen, captures];
}
const direct = out => out.pairs.find(p => p.left === 'gpt' && p.right === 'deepseek');
const noFlags = { value: null, basis: null, references: null };

test('20/30 on both routes still shows 20 directional differences in frozen order', () => {
  const [p, e] = evidence();
  const result = compareRouteDifferences(p, e), pair = direct(result);
  assert.equal(result.schema, 'fundlix-route-differences@1');
  assert.equal(result.population, 'synthetic-fixture');
  assert.deepEqual(result.declaredOnly, ['harnessSha256', 'limitsSha256']);
  assert.deepEqual(pair.rows.map(row => row.caseId), p.order.map(row => row.caseId));
  assert.deepEqual(pair.rows.map(row => row.group), suite.evidence.map(row => row.group));
  assert.deepEqual(pair.stats, direct(diagnoseRoutes(p, e)).stats);
  for (const [key, expected] of [['leftWins',10],['rightWins',10],['bothPass',10],['bothFail',0]]) {
    assert.equal(pair.rows.filter(row => row.outcome === key).length, expected);
    assert.equal(pair.stats[key], expected);
  }
  assert.equal(pair.stats.left.passed, 20);
  assert.equal(pair.stats.right.passed, 20);
  assert.equal(pair.rows[0].caseId, 'sales');
  assert.deepEqual(pair.rows[0].differences, { value: false, basis: true, references: false });
  assert.equal(pair.rows[0].left.verdict, 'fail');
  assert.equal(pair.rows[0].right.verdict, 'pass');
  assert.doesNotMatch(JSON.stringify(result), /synthetic-bad-basis|107 USDm|prompt|runId|answerSha256/);
  assert.deepEqual(compareRouteDifferences(p, e), result);
});

test('timeout and missing preserve row positions, with null scores and no invented comparison', () => {
  const [p, e] = evidence();
  Object.assign(e.evidence.gpt.attempts[0], { status: 'timeout', answer: null, answerSha256: null });
  e.evidence.gpt.attempts.splice(1, 1);
  const pair = direct(compareRouteDifferences(p, e));
  assert.equal(pair.unpaired, 2);
  assert.deepEqual(pair.rows.slice(0,2).map(row => [row.left.status,row.left.verdict,row.outcome]), [
    ['timeout','unscored','unpaired'], ['missing','unscored','unpaired']
  ]);
  for (const row of pair.rows.slice(0,2)) {
    assert.deepEqual(row.differences, noFlags);
    assert.deepEqual({ value:row.left.value,basis:row.left.basis,references:row.left.references }, noFlags);
  }
});

test('mismatch only suppresses the affected pairs, separately from no capture or no route', () => {
  const [p, e] = evidence();
  const before = direct(compareRouteDifferences(p, e));
  e.evidence.claude.observed.modelRevisionSha256 = hash('wrong version');
  const after = compareRouteDifferences(p, e);
  assert.deepEqual(direct(after), before);
  for (const pair of after.pairs.filter(pair => pair.left === 'claude')) {
    assert.equal(pair.leftRouteStatus, 'INCOMPARABLE');
    assert.equal(pair.rows.length, 30);
    assert.equal(pair.stats, null);
    assert.equal(pair.unpaired, 30);
    assert.ok(pair.rows.every(row => row.outcome === 'incomparable' && row.left.verdict === null));
    assert.ok(pair.rows.every(row => Object.values(row.differences).every(x => x === null)));
  }
  e.evidence.claude.observed.modelRevisionSha256 = null;
  e.evidence.claude.unknownReason = 'not-recorded';
  assert.equal(compareRouteDifferences(p,e).pairs[0].leftRouteStatus, 'UNVERIFIED');
  e.evidence.claude = null;
  const absent = compareRouteDifferences(p, e).pairs[0];
  assert.equal(absent.leftRouteStatus, 'NO_CAPTURE');
  assert.equal(absent.rows[0].outcome, 'unpaired');
  assert.equal(absent.rows[0].left.verdict, null);
  const [p2, e2] = evidence(false);
  assert.equal(compareRouteDifferences(p2, e2).pairs[0].leftRouteStatus, 'NO_ROUTE');
});

test('reject duplicate, wrong and reordered tickets, including in incomparable routes', () => {
  for (const corrupt of [
    e => e.evidence.claude.attempts.push(e.evidence.claude.attempts[0]),
    e => { e.evidence.claude.attempts[0].runId = e.evidence.claude.attempts[1].runId; },
    e => { e.evidence.claude = e.evidence.gpt; }
  ]) {
    const [p,e] = evidence();
    e.evidence.claude.observed.modelRevisionSha256 = hash('different');
    corrupt(e);
    assert.throws(() => compareRouteDifferences(p,e), /RUN_BINDING|EVIDENCE_BINDING/);
  }
  const [p,e] = evidence();
  p.order.reverse();
  assert.throws(() => compareRouteDifferences(p,e), /CHANGED_PROTOCOL/);
});

test('source CLI returns the same structural result offline', async t => {
  const dir = await mkdtemp(join(tmpdir(),'fundlix-route-differences-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const [plan, captures] = evidence(), p = join(dir,'plan.json'), e = join(dir,'capture.json');
  await writeFile(p, JSON.stringify(plan));
  await writeFile(e, JSON.stringify(captures));
  const script = fileURLToPath(new URL('../analysis/routes.mjs', import.meta.url));
  const out = execFileSync(process.execPath, [script,'differences',p,e], {encoding:'utf8'});
  assert.deepEqual(JSON.parse(out), compareRouteDifferences(plan, captures));
});
