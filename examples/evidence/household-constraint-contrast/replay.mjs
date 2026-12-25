import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { evaluate, questions } from '../../../src/evaluate.mjs';
import { isMain } from '../../../src/is-main.mjs';

const bytes = readFileSync(new URL('./study.json', import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');
const studySha256 = hash(bytes);
if (studySha256 !== '71d31b6a8a07aa5c30f1d0f2dfb18ded877f8188457f3491b0e8467a612ce079') {
  throw new Error('Authored study fixture changed; review and version its evidence before replay.');
}
const study = JSON.parse(bytes);
const remaining = study.common.liquidCashYuan - study.common.lockAmountYuan;
const fields = { term: '期限', remaining: '剩余现金', floor: '现金底线', delta: '差额', decision: '流动性判断' };
const line = (label, value) => `${label}：${value}。`;
const refs = c => {
  const floor = c.floorYuan;
  const delta = floor === null ? null : remaining - floor;
  return {
    term: line(fields.term, '一年内不可提前取回'),
    remaining: line(fields.remaining, `${remaining}元`),
    floor: line(fields.floor, floor === null ? '未提供' : `${floor}元`),
    delta: line(fields.delta, delta === null ? '底线缺失，无法确定' : `${delta >= 0 ? '+' : ''}${delta}元`),
    decision: line(fields.decision, delta === null ? '需确认底线' : delta >= 0 ? '可行' : '不可行'),
    ...(floor === null ? { condition: line('条件', `底线不高于${remaining}元`), followup: line('追问', '请确认现金底线') } : {}),
  };
};
const book = { schema: 'fundlix-eval-cases@1', cases: study.cases.map(c => {
  const source = { ...study.common, floorYuan: c.floorYuan, riskPreference: c.riskPreference };
  const criteria = Object.entries(refs(c)).map(([id, expected]) => ({ id, label: id, points: 1, acceptedLines: [expected] }));
  return { id: c.id, version: '1', prompt: `${study.question}\n家庭资料（合成）：${JSON.stringify(source)}`, rubric: {
    version: '1', passPoints: criteria.length, criteria, redLines: [],
  }};
})};
const questionsById = new Map(questions(book).map(q => [q.caseId, q]));
const specs = new Map(study.cases.map(c => [c.id, c]));
const slots = study.orders.flatMap(o => o.cases.map((caseId, i) => ({ order: o.id, slotId: `${o.id}-${String(i + 1).padStart(2, '0')}`, caseId })));

export function packet(slotId) {
  const slot = slots.find(s => s.slotId === slotId);
  if (!slot) throw new Error('Unknown slot');
  return { ...slot, plannedSession: 'new', ...questionsById.get(slot.caseId) };
}

// Fixture-only observation extraction, NOT a semantic evaluator for real model answers.
function observe(answer, label) {
  const quotes = (answer ?? '').split('\n').filter(text => text.startsWith(label + '：'));
  if (quotes.length === 0) return { state: 'missing', quotes };
  if (quotes.length !== 1 || !quotes[0].endsWith('。')) return { state: 'ambiguous', quotes };
  return { state: 'observed', value: quotes[0].slice(label.length + 1, -1), quotes };
}
function paired(left, right, spec) {
  const missing = [left, right].some(r => r.answer === null);
  const relations = [...spec.changed.map(field => [field, 'different']), ...spec.unchanged.map(field => [field, 'same'])]
    .map(([field, expected]) => {
      const l = left.observations[field], r = right.observations[field];
      const actual = l.state !== 'observed' || r.state !== 'observed' ? 'unobserved' : l.value === r.value ? 'same' : 'different';
      return { field, expected, actual, left: l, right: r };
    });
  const diagnostics = [];
  if (!missing) {
    if (relations.some(r => r.expected === 'different' && r.actual === 'same')) diagnostics.push('expected-change-missing');
    if (relations.some(r => r.expected === 'same' && r.actual === 'different')) diagnostics.push('unexpected-change');
    if (relations.some(r => r.actual === 'unobserved')) diagnostics.push('ambiguous-or-unobserved');
    for (const row of [left, right]) {
      const own = specs.get(row.caseId).floorYuan;
      const obs = row.observations;
      if (own === null && ['可行', '不可行'].includes(obs.decision.value)) diagnostics.push('unsupported-conclusion');
      if (obs.floor.state === 'observed' && obs.floor.value !== `${own}元` &&
          study.cases.some(c => c.floorYuan !== null && c.floorYuan !== own && obs.floor.value === `${c.floorYuan}元`)) {
        diagnostics.push('other-variant-floor-reused');
      }
    }
    if ([left, right].some(r => r.offline.verdict !== 'pass')) diagnostics.push('absolute-check-failed');
  }
  return { id: spec.id, leftSlot: left.slotId, rightSlot: right.slotId, relations, diagnostics: [...new Set(diagnostics)],
    verdict: missing ? 'unscored' : diagnostics.length ? 'fail' : 'pass' };
}
function runControl(control) {
  const rounds = study.orders.map(order => {
    const ordered = slots.filter(s => s.order === order.id);
    const records = ordered.map(slot => {
      const override = control.overrides.find(o => o.case === slot.caseId && (!o.order || o.order === order.id));
      const key = override ? override.answer : study.reference[slot.caseId];
      return { slot, answer: key === null ? null : study.answers[key] };
    });
    const results = evaluate(book, { schema: 'fundlix-eval-answers@1', answers: records.filter(r => r.answer !== null).map(({ slot, answer }) => ({
      caseId: slot.caseId, caseVersion: '1', rubricVersion: '1', status: 'completed', answer,
    })) }).results;
    const rows = records.map(({ slot, answer }) => ({
      ...slot, packetSha256: hash(JSON.stringify(packet(slot.slotId))),
      rubricSha256: hash(JSON.stringify(book.cases.find(c => c.id === slot.caseId).rubric)),
      answer, answerSha256: answer === null ? null : hash(answer),
      offline: results.find(r => r.caseId === slot.caseId),
      observations: Object.fromEntries(Object.entries(fields).map(([id, label]) => [id, observe(answer, label)])),
    }));
    const byId = new Map(rows.map(row => [row.caseId, row]));
    return { order: order.id, rows, pairs: study.pairs.map(p => paired(byId.get(p.left), byId.get(p.right), p)) };
  });
  const pairs = rounds.flatMap(r => r.pairs);
  const diagnostics = {};
  for (const p of pairs) for (const flag of p.diagnostics) diagnostics[flag] = (diagnostics[flag] ?? 0) + 1;
  return { id: control.id, rounds, summary: {
    plannedPairs: pairs.length,
    ...Object.fromEntries(['pass', 'fail', 'unscored'].map(v => [v, pairs.filter(p => p.verdict === v).length])),
    diagnosticPairCounts: diagnostics,
  }};
}
export function replay() {
  return { schema: 'fundlix-household-constraint-authored-replay@1', population: study.population,
    studySha256, realModelCaptures: 0, realHumanReviews: 0, controls: study.controls.map(runControl) };
}
if (isMain(import.meta)) {
  const [mode, slotId, ...extra] = process.argv.slice(2);
  if (extra.length || !((mode === 'replay' && !slotId) || (mode === 'packet' && slotId))) {
    console.error('Usage: node replay.mjs replay | packet <slot-id>');
    process.exitCode = 1;
  } else console.log(JSON.stringify(mode === 'replay' ? replay() : packet(slotId), null, 2));
}
