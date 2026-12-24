// The CLI and browser ports produce the same frozen scope, score and export bytes.
import { evaluate, toMarkdown } from './evaluate.mjs';
import { selectionJson } from './selection-plan.mjs';

export function frozenPlan(book, selection, cases, selectionSha256) {
  return {book:{schema:book.schema,cases},scope:{selectionSha256,
    casebookSha256:selection.casebookSha256,selectedCases:cases.length,
    totalCases:book.cases.length,releaseEligible:false}};
}

export function scorePlan({book, scope}, answers) {
  const report = evaluate(book, answers);
  const receipt = scope ? { schema: 'fundlix-eval-frozen-result@1', scope, result: report } : report;
  const notice = scope ? `Frozen selection: ${scope.selectedCases} of ${scope.totalCases} casebook cases. Not a release qualification.` : '';
  const markdown = scope
    ? `# Frozen sample score\n\n${notice}\n\nSelection SHA-256: ${scope.selectionSha256}\n\nFull casebook SHA-256: ${scope.casebookSha256}\n\n${toMarkdown(report)}`
    : toMarkdown(report);
  return { report, receipt, notice, markdown };
}

// Portable matrix planning and pairing: both CLI and browser adapters verify
// the same frozen selection and hash canonical inputs before invoking these.
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const shape = (x, keys) => object(x) && Object.keys(x).length === keys.length &&
  keys.every(k => Object.hasOwn(x, k));
const slug = x => typeof x === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(x);
export function modelId(x) {
  if (typeof x !== 'string') return false;
  const [provider, ...parts] = x.split('/');
  const depth = ['openrouter', 'siliconflow', 'groq'].includes(provider) ? 2 : 1;
  return /^[a-z0-9][a-z0-9.-]{0,31}$/.test(provider) && parts.length >= 1 && parts.length <= depth &&
    parts.every(part => /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(part) &&
      !/^(?:auto|default|latest)$/i.test(part));
}
const compare = (x, y) => x < y ? -1 : x > y ? 1 : 0;
const require = (ok, code) => { if (!ok) throw Error(code); };

export function buildMatrixPlan(cases, selection, selectionSha256, config) {
  require(shape(config, ['schema', 'candidates']) && config.schema === 'fundlix-eval-matrix-config@1' &&
    Array.isArray(config.candidates) && config.candidates.length >= 2 && config.candidates.length <= 16,
  'INVALID_MATRIX_CONFIG');
  const ids = new Set(), combinations = new Set();
  const candidates = config.candidates.map(row => {
    require(shape(row, ['id', 'agent', 'model']) && slug(row.id) && slug(row.agent) && modelId(row.model),
      'INVALID_MATRIX_CANDIDATE');
    require(!ids.has(row.id), 'DUPLICATE_MATRIX_CANDIDATE');
    const key = JSON.stringify([row.agent, row.model]);
    require(!combinations.has(key), 'DUPLICATE_MATRIX_COMBINATION');
    ids.add(row.id);
    combinations.add(key);
    return { id: row.id, agent: row.agent, model: row.model, runPrefix: row.id };
  }).sort((a, b) => compare(a.id, b.id));

  const comparisons = [], excluded = [], paired = new Set();
  for (let i = 0; i < candidates.length; i++) {
    for (const b of candidates.slice(i + 1)) {
      const a = candidates[i];
      const endpoints = { left: a.id, right: b.id };
      if (a.agent !== b.agent && a.model !== b.model) {
        excluded.push({ ...endpoints, reason: 'agent-and-model-both-differ' });
      } else {
        comparisons.push({ ...endpoints, factor: a.agent === b.agent ? 'model' : 'agent' });
        paired.add(a.id);
        paired.add(b.id);
      }
    }
  }
  return {
    schema: 'fundlix-eval-matrix-plan@1', state: 'planned-only',
    selectionSha256,
    rubricVersion: selection.rubricVersion,
    caseIds: cases.map(c => c.id), candidates, comparisons, excluded,
    unpaired: candidates.filter(c => !paired.has(c.id)).map(c => c.id),
    plannedResultSlots: candidates.length * cases.length
  };
}

