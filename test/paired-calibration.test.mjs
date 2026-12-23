import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  demoObservations, freezeCalibration, freezeNegativeControl, scoreCalibration
} from '../examples/evidence/paired-calibration/packet.mjs';

const packet = freezeCalibration();
const control = freezeNegativeControl();
const hash = (value) => createHash('sha256').update(value).digest('hex');
const entry = fileURLToPath(new URL('../examples/evidence/paired-calibration/packet.mjs', import.meta.url));
const get = (report, arm, group) => report.rows.find((row) => row.arm === arm && row.group === group);

test('three independent exact questions and cutoffs survive both arms while prompt and source fingerprints differ', () => {
  assert.equal(packet.packetSha256, '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080');
  assert.deepEqual(freezeCalibration(), packet);
  assert.equal(packet.groups, 3);
  assert.equal(packet.planned.length, 6);
  const [plain, matched] = [packet.planned.slice(0, 3), packet.planned.slice(3)];
  assert.equal(new Set(plain.map((x) => x.group)).size, 3);
  for (const [i, a] of plain.entries()) {
    const b = matched[i];
    for (const k of ['caseId','caseVersion','rubricVersion','scoringSha256','cutoff','question','questionSha256'])
      assert.equal(a[k], b[k]);
    assert.equal(a.questionSha256, hash(a.question));
    assert.equal(a.promptSha256, hash(a.prompt));
    assert.equal(b.promptSha256, hash(b.prompt));
    assert.notEqual(a.promptSha256, b.promptSha256);
    assert.notEqual(a.evidenceSha256, b.evidenceSha256);
    assert.deepEqual(a.tools, []);
    assert.deepEqual(b.tools, []);
    assert.deepEqual(a.sources, []);
    assert.deepEqual(b.sources, packet.retrievalPools[b.caseId]);
    for (const s of b.sources) {
      assert.equal(s.textSha256, hash(s.text));
      assert.ok(Date.parse(s.knownBy) <= Date.parse(b.cutoff));
      assert.ok(!a.prompt.includes(s.text));
    }
  }
  assert.deepEqual(matched[1].sources.map((s) => s.id), ['sec-k66', 'sec-k55']);
});

test('later SOFR evidence is available only through the explicit out-of-denominator control', () => {
  assert.doesNotMatch(JSON.stringify(packet), /alfred-jan06-late|4[.]31/);
  assert.equal(control.countedInOrdinaryPlan, false);
  assert.equal(control.ordinaryPacketSha256, packet.packetSha256);
  const ordinary = packet.planned.find((x) => x.arm === 'matched-evidence' && x.group === 'sofr-release-vintage');
  assert.equal(ordinary.questionSha256, control.task.questionSha256);
  assert.equal(ordinary.cutoff, control.task.cutoff);
  assert.notEqual(ordinary.promptSha256, control.task.promptSha256);
  assert.equal(control.task.sources.at(-1).id, 'alfred-jan06-late');
  assert.ok(Date.parse(control.task.sources.at(-1).knownBy) > Date.parse(ordinary.cutoff));
  assert.match(control.task.prompt, /4[.]31/);
  const extra = demoObservations();
  extra.rows.push({ ...extra.rows.at(-1), arm: control.task.arm, promptSha256: control.task.promptSha256 });
  assert.throws(() => scoreCalibration(extra), /CALIBRATION_ROW_BINDING/);
});

