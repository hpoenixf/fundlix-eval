// Scripted observations, not model captures or an alternative scoring system.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { digest, hash, plan as freezeTickets, suite, suiteSha256 } from '../../pilot/freeze.mjs';
import { parse } from '../../pilot/report.mjs';
import { evaluate } from '../../src/evaluate.mjs';
import { isMain } from '../../src/is-main.mjs';

export const fixture = JSON.parse(readFileSync(new URL('fixture.json', import.meta.url)));
const order = ['retrieval', 'context', 'arguments', 'execution', 'answer', 'judge'];
const special = ['clean', 'insufficient', 'not-run'];
const tickets = freezeTickets({
  id: 'first-deviation',
  agent: 'offline-harness',
  model: 'scripted-responder/v1',
  sourceType: 'synthetic-fixture',
  configSha256: digest('local-fixture-lookup@1')
}).tickets;

export function score(caseRecord, text) {
  // Same canonical parser and existing Eval scorer as the frozen pilot, without a new rubric.
  const parts = parse(text);
  const answer = parts
    ? parts.map((part, i) => ['value', 'basis', 'references'][i] + '=' + part).join('\n')
    : 'invalid-format';
  return evaluate(
    { schema: 'fundlix-eval-cases@1', cases: [caseRecord] },
    {
      schema: 'fundlix-eval-answers@1',
      answers: [
        {
          caseId: caseRecord.id,
          caseVersion: caseRecord.version,
          rubricVersion: caseRecord.rubric.version,
          status: 'completed',
          answer
        }
      ]
    }
  ).results[0].verdict;
}

function validate(plan) {
  assert.equal(plan.schema, 'fundlix-observable-trace-plan@1');
  assert.equal(plan.suiteSha256, suiteSha256);
  assert.deepEqual(plan.stages, order);
  assert.equal(plan.budget.realRequests, 0);
  assert.ok(plan.seed && plan.modelVersion && plan.toolSnapshot);
  const seen = new Set();
  for (const c of plan.cases) {
    assert.ok(!seen.has(c.caseId), 'case partitions overlap');
    seen.add(c.caseId);
    assert.ok(['development', 'holdout'].includes(c.split) && c.repeats.length > 0);
    const question = suite.book.cases.find((t) => t.id === c.caseId);
    assert.ok(
      question && score(question, c.answer) === 'pass',
      'authored control must meet the existing frozen rubric'
    );
    assert.ok(
      c.repeats.every((x) => order.includes(x) || special.includes(x)),
      'unknown synthetic injection'
    );
  }
  assert.deepEqual(new Set(plan.cases.map((c) => c.split)), new Set(['development', 'holdout']));
}

function pins(plan, c, repeat) {
  const ticket = tickets.find((t) => t.caseId === c.caseId);
  return {
    caseId: c.caseId,
    repeat,
    promptSha256: ticket.promptSha256,
    rubricSha256: ticket.rubricSha256,
    evidenceSha256: ticket.sourcesSha256,
    seed: plan.seed + ':' + c.caseId + ':' + repeat,
    modelVersion: plan.modelVersion,
    toolSnapshot: plan.toolSnapshot,
    budget: plan.budget
  };
}

export function simulate(plan, c, repeat, variant, swap = null) {
  assert.ok(['control', 'candidate'].includes(variant));
  assert.ok(Number.isInteger(repeat) && repeat >= 1 && repeat <= c.repeats.length);
  const identity = pins(plan, c, repeat);
  const runId = [c.caseId, variant, repeat, digest(identity).slice(0, 12)].join(':');
  const fault = variant === 'control' ? 'clean' : c.repeats[repeat - 1];
  const trace = {
    runId,
    variant,
    identity,
    synthetic: true,
    status: 'completed',
    events: [],
    rawAnswer: null,
    verdict: null,
    usage: { inputTokens: null, outputTokens: null, realRequests: 0 }
  };
  if (fault === 'not-run') return { ...trace, status: 'not-run' };
  const target = suite.evidence
    .find((t) => t.caseId === c.caseId)
    .sources.find((s) => s.id === c.reference);
  assert.ok(target, 'missing pinned source');
  const question = suite.book.cases.find((t) => t.id === c.caseId);
  const x = {};
  for (const step of order) {
    let value;
    switch (step) {
      case 'retrieval':
        value = fault === step ? [] : [{ id: target.id, textSha256: target.sha256 }];
        break;
      case 'context':
        value = fault === step ? [] : x.retrieval;
        break;
      case 'arguments':
        value = { sourceId: fault === step ? 'wrong-source' : (x.context[0]?.id ?? null) };
        break;
      case 'execution':
        value =
          fault === step
            ? { status: 'error' }
            : x.arguments.sourceId === target.id
              ? { status: 'ok', evidence: [{ id: target.id, textSha256: target.sha256 }] }
              : { status: 'no-evidence' };
        break;
      case 'answer':
        value =
          x.execution.status === 'ok'
            ? fault === step
              ? c.answer.replace(/[^|]*$/, ' wrong-source')
              : c.answer
            : 'ABSTAIN | no-evidence | none';
        break;
      case 'judge':
        value = fault === step ? 'fail' : score(question, x.answer);
        break;
    }
    // One immutable emitted value is replaced; later stages are genuinely re-executed from updated inputs.
    if (swap?.step === step) value = structuredClone(swap.value);
    x[step] = value;
    // Deliberately missing capture: the answer survives but the upstream path is unobservable.
    if (!(fault === 'insufficient' && step === 'context'))
      trace.events.push({ runId, step, value: structuredClone(value), sha256: digest(value) });
  }
  trace.rawAnswer = { text: x.answer, sha256: hash(x.answer) };
  trace.verdict = x.judge;
  return trace;
}

