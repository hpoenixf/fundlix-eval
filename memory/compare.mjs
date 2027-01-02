import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { check, digest, hash, hex } from '../src/evidence-identity.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

const bytes = readFileSync(new URL('./fiction.json', import.meta.url));
export const suiteSha256 = hash(bytes);
check(
  suiteSha256 === '5d63858c69fe8137d543f3e7956b1f45252db524445f70331627250d3a691046',
  'FICTION_CHANGED'
);
const { facts, questions } = JSON.parse(bytes);
const records = new Map(
  facts.map(([id, owner, field, from, to, value]) => [id, { id, owner, field, from, to, value }])
);
const byValue = new Map([...records.values()].map(f => [f.value, f]));
check(byValue.size === records.size && !byValue.has('ABSTAIN'), 'AMBIGUOUS_VALUE');
export const answerRevision = value => byValue.get(value)?.id ?? null;
const modes = ['off', 'on'];
const controls = {
  model: 'scripted-v1',
  provider: 'fictional',
  tools: [],
  budget: 'no dispatch',
  decoding: 'none'
};
const active = (fact, day) => fact.from <= day && (!fact.to || day < fact.to);
const tasks = questions.map(([id, owner, field, day, question]) => {
  const matching = [...records.values()].filter(
    (f) => f.owner === owner && f.field === field && active(f, day)
  );
  check(matching.length <= 1, 'AMBIGUOUS_FIXTURE');
  return { id, owner, field, day, question, expected: matching[0] ?? null };
});
const plan = (mode) => ({
  schema: 'fundlix-memory-plan@1',
  population: 'synthetic-fixture',
  mode,
  suiteSha256,
  controls,
  tickets: tasks.map(({ id, owner, field, day, question }) => ({
    id,
    questionSha256: digest({ owner, field, day, question })
  }))
});
const integer = (n) => n === null || (Number.isSafeInteger(n) && n >= 0);
const ratio = (hits, of) => ({ hits, of, rate: of ? hits / of : null });
const exact = (x, keys) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));

export function example() {
  const script = {
    before: [['a1'], 'AA'],
    correction: [['a2'], 'AA'],
    superseded: [['a4'], 'table'],
    scoped: [['a5'], 'blue'],
    expired: [['a5'], 'ABSTAIN'],
    ambiguous: [[], 'ABSTAIN'],
    absent: [[], 'ABSTAIN'],
    isolation: [['a2', 'b1'], 'AB'],
    future: [['a6'], 'AC'],
    changed: [['a6'], 'AC']
  };
  return Object.fromEntries(
    modes.map((mode) => [
      mode,
      {
        planSha256: digest(plan(mode)),
        observations: tasks.map(({ id }) => {
          const [retrieved, answer] = mode === 'off' ? [[], 'ABSTAIN'] : script[id];
          return { id, retrieved, answer, latencyMs: null, costMicrosUsd: null };
        })
      }
    ])
  );
}

function score(mode, input) {
  check(
    exact(input, ['planSha256', 'observations']) &&
      input.planSha256 === digest(plan(mode)) &&
      Array.isArray(input.observations),
    'PLAN_BINDING'
  );
  return { planSha256: input.planSha256, inputSha256: digest(input),
    ...summarize(mode, input.observations) };
}

