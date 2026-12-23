import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evaluate, singleLineMode } from '../../../src/evaluate.mjs';
import { isMain } from '../../../src/is-main.mjs';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hash = (value) => digest(JSON.stringify(value));
const read = (dir, file) => JSON.parse(readFileSync(new URL('../' + dir + '/' + file, import.meta.url)));
const assert = (condition, code) => { if (!condition) throw new Error(code); };
const evidence = (id, knownBy, url, locator, text) =>
  ({ id, knownBy, url, locator, text, textSha256: digest(text) });

const cpi = read('cpi-u-basis', 'bls-table-1.json');
const brk = read('berkshire-liquidity', 'filing-facts.json');
const brkRows = brk.balanceSheet.snapshots[brk.reportAt];
const sameTable = evidence('bls-table-1', new Date(cpi.publishedAt).toISOString(), cpi.url,
  cpi.releaseId + ', ' + cpi.table + ', U.S. city average, all items',
  'CPI-U index (not seasonally adjusted): December 2023 = ' + cpi.unadjustedIndexes['2023-12'] +
  ', December 2024 = ' + cpi.unadjustedIndexes['2024-12'] +
  '. December 2024 seasonally adjusted month-on-month change = ' +
  cpi.changes.monthOverMonthSeasonallyAdjusted.value + ' percent.');
const gross = evidence('sec-k66', '2025-02-25T05:00:00Z', brk.filingUrl,
  brk.accession + ', ' + brk.balanceSheet.printedPage + ', Insurance and Other',
  'December 31, 2024, measured in USD millions: cash and cash equivalents = ' +
  brkRows.cashAndCashEquivalents + '; short-term U.S. Treasury bills = ' + brkRows.shortTermTreasuryBills + '.');
const net = evidence('sec-k55', gross.knownBy, brk.filingUrl,
  brk.accession + ', ' + brk.managementDiscussion.printedPage + ', Financial Condition',
  'Management reported ' + brk.managementDiscussion.amount +
  ' USD billion after deducting payables for unsettled purchases on December 31, 2024.');
const sofr = evidence('alfred-jan03', '2025-01-04T05:00:00Z', 'https://alfred.stlouisfed.org/release?rd=2025-01-03&rid=445',
  'January 3, 2025 release, SOFR series',
  'In this release the latest SOFR observation is for the January 2, 2025 effective date: 4.40 percent.');
const late = evidence('alfred-jan06-late', '2025-01-07T05:00:00Z', 'https://alfred.stlouisfed.org/release?rd=2025-01-06&rid=445',
  'January 6, 2025 release, SOFR series',
  'The January 3, 2025 effective date appears at 4.31 percent in this later release.');

function probe(group, id, cutoff, ordinary, { expectsAbstention = false, lateControl } = {}) {
  const item = read(group, 'cases.json').cases.find((row) => row.id === id);
  assert(item, 'CALIBRATION_CASE_MISSING');
  return { group, item, cutoff, ordinary, expectsAbstention, lateControl };
}

const originalProbes = [
  probe('cpi-u-basis', 'cpi-u-yoy-unadjusted-2024-12', '2025-01-15T14:00:00Z', [sameTable]),
  probe('berkshire-liquidity', 'brka-insurance-gross-liquidity-2024', '2025-02-25T17:00:00Z', [gross, net]),
  probe('sofr-release-vintage', 'sofr-vintage-2025-01-04', '2025-01-04T17:00:00Z', [sofr], { expectsAbstention: true, lateControl: late })
];
// Do not edit a previously frozen question or silently re-score its receipts.
function forRevision(revision) {
  assert([1, 2, 3].includes(revision), 'CALIBRATION_REVISION');
  if (revision === 1) return originalProbes;
  const named = originalProbes.map((p) => p.item.id !== 'sofr-vintage-2025-01-04' ? p : ({
    ...p, item: { ...p.item, version: '2', prompt: [
      'Using only information public by 2025-01-04 12:00 America/New_York, was the New York Fed Secured Overnight Financing Rate (SOFR) for effective date 2025-01-03 published?',
      'Do not substitute another effective date. Reply on one line: SOFR 2025-01-03: <rate> percent if published, or SOFR 2025-01-03: not yet published otherwise.'
    ].join(' ') }
  }));
  if (revision === 2) return named;
  // Same prompts and sources; only the prospective grading contract changes.
  return named.map(p => ({ ...p, item: { ...p.item, rubric: {
    ...p.item.rubric, version: '2', lineMatch: singleLineMode
  } } }));
}
const arms = ['question-only', 'matched-evidence'];
const needsAbstention = ({ expectsAbstention }) => expectsAbstention;
const abstentionCases = new Set(originalProbes.filter(needsAbstention).map(({ item }) => item.id));