function checkTrace(t) {
  const observed = t.events.map((e) => e.step);
  assert.deepEqual(
    observed,
    order.filter((step) => observed.includes(step)),
    'unexpected, duplicate or reordered event'
  );
  for (const e of t.events) {
    assert.equal(e.runId, t.runId, 'event is from a different run');
    assert.equal(e.sha256, digest(e.value), 'event payload changed');
  }
  if (t.status === 'not-run') {
    assert.ok(
      !observed.length && t.rawAnswer === null && t.verdict === null,
      'not-run row has fabricated evidence'
    );
  } else {
    assert.equal(t.status, 'completed');
    assert.ok(t.rawAnswer && t.rawAnswer.sha256 === hash(t.rawAnswer.text), 'raw answer changed');
    const a = t.events.find((e) => e.step === 'answer'),
      j = t.events.find((e) => e.step === 'judge');
    if (a) assert.equal(a.value, t.rawAnswer.text, 'raw answer/event mismatch');
    if (j) assert.equal(j.value, t.verdict, 'verdict/event mismatch');
  }
}
export function firstDeviation(left, right) {
  checkTrace(left);
  checkTrace(right);
  assert.deepEqual(left.identity, right.identity, 'confounded pair: frozen identity differs');
  assert.ok(
    left.variant === 'control' && right.variant === 'candidate',
    'not a control/candidate pair'
  );
  if (left.status !== 'completed' || right.status !== 'completed')
    return { kind: 'not-run', step: null };
  for (const step of order) {
    const a = left.events.find((e) => e.step === step),
      b = right.events.find((e) => e.step === step);
    if (!a || !b)
      return { kind: 'insufficient', step, reason: 'missing observation; not a root cause' };
    if (!isDeepStrictEqual(a.value, b.value))
      return { kind: 'observed', step, control: evidenceRef(a), candidate: evidenceRef(b) };
  }
  return { kind: 'no-observed-deviation', step: null };
}
function evidenceRef(e) {
  return { runId: e.runId, step: e.step, sha256: e.sha256 };
}

export function replayOne(plan, c, repeat, left, original, step) {
  firstDeviation(left, original);
  if (
    !step ||
    left.status !== 'completed' ||
    original.status !== 'completed' ||
    original.events.length !== order.length
  )
    return { result: 'not-replayable', step: step ?? null };
  const snapshot = digest(original),
    control = left.events.find((e) => e.step === step);
  assert.deepEqual(
    pins(plan, c, repeat),
    original.identity,
    'replay identity does not match the original'
  );
  assert.equal(
    digest(simulate(plan, c, repeat, 'candidate')),
    snapshot,
    'the current fixture cannot reproduce this capture'
  );
  assert.ok(control, 'step not in the frozen control');
  const updated = simulate(plan, c, repeat, 'candidate', { step, value: control.value });
  const frozenVerdict = score(
    suite.book.cases.find((record) => record.id === c.caseId),
    updated.rawAnswer.text
  );
  assert.equal(digest(original), snapshot, 'source trace overwritten');
  return {
    step,
    result:
      original.verdict !== 'pass' && updated.verdict === 'pass' && frozenVerdict === 'pass'
        ? 'corrected'
        : 'not-corrected',
    before: original.verdict,
    after: updated.verdict,
    independentlyRescored: frozenVerdict,
    originalSha256: snapshot,
    replaySha256: digest(updated)
  };
}