export function matrixMarkdown(plan) {
  return [
    '# Agent × model experiment plan', '',
    '**Planned only.** No Agent or model was run. The operator must verify actual model, context, and permissions before interpreting a score difference.', '',
    `Frozen questions: **${plan.caseIds.length}** · Declared candidates: **${plan.candidates.length}** · Planned answer slots: **${plan.plannedResultSlots}**`, '',
    `Selection: \`${plan.selectionSha256}\``, '',
    '## Candidates', '', '| Run prefix | Agent | Model |', '| --- | --- | --- |',
    ...plan.candidates.map(c => `| ${c.runPrefix} | ${c.agent} | ${c.model} |`), '',
    '## Planned single-factor comparisons', '', '| Left | Right | Changed factor |', '| --- | --- | --- |',
    ...(plan.comparisons.length ? plan.comparisons.map(c => `| ${c.left} | ${c.right} | ${c.factor} |`) : ['| — | — | None |']), '',
    '## Not eligible for single-factor comparison', '',
    ...(plan.excluded.length ? plan.excluded.map(c => `- ${c.left} ↔ ${c.right}: both Agent and model differ.`) : ['- None.']),
    ...(plan.unpaired.length ? ['', `Candidates with no eligible peer: ${plan.unpaired.join(', ')}.`] : []), ''
  ].join('\n');
}

const check = require;
const empty={schema:'fundlix-eval-answers@1',answers:[]};
const captureSchema='fundlix-agent-answers@1';
export function captureRecord(planSha256,id,sourceType,answers) {
  return {schema:captureSchema,planSha256,id,sourceType,answers};
}
export function prepareMatrixScore({plan,planSha256,selected},captures) {
  const byId = new Map(),inputs=[],digests=[];
  let sourceType = null;
  for (const c of captures) {
    check(
      c?.schema === captureSchema &&
        c.planSha256 === planSha256 &&
        plan.candidates.some((x) => x.id === c.id),
      'INVALID_CAPTURE_BINDING'
    );
    check(!byId.has(c.id), 'DUPLICATE_CAPTURE');
    check(
      ['synthetic-fixture', 'operator-capture'].includes(c.sourceType) &&
        (sourceType === null || c.sourceType === sourceType),
      'INVALID_SOURCE'
    );
    const { captureSha256, ...record } = c;
    const canonical=selectionJson(record);
    inputs.push(canonical);digests.push(captureSha256);
    sourceType = c.sourceType;
    byId.set(c.id, JSON.parse(canonical).answers);
  }
  // Both ports hash exactly these canonical records before applying the same
  // evaluator and paired denominator. Only these runtime adapters differ.
  return {inputs,finish(observed) {
    check(observed.length===digests.length && digests.every((digest,i)=>typeof digest==='string' &&
      /^[a-f0-9]{64}$/.test(digest) && digest===observed[i]),'CAPTURE_CHANGED');
    for(const answers of byId.values())check(answers?.schema===empty.schema,'INVALID_ANSWERS');
    return matrixResult(plan,planSha256,selected,byId,sourceType);
  }};
}

function matrixResult(plan,planSha256,selected,byId,sourceType) {
  const candidates = plan.candidates.map(({ id, agent, model }) => {
    const { summary, results } = evaluate(selected, byId.get(id) ?? empty);
    const rows = results.map(({ caseId, status, verdict }) => ({ caseId, status, verdict }));
    const execution = { completed: 0, failed: 0, pending: 0, missing: 0 };
    for (const { status } of rows) execution[status]++;
    const scored=summary.total-summary.unscored;
    return {
      id,
      agent,
      model,
      summary,
      rows,
      strictRate: summary.pass / summary.total,
      observedPassRate: scored ? summary.pass / scored : null,
      execution,
      retrieved: execution.completed
    };
  });
  const scores = new Map(candidates.map((c) => [c.id, c.rows]));
  const pairs = plan.comparisons.map(({ left, right, factor }) => {
    const totals = { leftWins: 0, rightWins: 0, bothPass: 0, neitherPass: 0, unpaired: 0 };
    for (const [i, a] of scores.get(left).entries()) {
      const b = scores.get(right)[i];
      check(a.caseId === b.caseId, 'CASE_MISMATCH');
      if (a.verdict === 'unscored' || b.verdict === 'unscored') totals.unpaired++;
      else if (a.verdict === 'pass') totals[b.verdict === 'pass' ? 'bothPass' : 'leftWins']++;
      else totals[b.verdict === 'pass' ? 'rightWins' : 'neitherPass']++;
    }
    return { left, right, factor, ...totals };
  });
  return {
    schema: 'fundlix-agent-comparison@1',
    planSha256,
    sourceType,
    candidateIdentity: 'declared',
    plannedResultSlots: plan.plannedResultSlots,
    candidates,
    pairs,
    excluded: plan.excluded,
    unpaired: plan.unpaired
  };
}