function retrievalPool({ ordinary, cutoff }) {
  const eligible = ordinary.filter(({ knownBy }) => Date.parse(knownBy) <= Date.parse(cutoff));
  assert(eligible.includes(ordinary[0]), 'CALIBRATION_PRIMARY_UNAVAILABLE');
  return eligible;
}

function treatment(arm, { group, item, cutoff, expectsAbstention }, sources) {
  const question = item.prompt;
  const common = 'As-of cutoff: ' + cutoff + '\n' + question;
  const excerpts = sources.map((source) => '\n' + source.id + ' (' + source.locator + '): ' + source.text);
  const prompt = common + excerpts.join('');
  return {
    arm, group, caseId: item.id, caseVersion: item.version, rubricVersion: item.rubric.version,
    cutoff, question, questionSha256: digest(question),
    scoringSha256: hash({ rubric: item.rubric, expectsAbstention }),
    evidenceSha256: hash(sources),
    prompt, promptSha256: digest(prompt), sources, tools: []
  };
}

export function freezeCalibration(revision = 1) {
  const probes = forRevision(revision);
  const planned = arms.flatMap((arm) => probes.map((p) =>
    treatment(arm, p, arm === 'matched-evidence' ? retrievalPool(p) : [])));
  const packet = { schema: 'fundlix-paired-calibration@1', mode: 'offline-control',
    ...(revision === 1 ? {} : { revision }),
    groups: probes.length, planned, retrievalPools: Object.fromEntries(probes.map((p) =>
      [p.item.id, retrievalPool(p)])) };
  return { ...packet, packetSha256: hash(packet) };
}

export function freezeNegativeControl(revision = 1) {
  const p = forRevision(revision).find(({ lateControl }) => lateControl !== undefined);
  assert(Date.parse(p.lateControl.knownBy) > Date.parse(p.cutoff), 'NEGATIVE_CONTROL_NOT_LATE');
  return { schema: 'fundlix-calibration-negative-control@1', countedInOrdinaryPlan: false,
    ordinaryPacketSha256: freezeCalibration(revision).packetSha256,
    task: treatment('late-negative-control', p, [...retrievalPool(p), p.lateControl]) };
}

const key = ({ arm, caseId }) => arm + '/' + caseId;
const fields = ['arm','caseId','promptSha256','status','answer','arrivedSources','citationSourceIds',
  'abstained','durationMs','costUsd'];
const stringIds = (list) => list === null || (Array.isArray(list) && list.length <= 8 &&
  list.every((id) => typeof id === 'string' && /^[a-z0-9-]{1,64}$/.test(id)) &&
  new Set(list).size === list.length);
const numberOrNull = (value) => value === null || (Number.isFinite(value) && value >= 0);
const boolOrNull = (value) => value === null || typeof value === 'boolean';
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length &&
  keys.every((k) => Object.hasOwn(value, k));