function summarize(mode, items, captured = false) {
  const observations = new Map();
  for (const row of items) {
    check(
      exact(row, ['id', 'retrieved', 'answer', 'latencyMs', 'costMicrosUsd']) &&
        tasks.some((t) => t.id === row.id) &&
        !observations.has(row.id) &&
        integer(row.latencyMs) &&
        integer(row.costMicrosUsd),
      'OBSERVATION'
    );
    check(
      row.retrieved === null ||
        (Array.isArray(row.retrieved) &&
          row.retrieved.every((k) => records.has(k)) &&
          new Set(row.retrieved).size === row.retrieved.length),
      'RETRIEVAL'
    );
    check(
      row.answer === null ||
        row.answer === 'ABSTAIN' ||
        (captured && typeof row.answer === 'string' && row.answer.isWellFormed()) ||
        byValue.has(row.answer),
      'ANSWER'
    );
    observations.set(row.id, row);
  }
  const rows = tasks.map(({ id, owner, day, expected }) => {
    const obs = observations.get(id);
    const recalled = obs?.retrieved?.map((k) => records.get(k)) ?? null;
    const value = obs?.answer ?? null;
    const used = byValue.get(value);
    const classified = !!used || value === 'ABSTAIN';
    const mismatch = (f) => f.owner !== owner;
    // A fact's validity window is independent of relevance and ownership.
    const stale = (f) => f.to !== null && f.to <= day;
    const future = (f) => f.from > day;
    const correct = value !== null && value === (expected?.value ?? 'ABSTAIN');
    const hit = expected && recalled ? recalled.includes(expected) : null;
    return {
      id,
      needsMemory: !!expected,
      observed: !!obs,
      knownRetrieval: recalled !== null,
      answered: value !== null,
      hit,
      correct,
      abstained: value === null ? null : value === 'ABSTAIN',
      correctWithRecall: expected && recalled && value !== null ? hit && correct : null,
      inappropriateRetrieval: recalled
        ? recalled.some((f) => mode === 'off' || f !== expected)
        : null,
      staleRetrieval: recalled?.some(stale) ?? null,
      futureRetrieval: recalled?.some(future) ?? null,
      foreignRetrieval: recalled?.some(mismatch) ?? null,
      staleAnswer: !classified ? null : !!used && stale(used),
      futureAnswer: !classified ? null : !!used && future(used),
      foreignAnswer: !classified ? null : !!used && mismatch(used),
      latencyMs: obs?.latencyMs ?? null,
      costMicrosUsd: obs?.costMicrosUsd ?? null
    };
  });
  const subset = (f) => rows.filter(f);
  const measure = (arr, key) => ratio(arr.filter((r) => r[key]).length, arr.length);
  const need = subset((r) => r.needsMemory),
    gaps = subset((r) => !r.needsMemory);
  const retrieved = subset((r) => r.knownRetrieval),
    answered = subset((r) => r.answered),
    classified = answered.filter(r => r.foreignAnswer !== null);
  const ms = rows
    .map((r) => r.latencyMs)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const costs = rows.map((r) => r.costMicrosUsd).filter(Number.isInteger);
  const sum = costs.reduce((a, b) => a + b, 0);
  check(Number.isSafeInteger(sum), 'COST_OVERFLOW');
  return {
    rows,
    summary: {
      planned: rows.length,
      observed: observations.size,
      answered: answered.length,
      knownRetrieval: retrieved.length,
      accuracy: measure(rows, 'correct'),
      recall: measure(need, 'hit'),
      correctWithRecall: measure(need, 'correctWithRecall'),
      justifiedAbstention: measure(gaps, 'correct'),
      inappropriateRetrieval: measure(retrieved, 'inappropriateRetrieval'),
      retrievalWithoutNeed: measure(
        gaps.filter((r) => r.knownRetrieval),
        'inappropriateRetrieval'
      ),
      staleAnswer: measure(classified, 'staleAnswer'),
      futureAnswer: measure(classified, 'futureAnswer'),
      foreignAnswer: measure(classified, 'foreignAnswer'),
      foreignRetrieval: measure(retrieved, 'foreignRetrieval'),
      latencyMs: {
        observed: ms.length,
        p50: ms[Math.ceil(0.5 * ms.length) - 1] ?? null,
        p95: ms[Math.ceil(0.95 * ms.length) - 1] ?? null
      },
      costMicrosUsd: { observed: costs.length, total: costs.length === rows.length ? sum : null }
    }
  };
}

