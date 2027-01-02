import { readFileSync } from 'node:fs';
import { freezeSelection, verifySelection } from '../src/frozen-selection.mjs';
import { check, digest, hash, hex } from '../src/evidence-identity.mjs';

// Retain the historical public import path and exactly the same helper identities.
export { check, digest, hash, hex };

const data = JSON.parse(readFileSync(new URL('../examples/pilot/finance-v1.json', import.meta.url)));
export const groups = ['lookup', 'calculation', 'gap'];
const instructions = [
  'Use only these fictional records as available at the cutoff. Give exactly one line: value | basis | references.',
  'Write USD millions as USDm (likewise GBPm, EURm and CNYm), shares in millions as m. Use one space before units except %. No leading plus or unnecessary trailing zeros. Substitute numbers in formulas without spaces.',
  'Cite A, B or A+B. If the requested value cannot be established, use ABSTAIN as value and one reason as basis: late, period, currency, truncated, scope, conflict, unit, definition, denominator or identity.'
].join(' ');

function task([id, texts, question, value, basis, refs], group) {
  const sources = texts.map((text, i) => ({
    id: 'AB'[i],
    text,
    sha256: hash(text),
    published: data.published,
    available: id === 'late' ? '2026-05-01T00:00:00Z' : data.available,
    page: 1,
    span: [0, Buffer.byteLength(text)],
    returned: id === 'truncated' ? 2 : 1,
    total: id === 'truncated' ? 8 : 1
  }));
  const prompt = [
    instructions,
    'Cutoff ' + data.asOf,
    ...sources.map(
      (s) => s.id + ' (published ' + s.published + ', available ' + s.available + '): ' + s.text
    ),
    question
  ].join('\n');
  const criteria = ['value', 'basis', 'references'].map((label, i) => ({
    id: label,
    label,
    points: 1,
    acceptedLines: [label + '=' + [value, basis, refs][i]]
  }));
  const rubric = { version: '2', passPoints: 3, criteria, redLines: [] };
  return { group, sources, item: { id, version: '1', prompt, rubric } };
}

export function freeze() {
  const tasks = groups.flatMap((group) => data[group].map((row) => task(row, group)));
  const calibration = data.calibration.map((row) => task(row, 'calibration'));
  const all = [...tasks, ...calibration];
  check(
    new Set(all.map((t) => t.item.id)).size === 33 && new Set(all.map((t) => t.item.prompt)).size === 33,
    'OVERLAPPING_TASKS'
  );
  const book = { schema: 'fundlix-eval-cases@1', cases: tasks.map((t) => t.item) };
  const strata = groups.map((id) => ({ id, count: 10, candidates: data[id].map((row) => row[0]) }));
  const selection = freezeSelection(book, { schema: 'fundlix-eval-strata@1', strata }, 'finance-v1');
  verifySelection(selection, book);
  return {
    schema: 'fundlix-finance-pilot@1',
    license: data.license,
    asOf: data.asOf,
    book,
    selection,
    evidence: tasks.map(({ group, sources, item }) => ({ caseId: item.id, group, sources })),
    calibration
  };
}

export const suite = freeze();
export const suiteSha256 = digest(suite);
check(
  suiteSha256 === '001db2c7a2dd1d6dd9662ff2b77de7112f72302828c736c0aa77633e81fae823',
  'FROZEN_SUITE_CHANGED'
);
export function plan(candidate) {
  check(
    candidate &&
      ['synthetic-fixture', 'operator-capture'].includes(candidate.sourceType) &&
      ['id', 'agent', 'model'].every(
        (k) => typeof candidate[k] === 'string' && /^[a-z0-9][a-z0-9._/-]{0,63}$/.test(candidate[k])
      ) &&
      hex(candidate.configSha256) &&
      Object.keys(candidate).length === 5,
    'INVALID_CANDIDATE'
  );
  const prefix = digest({ candidate, suiteSha256 }).slice(0, 24);
  const tickets = suite.book.cases.map((c, i) => ({
    caseId: c.id,
    caseVersion: c.version,
    rubricVersion: c.rubric.version,
    runId: 'pilot-' + prefix + '-' + c.id,
    promptSha256: hash(c.prompt),
    rubricSha256: digest(c.rubric),
    sourcesSha256: digest(suite.evidence[i].sources)
  }));
  return {
    schema: 'fundlix-pilot-plan@1',
    suiteSha256,
    selectionSha256: digest(suite.selection),
    candidate,
    tickets
  };
}