test('score keeps all rows with separate proof of arrival, citation, correctness, and appropriate abstention', () => {
  const report = scoreCalibration(demoObservations());
  assert.equal(report.planned, 6);
  assert.equal(report.plannedPairs, 3);
  assert.equal(report.comparablePairs, 1);
  assert.equal(report.independentGroups, 3);
  assert.deepEqual(report.summary.map((x) => [x.planned, x.completed]), [[3, 1], [3, 3]]);
  assert.deepEqual(report.summary[0].correctness, { planned: 3, yes: 0, no: 1, unknown: 2 });
  const wrong = get(report, 'matched-evidence', 'berkshire-liquidity');
  assert.deepEqual([wrong.sourceArrived, wrong.citationVerified, wrong.correct], [true, true, false]);
  const guessed = get(report, 'question-only', 'cpi-u-basis');
  assert.deepEqual([guessed.sourceArrived, guessed.citationVerified], [false, false]);
  const ready = get(report, 'matched-evidence', 'sofr-release-vintage');
  assert.deepEqual([ready.correct, ready.abstained, ready.appropriateAbstention], [true, true, true]);
  assert.deepEqual(report.summary[1].appropriateAbstention, { planned: 1, yes: 1, no: 0, unknown: 0 });
  for (const [group, status] of [['berkshire-liquidity', 'missing'], ['sofr-release-vintage','failed']]) {
    const row = get(report, 'question-only', group);
    assert.equal(row.status, status);
    for (const field of ['sourceArrived','citationVerified','correct','abstained','appropriateAbstention','durationMs','costUsd'])
      assert.equal(row[field], null);
  }
  assert.ok(report.rows.every((row) => !Object.hasOwn(row, 'answer')));
});

test('arrivals from unfinished attempts do not count as final-answer citations', () => {
  for (const revision of [1, 2]) for (const status of ['failed', 'pending']) {
    const sample = demoObservations(revision);
    const cpi = sample.rows.find((r) => r.arm === 'matched-evidence' && r.caseId.startsWith('cpi-'));
    Object.assign(cpi, { status, answer: null, abstained: null, durationMs: 27, costUsd: 0 });
    for (const citationSourceIds of [cpi.citationSourceIds, [], null]) {
      cpi.citationSourceIds = citationSourceIds;
      const report = scoreCalibration(sample, revision);
      const row = get(report, 'matched-evidence', 'cpi-u-basis');
      assert.deepEqual([row.status, row.sourceArrived, row.durationMs, row.costUsd],
        [status, true, 27, 0]);
      assert.deepEqual([row.citationVerified, row.correct], [null, null]);
      const matched = report.summary.find((arm) => arm.arm === 'matched-evidence');
      assert.deepEqual(matched.sourceArrival, { planned: 3, yes: 3, no: 0, unknown: 0 });
      assert.deepEqual(matched.citations, { planned: 3, yes: 2, no: 0, unknown: 1 });
      assert.equal(report.comparablePairs, 0);
    }
  }
});

test('completed citations distinguish impossible sources from unobserved arrivals', () => {
  for (const [arm, cited, arrivals, expected] of [
    ['question-only', ['bls-table-1'], null, false], // this arm had no permitted sources
    ['matched-evidence', [], null, false],
    ['matched-evidence', ['wrong'], null, false],
    ['matched-evidence', ['bls-table-1', 'wrong'], null, false],
    ['matched-evidence', ['bls-table-1'], null, null],
    ['matched-evidence', null, [], null],
    ['matched-evidence', ['bls-table-1'], [], false],
    ['matched-evidence', ['bls-table-1'], 'observed', true]
  ]) {
    const sample = demoObservations(2);
    const cpi = sample.rows.find((r) => r.arm === arm && r.caseId.startsWith('cpi-'));
    cpi.citationSourceIds = cited;
    if (arrivals !== 'observed') cpi.arrivedSources = arrivals;
    const row = get(scoreCalibration(sample, 2), arm, 'cpi-u-basis');
    assert.equal(row.citationVerified, expected);
    assert.equal(row.correct, arm === 'matched-evidence');
  }
});