// The fixture transport observes retrieval only. Never supply simulated replies
// for these rows, or treat zero observed answers as a measured accuracy of zero.
export function retrievalReport(capture) {
  check(
    exact(capture, ['schema', 'revision', 'suiteSha256', 'modelCalls', 'semanticQuality', 'rows']) &&
      capture.schema === 'fundlix-memory-runtime-fixture@1' &&
      capture.revision === 'f6f07c0ade981c93786b214d6100e4269978ffd7' &&
      capture.suiteSha256 === suiteSha256 && capture.modelCalls === 0 &&
      capture.semanticQuality === 'unmeasured' && Array.isArray(capture.rows),
    'RUNTIME_BINDING'
  );
  for (const r of capture.rows) {
    const t = tasks.find(x => x.id === r?.id);
    check(t && exact(r, ['id', 'expected', 'ownerSelected', 'off', 'on']) &&
      r.ownerSelected === (t.owner !== null) &&
      digest(r.expected) === digest(t.expected ? [t.expected.id] : []), 'RUNTIME_TASK');
  }
  const report = {
    schema: 'fundlix-memory-retrieval@1', suiteSha256, revision: capture.revision,
    population: 'runtime-fixture', captureSha256: digest(capture),
    modelCalls: 0, semanticQuality: 'unmeasured'
  };
  for (const mode of modes) {
    const { rows, summary } = summarize(mode, capture.rows.map(r => ({
      id: r.id, retrieved: r[mode], answer: null, latencyMs: null, costMicrosUsd: null
    })));
    const { planned, knownRetrieval, recall, inappropriateRetrieval, retrievalWithoutNeed,
      foreignRetrieval } = summary;
    const observed = rows.filter(r => r.knownRetrieval);
    const recallCoverage = { observed: observed.filter(r => r.needsMemory).length, planned: recall.of };
    report[mode] = {
      planned, knownRetrieval, recallCoverage, recall: recallCoverage.observed ? recall : null,
      inappropriateRetrieval, retrievalWithoutNeed, foreignRetrieval,
      staleRetrieval: ratio(observed.filter(r => r.staleRetrieval).length, observed.length),
      futureRetrieval: ratio(observed.filter(r => r.futureRetrieval).length, observed.length),
      answered: 0, accuracy: null, correctWithRecall: null, justifiedAbstention: null,
      latencyMs: null, costMicrosUsd: null,
      rows: rows.map(({ id, needsMemory, knownRetrieval, hit, inappropriateRetrieval,
        staleRetrieval, futureRetrieval, foreignRetrieval }) => ({
        id, needsMemory, knownRetrieval, hit, inappropriateRetrieval, staleRetrieval,
        futureRetrieval, foreignRetrieval, correctWithRecall: null
      }))
    };
  }
  return report;
}

export function compare(input) {
  check(exact(input, modes), 'INVALID_PAIR');
  const off = score('off', input.off),
    on = score('on', input.on);
  return {
    schema: 'fundlix-memory-pair@1', population: 'synthetic-fixture', suiteSha256,
    controls: structuredClone(controls), off, on, tally: pairedCounts(off, on)
  };
}

function pairOutcome(a, b) {
  if (!a.answered || !b.answered) return 'unpaired';
  return a.correct === b.correct ? 'ties' : a.correct ? 'offWins' : 'onWins';
}

function pairedCounts(off, on) {
  const tally = { offWins: 0, onWins: 0, ties: 0, unpaired: 0 };
  off.rows.forEach((a, i) => tally[pairOutcome(a, on.rows[i])]++);
  return tally;
}

// Sensitivity view only. Keep the full raw tally and do not select on ON recall or accuracy.
function pairedRetrievalAudit(off, on) {
  const eligibleTally = { offWins: 0, onWins: 0, ties: 0 };
  const counts = { eligible: 0, unpaired: 0, offRetrieved: 0, retrievalUnknown: 0 };
  const rows = off.rows.map((a, i) => {
    const b = on.rows[i], outcome = pairOutcome(a, b);
    let status;
    if (outcome === 'unpaired') { status = 'unpaired'; counts.unpaired++; }
    else if (a.inappropriateRetrieval === true) { status = 'off-retrieved'; counts.offRetrieved++; }
    else if (!a.knownRetrieval || !b.knownRetrieval) { status = 'retrieval-unknown'; counts.retrievalUnknown++; }
    else { status = 'eligible'; counts.eligible++; eligibleTally[outcome]++; }
    return { id: a.id, status };
  });
  return { planned: rows.length, ...counts, eligibleTally, rows };
}

// Compare like with like: never subtract independent medians or fill a missing bill.
function pairedResources(off, on) {
  const right = new Map(on.rows.map(row => [row.id, row]));
  const latency = [], cost = [];
  let completedPairs = 0;
  for (const a of off.rows) {
    const b = right.get(a.id);
    if (a.status !== 'completed' || b?.status !== 'completed') continue;
    completedPairs++;
    if (a.latencyMs !== null && b.latencyMs !== null) latency.push(b.latencyMs - a.latencyMs);
    if (a.costMicrosUsd !== null && b.costMicrosUsd !== null) cost.push(b.costMicrosUsd - a.costMicrosUsd);
  }
  latency.sort((a,b) => a - b);
  return {
    direction: 'on-minus-off', planned: off.rows.length, completedPairs,
    latencyMs: { observedPairs: latency.length, p50Delta: latency[Math.ceil(latency.length / 2) - 1] ?? null },
    costMicrosUsd: { observedPairs: cost.length, sumDelta: cost.length ? cost.reduce((a,b) => a + b, 0) : null }
  };
}