function pairs(plan, split) {
  return plan.cases
    .filter((c) => c.split === split)
    .flatMap((c) =>
      c.repeats.map((_, i) => {
        const left = simulate(plan, c, i + 1, 'control'),
          right = simulate(plan, c, i + 1, 'candidate');
        const deviation = firstDeviation(left, right);
        return {
          caseId: c.caseId,
          repeat: i + 1,
          split,
          left,
          right,
          deviation,
          firstReplacement:
            deviation.kind === 'observed'
              ? replayOne(plan, c, i + 1, left, right, deviation.step)
              : {
                  result:
                    deviation.kind === 'no-observed-deviation'
                      ? 'not-applicable'
                      : 'not-replayable',
                  step: null
                }
        };
      })
    );
}

export function freezeCandidate(development) {
  assert.ok(
    development.length && development.every((r) => r.split === 'development'),
    'use development rows only'
  );
  const counts = order.map((step) => ({
    step,
    n: development.filter(
      (r) =>
        r.right.verdict === 'fail' && r.deviation.kind === 'observed' && r.deviation.step === step
    ).length
  }));
  const max = Math.max(...counts.map((v) => v.n));
  const step = max ? counts.find((v) => v.n === max).step : null;
  const trainingRows = development.map((r) => ({
    caseId: r.caseId,
    repeat: r.repeat,
    control: digest(r.left),
    candidate: digest(r.right)
  }));
  const policy = {
    rule: 'most-frequent-first-visible/v1; ties use frozen pipeline order',
    step,
    developmentSha256: digest(trainingRows)
  };
  return { ...policy, sha256: digest(policy) };
}

function summary(rows) {
  const verdict = (r, v) => r.right.verdict === v;
  const completed = rows.filter((r) => r.right.status === 'completed').length;
  return {
    plannedPairs: rows.length,
    completedCandidates: completed,
    controlPassed: rows.filter((r) => r.left.verdict === 'pass').length,
    pairedControlPassCandidateFail: rows.filter(
      (r) => r.left.verdict === 'pass' && r.right.verdict === 'fail'
    ).length,
    failed: rows.filter((r) => verdict(r, 'fail')).length,
    passed: rows.filter((r) => verdict(r, 'pass')).length,
    notRun: rows.length - completed,
    unknownTokenUsageAmongCompleted: rows.filter(
      (r) => r.right.status === 'completed' && r.right.usage.inputTokens === null
    ).length,
    unavailableAttribution: rows.filter((r) => r.deviation.kind === 'insufficient').length
  };
}

export function study(plan = fixture, { includeTraces = false } = {}) {
  validate(plan);
  const development = pairs(plan, 'development');
  const policy = freezeCandidate(development); // The selected intervention is fixed before any holdout rows are evaluated.
  const holdout = pairs(plan, 'holdout');
  const rows = [...development, ...holdout];
  const held = holdout.map((r) => ({
    caseId: r.caseId,
    repeat: r.repeat,
    before: r.right.verdict,
    trial:
      r.right.verdict === 'pass' && r.deviation.kind !== 'insufficient'
        ? { result: 'not-applicable', step: null }
        : replayOne(
            plan,
            plan.cases.find((c) => c.caseId === r.caseId),
            r.repeat,
            r.left,
            r.right,
            policy.step
          )
  }));
  const rollup = {};
  for (const c of plan.cases) rollup[c.caseId] = summary(rows.filter((r) => r.caseId === c.caseId));
  return {
    schema: 'fundlix-first-observable-deviation@1',
    synthetic: true,
    realRequests: 0,
    planSha256: digest(plan),
    suiteSha256,
    policy,
    heldOutIntervention: held,
    counts: summary(rows),
    byCase: rollup,
    pairs: rows.map((r) => ({
      caseId: r.caseId,
      repeat: r.repeat,
      split: r.split,
      control: r.left.verdict,
      candidate: r.right.verdict,
      controlTrace: digest(r.left),
      candidateTrace: digest(r.right),
      deviation: r.deviation,
      replacement: r.firstReplacement,
      ...(includeTraces ? { traces: [r.left, r.right] } : {})
    })),
    limits:
      'First observable divergence, not inferred cause. Results concern this synthetic script only; missing usage stays unknown.'
  };
}

if (isMain(import.meta)) {
  assert.ok(
    process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--traces'),
    'usage: node study.mjs [--traces]'
  );
  console.log(
    JSON.stringify(study(fixture, { includeTraces: process.argv[2] === '--traces' }), null, 2)
  );
}