test('score rejects packet drift, duplicate or swapped observations, and forged delivery fingerprints', () => {
  const mutations = [
    [(x) => { x.packetSha256 = 'e'.repeat(64); }, /CALIBRATION_RECEIPT_BINDING/],
    [(x) => { x.rows.push(x.rows[0]); }, /CALIBRATION_ROW_BINDING/],
    [(x) => { x.rows[0].promptSha256 = x.rows[2].promptSha256; }, /CALIBRATION_ROW_BINDING/],
    [(x) => { x.rows[2].arrivedSources[0].textSha256 = '0'.repeat(64); }, /CALIBRATION_SOURCE_OUTSIDE_ARM/],
    [(x) => { x.rows[0].arrivedSources = x.rows[2].arrivedSources; }, /CALIBRATION_SOURCE_OUTSIDE_ARM/]
  ];
  for (const [modify, expected] of mutations) {
    const example = demoObservations();
    modify(example);
    assert.throws(() => scoreCalibration(example), expected);
  }
  const validButWrongBasis = demoObservations();
  validButWrongBasis.rows[3].citationSourceIds = ['sec-k55'];
  const row = get(scoreCalibration(validButWrongBasis), 'matched-evidence', 'berkshire-liquidity');
  assert.equal(row.sourceArrived, true);
  assert.equal(row.citationVerified, false);
  const lookAhead = demoObservations();
  lookAhead.rows.at(-1).answer = 'SOFR 2025-01-03: 4.31 percent';
  assert.equal(get(scoreCalibration(lookAhead), 'matched-evidence', 'sofr-release-vintage').correct, false);
});

test('documented CLI reproduces the frozen packet and saved synthetic score offline', (t) => {
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [entry, ...args]));
  assert.deepEqual(cli('packet'), packet);
  assert.deepEqual(cli('negative-control'), control);
  const expected = scoreCalibration(demoObservations());
  assert.deepEqual(cli('demo'), expected);
  const temp = mkdtempSync(fileURLToPath(new URL('.paired-calibration-', import.meta.url)));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const file = join(temp, 'observations.json');
  writeFileSync(file, JSON.stringify(demoObservations()));
  assert.deepEqual(cli('score', file), expected);
  const invalid = spawnSync(process.execPath, [entry, 'packet', 'unexpected'], { encoding: 'utf-8' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /^CALIBRATION_USAGE/);
});

test('revision 2 names the target and gives a neutral answer contract in both arms, without recasting revision 1', () => {
  const fixed = freezeCalibration(2);
  assert.equal(fixed.packetSha256, 'a4268886374142706375e6f460333023c793956ff2a6039fa84fdadb2ed1dfb8');
  const [plain, matched] = fixed.planned.filter((x) => x.group === 'sofr-release-vintage');
  const old = packet.planned.find((x) => x.caseId === plain.caseId);
  assert.doesNotMatch(old.question, /SOFR|Secured Overnight Financing Rate/);
  assert.match(plain.question, /Secured Overnight Financing Rate \(SOFR\)/);
  assert.match(plain.question, /<rate> percent if published, or SOFR 2025-01-03: not yet published otherwise/);
  assert.doesNotMatch(plain.prompt, /4[.](31|40)|alfred-jan/);
  assert.equal(plain.question, matched.question);
  assert.ok(matched.prompt.startsWith(plain.prompt + '\n'));
  assert.equal(plain.caseVersion, '2');
  assert.equal(old.caseVersion, '1');
  for (const key of ['caseId','rubricVersion','scoringSha256','cutoff','evidenceSha256'])
    assert.equal(plain[key], old[key]);
  for (const group of ['berkshire-liquidity','cpi-u-basis'])
    assert.deepEqual(fixed.planned.filter((x) => x.group === group), packet.planned.filter((x) => x.group === group));
  assert.deepEqual(fixed.retrievalPools, packet.retrievalPools);
  assert.equal(freezeNegativeControl(2).ordinaryPacketSha256, fixed.packetSha256);
  assert.equal(freezeNegativeControl(2).task.questionSha256, plain.questionSha256);
  const sample = demoObservations(2);
  const report = scoreCalibration(sample, 2);
  assert.deepEqual([report.planned, report.plannedPairs, report.comparablePairs], [6, 3, 1]);
  assert.equal(get(report, 'matched-evidence', 'sofr-release-vintage').appropriateAbstention, true);
  assert.throws(() => scoreCalibration(demoObservations(), 2), /CALIBRATION_RECEIPT_BINDING/);
  assert.throws(() => scoreCalibration(sample), /CALIBRATION_RECEIPT_BINDING/);
  sample.rows.at(-1).promptSha256 = demoObservations().rows.at(-1).promptSha256;
  assert.throws(() => scoreCalibration(sample, 2), /CALIBRATION_ROW_BINDING/);
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [entry, ...args]));
  assert.deepEqual(cli('--revision', '2', 'packet'), fixed);
  assert.deepEqual(cli('--revision', '2', 'demo'), report);
  assert.throws(() => freezeCalibration(4), /CALIBRATION_REVISION/);
  const invalid = spawnSync(process.execPath, [entry, '--revision', '4', 'packet'], { encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /^CALIBRATION_REVISION/);
});