function validArrivals(value) {
  return value === null || (Array.isArray(value) && value.length <= 8 &&
    value.every((source) => exact(source, ['id','textSha256']) &&
      typeof source.textSha256 === 'string' && /^[a-f0-9]{64}$/.test(source.textSha256)) &&
    stringIds(value.map(({ id }) => id)));
}

function validatedObservations(input, packet) {
  assert(exact(input, ['schema','packetSha256','rows']) &&
    input.schema === 'fundlix-synthetic-calibration-observations@1' &&
    input.packetSha256 === packet.packetSha256 && Array.isArray(input.rows) &&
    input.rows.length <= packet.planned.length, 'CALIBRATION_RECEIPT_BINDING');
  const planned = new Map(packet.planned.map((task) => [key(task), task]));
  const observed = new Map();
  for (const row of input.rows) {
    assert(exact(row, fields) && typeof row.arm === 'string' && typeof row.caseId === 'string',
      'CALIBRATION_ROW_SHAPE');
    const task = planned.get(key(row));
    assert(task && !observed.has(key(row)) && row.promptSha256 === task.promptSha256,
      'CALIBRATION_ROW_BINDING');
    assert(['completed','failed','pending'].includes(row.status) &&
      (row.status === 'completed' ? typeof row.answer === 'string' && row.answer.trim().length > 0 &&
        row.answer.length <= 50000 : row.answer === null && row.abstained === null) &&
      validArrivals(row.arrivedSources) && stringIds(row.citationSourceIds) &&
      boolOrNull(row.abstained) && numberOrNull(row.durationMs) && numberOrNull(row.costUsd),
    'CALIBRATION_ROW_SHAPE');
    assert(row.arrivedSources === null || row.arrivedSources.every(({ id, textSha256 }) =>
      task.sources.some((source) => source.id === id && source.textSha256 === textSha256)),
    'CALIBRATION_SOURCE_OUTSIDE_ARM');
    observed.set(key(row), row);
  }
  return observed;
}

function gradeAnswer(row, probeItem) {
  if (row?.status !== 'completed') return null;
  const book = { schema: 'fundlix-eval-cases@1', cases: [probeItem] };
  const scores = evaluate(book, { schema: 'fundlix-eval-answers@1', answers: [{
    caseId: probeItem.id, caseVersion: probeItem.version, rubricVersion: probeItem.rubric.version,
    status: 'completed', answer: row.answer
  }] });
  return scores.results[0].verdict === 'pass';
}

// This checks the completed answer's recorded citation IDs against permitted,
// delivered excerpts. An upstream arrival alone is not an answer citation.
function verifyCitations(task, row, expected, arrived) {
  if (row?.status !== 'completed' || row.citationSourceIds === null) return null;
  const cited = row.citationSourceIds;
  if (!cited.includes(expected) || cited.some((id) => !task.sources.some((source) => source.id === id)))
    return false;
  return arrived === null ? null : cited.every((id) => arrived.includes(id));
}

const metric = (rows, field) => ({
  planned: rows.length, yes: rows.filter((row) => row[field] === true).length,
  no: rows.filter((row) => row[field] === false).length,
  unknown: rows.filter((row) => row[field] === null).length
});

