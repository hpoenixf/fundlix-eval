import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, linkSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from '../pilot/freeze.mjs';
import { compareReaders } from '../calibration/readers.mjs';

const packet = JSON.parse(
  readFileSync(new URL('../calibration/fictional-review.json', import.meta.url))
);
const review = () => ({
  schema: 'fundlix-independent-review@1',
  packetSha256: digest(packet),
  records: packet.items.map(({ ticket }) => ({
    ticket,
    verdict: 'supported',
    reason: 'private evidence'
  }))
});

test('count disagreements without emitting the annotation or source material', () => {
  const a = review(),
    b = review();
  b.records[1].verdict = 'unsupported';
  const result = compareReaders(packet, a, b);
  assert.equal(result.planned, 2);
  assert.equal(result.agreement.rate, 0.5);
  assert.equal(result.matrix.supported.unsupported, 1);
  assert.deepEqual(result.followUp.disagreements, [2]);
  assert.equal(result.reviewerIndependence, 'unverified');
  for (const text of [
    packet.rubric,
    packet.items[0].ticket,
    packet.items[0].candidate,
    'private evidence',
    digest(packet)
  ])
    assert.equal(JSON.stringify(result).includes(text), false);
});

test('keep partial forms in coverage, including missing reasons and explicit indeterminates', () => {
  const a = review(),
    b = review();
  a.records[0].reason = '  ';
  a.records[1].verdict = null;
  b.records[0].reason = null;
  b.records[1].verdict = 'indeterminate';
  const empty = compareReaders(packet, a, b);
  assert.deepEqual(empty.followUp, { missingFirst: [1, 2], missingSecond: [1], disagreements: [] });
  assert.equal(empty.unpaired, 2);
  assert.equal(empty.agreement.rate, null);
  a.records[1].verdict = 'indeterminate';
  const partial = compareReaders(packet, a, b);
  assert.equal(partial.agreement.denominator, 1);
  assert.equal(partial.matrix.indeterminate.indeterminate, 1);
});

test('bind both original exports to exact input, order, and vocabulary', () => {
  for (const change of [
    (d) => (d.packetSha256 = '0'.repeat(64)),
    (d) => d.records.reverse(),
    (d) => d.records.pop(),
    (d) => (d.records[1].ticket = d.records[0].ticket),
    (d) => (d.records[1].verdict = 'yes'),
    (d) => (d.records[0].reason = 123),
    (d) => (d.records[0].model = 'leak'),
    (d) => (d.schema = 'other')
  ]) {
    const doc = review();
    change(doc);
    assert.throws(() => compareReaders(packet, review(), doc), /WRONG_PACKET|INVALID_RECORD/);
  }
  assert.throws(
    () => compareReaders({ ...packet, rubric: 'new' }, review(), review()),
    /WRONG_PACKET/
  );
});

test('CLI rejects the same file under two names, accepts identical independent contents', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'review-files-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry = fileURLToPath(new URL('../calibration/readers.mjs', import.meta.url));
  const call = (f) =>
    spawnSync(process.execPath, [entry, 'packet', 'left', f], { cwd: dir, encoding: 'utf8' });
  writeFileSync(join(dir, 'packet'), JSON.stringify(packet));
  for (const name of ['left', 'right']) writeFileSync(join(dir, name), JSON.stringify(review()));
  linkSync(join(dir, 'left'), join(dir, 'alias'));
  assert.match(call('alias').stderr, /SAME_EXPORT_FILE/);
  // Separate paths can be two exports or an accidental copy of one export.
  const identical = JSON.parse(call('right').stdout);
  assert.equal(identical.agreement.rate, 1);
  assert.equal(identical.annotationComparison, 'identical-records');
  assert.equal(identical.reviewerIndependence, 'unverified');
  writeFileSync(join(dir, 'right'), 'bad private data');
  const error = call('right');
  assert.equal(error.status, 2);
  assert.doesNotMatch(error.stderr, /private data/);
});


test('same labels do not imply the same annotation; blank exports are not evidence of duplicate votes', () => {
  const a = review(), b = review();
  b.records[1].reason = 'the second reader cited a different passage';
  const distinct = compareReaders(packet, a, b);
  assert.equal(distinct.agreement.rate, 1);
  assert.equal(distinct.annotationComparison, 'different-records');
  assert.equal(distinct.reviewerIndependence, 'unverified');
  assert.doesNotMatch(JSON.stringify(distinct), /different passage|private evidence/);

  const first = review();
  first.records[1].verdict = null;
  const copy = structuredClone(first);
  // The formatting and key order of JSON files are not annotations.
  copy.records[0] = { reason: copy.records[0].reason, verdict: copy.records[0].verdict,
    ticket: copy.records[0].ticket };
  const partial = compareReaders(packet, first, copy);
  assert.equal(partial.annotationComparison, 'identical-records');
  assert.equal(partial.agreement.denominator, 1);

  for (const row of first.records) row.reason = ' ';
  const empty = compareReaders(packet, first, structuredClone(first));
  assert.equal(empty.annotationComparison, 'no-complete-vote');
  assert.equal(empty.agreement.rate, null);
  const oneSided = compareReaders(packet, a, first);
  assert.equal(oneSided.annotationComparison, 'different-records');
  assert.equal(oneSided.agreement.rate, null);
});