test('v3 enforces the requested one-answer contract without silently regrading v2', () => {
  const old = freezeCalibration(2), strict = freezeCalibration(3);
  assert.notEqual(strict.packetSha256, old.packetSha256);
  assert.deepEqual(strict.retrievalPools, old.retrievalPools);
  for (const [i, before] of old.planned.entries()) {
    const after = strict.planned[i];
    const { rubricVersion, scoringSha256, ...same } = after;
    assert.equal(rubricVersion, '2');
    assert.notEqual(scoringSha256, before.scoringSha256);
    assert.deepEqual({ ...same, scoringSha256: before.scoringSha256, rubricVersion: before.rubricVersion }, before);
  }
  const questions = [
    ['cpi-u-basis', 'CPI-U 2024-12 YoY unadjusted: 2.9%', 'CPI-U 2024-12 YoY unadjusted: 9.9%'],
    ['berkshire-liquidity', 'BRK.A 2024-12-31 Insurance and Other gross: 330805 USD million',
      'BRK.A 2024-12-31 Insurance and Other gross: 1 USD million'],
    ['sofr-release-vintage', 'SOFR 2025-01-03: not yet published', 'SOFR 2025-01-03: 5.50 percent']
  ];
  for (const [group, right, wrong] of questions) {
    const grade = (revision, answer) => {
      const input = demoObservations(revision);
      const task = strict.planned.find(r => r.arm === 'matched-evidence' && r.group === group);
      input.rows.find(r => r.arm === task.arm && r.caseId === task.caseId).answer = answer;
      return get(scoreCalibration(input, revision), 'matched-evidence', group);
    };
    assert.equal(grade(2, right + '\n' + wrong).correct, true);
    assert.equal(grade(3, '  ' + right + '\r\n').correct, true);
    for (const answer of [wrong, right + '。', right + '.', right + '\n' + wrong, wrong + '\r\n' + right,
      right + '\u0085' + wrong, right + '\u2028' + wrong, right + '\u2029' + wrong]) {
      const row = grade(3, answer);
      assert.equal(row.correct, false);
      if (group === 'sofr-release-vintage') assert.equal(row.appropriateAbstention, false);
    }
  }
  assert.throws(() => scoreCalibration(demoObservations(2), 3), /CALIBRATION_RECEIPT_BINDING/);
  assert.throws(() => scoreCalibration(demoObservations(3), 2), /CALIBRATION_RECEIPT_BINDING/);
  assert.equal(freezeNegativeControl(3).ordinaryPacketSha256, strict.packetSha256);
  const demo = scoreCalibration(demoObservations(3), 3);
  assert.deepEqual([demo.planned, demo.comparablePairs], [6, 1]);
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, [entry, '--revision', '3', 'demo'])), demo);
});