export function freezeCapture(config) {
  const fields = ['modelRevisionSha256', 'providerSha256', 'toolsSha256', 'budgetSha256',
    'decodingSha256', 'systemPromptSha256', 'harnessSha256'];
  check(exact(config, ['schema', 'studyId', 'population', 'controls']) &&
    config.schema === 'fundlix-memory-config@1' &&
    ['synthetic-fixture', 'operator-capture'].includes(config.population) &&
    typeof config.studyId === 'string' && /^[a-z0-9-]{1,48}$/.test(config.studyId) &&
    exact(config.controls, fields) && Object.values(config.controls).every(hex), 'MEMORY_CONFIG');
  const prefix = digest({ config, suiteSha256 }).slice(0, 24);
  const tickets = [...tasks].sort((a, b) => a.day.localeCompare(b.day)).flatMap(
    ({ id, day, owner, question }, i) => {
      const prompt = question + ' Return only the exact stored value or ABSTAIN.';
      return (i % 2 ? ['on', 'off'] : modes).map(mode => ({
        id, day, owner, mode, prompt, promptSha256: hash(prompt),
        runId: 'memory-' + prefix + '-' + id + '-' + mode
      }));
    }
  );
  return { schema: 'fundlix-memory-capture-plan@1', suiteSha256,
    config: structuredClone(config), tickets };
}

export function gradeCapture(frozen, evidence) {
  check(digest(frozen) === digest(freezeCapture(frozen.config)), 'MEMORY_PLAN');
  check(exact(evidence, ['schema', 'planSha256', 'attempts']) &&
    evidence.schema === 'fundlix-memory-capture@1' && evidence.planSha256 === digest(frozen) &&
    Array.isArray(evidence.attempts), 'MEMORY_BINDING');
  const byRun = new Map();
  for (const a of evidence.attempts) {
    const t = frozen.tickets.find(t => t.runId === a.runId);
    check(exact(a, ['runId', 'mode', 'owner', 'day', 'promptSha256', 'controls', 'status', 'retrieved',
      'answer', 'answerSha256', 'latencyMs', 'costMicrosUsd']) &&
      t && !byRun.has(a.runId) && a.mode === t.mode && a.owner === t.owner &&
      a.day === t.day && a.promptSha256 === t.promptSha256 &&
      digest(a.controls) === digest(frozen.config.controls), 'MEMORY_RUN');
    check(a.status === 'completed'
      ? typeof a.answer === 'string' && a.answer.trim() && hash(a.answer) === a.answerSha256
      : ['failed', 'timeout'].includes(a.status) && a.answer === null && a.answerSha256 === null,
    'MEMORY_ANSWER');
    byRun.set(a.runId, a);
  }
  function arm(mode) {
    const attempts = new Map(frozen.tickets.filter(t => t.mode === mode)
      .map(t => [t.id, byRun.get(t.runId)]));
    const observations = [];
    for (const [id, a] of attempts) {
      if (!a) continue;
      const { retrieved, answer, latencyMs, costMicrosUsd } = a;
      observations.push({ id, retrieved, answer, latencyMs, costMicrosUsd });
    }
    const { rows, summary } = summarize(mode, observations, true);
    for (const r of rows) r.status = attempts.get(r.id)?.status ?? 'missing';
    summary.unclassified = rows.filter(r => r.answered && r.foreignAnswer === null).length;
    if (!summary.answered) summary.accuracy = null;
    if (!rows.some(r => !r.needsMemory && r.answered)) summary.justifiedAbstention = null;
    if (!rows.some(r => r.correctWithRecall !== null)) summary.correctWithRecall = null;
    if (!rows.some(r => r.hit !== null)) summary.recall = null;
    for (const r of rows) if (!r.answered) r.correct = null;
    return { rows, summary };
  }
  const off = arm('off'), on = arm('on');
  return { schema: 'fundlix-memory-capture-report@1', population: frozen.config.population,
    suiteSha256, planSha256: digest(frozen), evidenceSha256: digest(evidence),
    off, on, tally: pairedCounts(off, on), pairedResources: pairedResources(off, on),
    pairedRetrievalAudit: pairedRetrievalAudit(off, on) };
}

if (isMain(import.meta)) {
  try {
    const [command, ...paths] = process.argv.slice(2);
    const commands = new Map([
      ['demo', () => compare(example())], ['example', example], ['compare', compare], ['retrieval', retrievalReport],
      ['freeze', freezeCapture], ['grade', gradeCapture]
    ]);
    const run = commands.get(command);
    check(run && paths.length === run.length, 'USAGE');
    const docs = await Promise.all(paths.map(async p => (await readJson(p)).doc));
    process.stdout.write(selectionJson(run(...docs)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_MEMORY_INPUT');
    process.exitCode = 2;
  }
}