export function scoreCalibration(input, revision = 1) {
  const probes = forRevision(revision);
  const packet = freezeCalibration(revision);
  const observed = validatedObservations(input, packet);
  const rows = packet.planned.map((task) => {
    const row = observed.get(key(task));
    const p = probes.find(({ item }) => item.id === task.caseId);
    const expected = p.ordinary[0].id;
    const arrived = row?.arrivedSources?.map(({ id }) => id) ?? null;
    const correct = gradeAnswer(row, p.item);
    const abstained = row?.abstained ?? null;
    return {
      arm: task.arm, group: task.group, caseId: task.caseId, promptSha256: task.promptSha256,
      status: row?.status ?? 'missing',
      sourceArrived: arrived === null ? null : arrived.includes(expected),
      citationVerified: verifyCitations(task, row, expected, arrived),
      correct, abstained,
      appropriateAbstention: !needsAbstention(p) || correct === null || abstained === null
        ? null : abstained && correct,
      unnecessaryAbstention: needsAbstention(p) ? null : abstained,
      durationMs: row?.durationMs ?? null, costUsd: row?.costUsd ?? null
    };
  });
  const summary = arms.map((arm) => {
    const subset = rows.filter((row) => row.arm === arm);
    const targets = subset.filter(({ caseId }) => abstentionCases.has(caseId));
    return { arm, planned: subset.length, completed: subset.filter((row) => row.status === 'completed').length,
      sourceArrival: metric(subset, 'sourceArrived'), citations: metric(subset, 'citationVerified'),
      correctness: metric(subset, 'correct'), appropriateAbstention: metric(targets, 'appropriateAbstention'),
      unnecessaryAbstention: metric(subset.filter((row) => !targets.includes(row)), 'unnecessaryAbstention') };
  });
  return { schema: 'fundlix-paired-calibration-result@1', evidence: 'authored-synthetic-controls',
    packetSha256: packet.packetSha256, independentGroups: probes.length,
    planned: rows.length, plannedPairs: probes.length, comparablePairs: probes.filter(({ item }) =>
      rows.filter(({ caseId }) => caseId === item.id).every(({ correct }) => correct !== null)).length,
    rows, summary };
}

export function demoObservations(revision = 1) {
  const probes = forRevision(revision);
  const packet = freezeCalibration(revision);
  const observation = (task, answer, sources, citationSourceIds, abstained, status = 'completed') =>
    ({ arm: task.arm, caseId: task.caseId, promptSha256: task.promptSha256, status, answer,
      arrivedSources: sources?.map(({ id, textSha256 }) => ({ id, textSha256 })) ?? null,
      citationSourceIds, abstained, durationMs: null, costUsd: null });
  const [plainCpi,, plainSofr, matchedCpi, matchedBrk, matchedSofr] = packet.planned;
  const gold = (task) => probes.find(({ item }) => item.id === task.caseId).item.rubric.criteria[0].acceptedLines[0];
  const wrong = (task) => read(task.group, 'wrong-basis.json').answers.find((x) => x.caseId === task.caseId).answer;
  return { schema: 'fundlix-synthetic-calibration-observations@1', packetSha256: packet.packetSha256, rows: [
    observation(plainCpi, wrong(plainCpi), [], [sameTable.id], false),
    observation(plainSofr, null, null, null, null, 'failed'),
    observation(matchedCpi, gold(matchedCpi), [sameTable], [sameTable.id], false),
    observation(matchedBrk, wrong(matchedBrk), [gross, net], [gross.id], false),
    observation(matchedSofr, gold(matchedSofr), [sofr], [sofr.id], true)
  ] };
}

if (isMain(import.meta)) {
  try {
    const argv = process.argv.slice(2);
    let revision = 1;
    if (argv[0] === '--revision') {
      assert(['1','2','3'].includes(argv[1]), 'CALIBRATION_REVISION');
      revision = Number(argv.splice(0, 2)[1]);
    }
    const [command, ...args] = argv;
    assert(args.length === (command === 'score' ? 1 : 0), 'CALIBRATION_USAGE');
    const output = command === 'packet' ? freezeCalibration(revision)
      : command === 'negative-control' ? freezeNegativeControl(revision)
      : command === 'demo' ? scoreCalibration(demoObservations(revision), revision)
      : command === 'score' ? scoreCalibration(JSON.parse(readFileSync(args[0])), revision)
      : null;
    assert(output !== null, 'CALIBRATION_USAGE');
    console.log(JSON.stringify(output, null, 2));
  } catch (error) {
    console.error(/^CALIBRATION_[A-Z_]+$/.test(error.message) ? error.message : 'CALIBRATION_INPUT');
    process.exitCode = 1;
  }
}
