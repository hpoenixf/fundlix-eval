import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectNative, fixture } from '../rules/native-data.mjs';
import { inspectNativeTemporal, publicationPolicySha256 } from '../rules/native-data-temporal.mjs';
import { digest } from '../pilot/freeze.mjs';

const at = retrievedAt => {
  const d = fixture();
  const t = d.attempts[0].trace;
  t.calls[0].retrievedAt = retrievedAt;
  t.citations[0].sourceSha256 = digest(t.calls[0]);
  return d;
};

test('separate the effective observation day from its known publication day', () => {
  const checks = [
    ['2025-01-04T17:00:00.000Z', 'before-publication-date', 'fail'],
    // Jan 6 UTC is still Jan 5 in New York.
    ['2025-01-06T04:59:59.000Z', 'before-publication-date', 'fail'],
    ['2025-01-06T05:00:00.000Z', 'same-day-time-unverified', 'unknown'],
    ['2025-01-07T04:59:59.000Z', 'same-day-time-unverified', 'unknown'],
    ['2025-01-07T05:00:00.000Z', 'date-compatible', 'pass']
  ];
  for (const [time, check, outcome] of checks) {
    const input = at(time);
    const original = structuredClone(input);
    const baseline = inspectNative(input);
    // The old frozen plan remains exactly the previous baseline result.
    assert.equal(baseline.qualified, 3);
    const report = inspectNativeTemporal(input);
    assert.equal(publicationPolicySha256, 'bef6a26f4560498823fbc0887bd418b1a986d9e5c6015b5d485568d83e35a84c');
    assert.equal(report.publicationPolicySha256, publicationPolicySha256);
    assert.deepEqual(report.baselineCounts, { qualified: 3, failed: 0, unknown: 0 });
    assert.equal(report.planned, 3);
    assert.equal(report.sent, 3);
    assert.equal(report.originals, 3);
    assert.equal(report.qualified + report.failed + report.unknown, report.planned);
    assert.equal(report.cases[0].publicationDateCheck, check);
    assert.equal(report.cases[0].result, outcome);
    assert.equal(report.cases[0].baselineResult, 'pass');
    assert.equal(report.cases[0].qualified, outcome === 'pass');
    assert.ok(report.cases.slice(1).every(row => row.result === 'pass' && row.publicationDateCheck === 'not-applicable'));
    assert.deepEqual(input, original);
  }
});

test('date compatibility never replaces absent, invalid, or unauthenticated baseline evidence', () => {
  const missing = fixture();
  missing.attempts[0].trace = null;
  assert.equal(inspectNativeTemporal(missing).cases[0].publicationDateCheck, 'baseline-not-qualified');
  assert.equal(inspectNativeTemporal(missing).cases[0].result, 'unknown');
  const wrong = fixture();
  wrong.attempts[0].trace.calls[0].unit = 'bps';
  wrong.attempts[0].trace.citations[0].sourceSha256 = digest(wrong.attempts[0].trace.calls[0]);
  assert.equal(inspectNativeTemporal(wrong).cases[0].result, 'fail');
  wrong.population = 'operator-capture';
  assert.throws(() => inspectNativeTemporal(wrong), /CAPTURE_BINDING/);
});

test('optional read-only CLI exposes only public case IDs and bounded counts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'native-temporal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'evidence.json');
  const input = at('2025-01-04T17:00:00.000Z');
  const saved = JSON.stringify(input);
  await writeFile(path, saved);
  const entry = fileURLToPath(new URL('../rules/native-data-temporal.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [entry, path], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), inspectNativeTemporal(input));
  assert.doesNotMatch(output, /4\.31|NY Fed|synthetic-lookup|demo-lookup|newyorkfed|17:00:00/);
  assert.equal(await readFile(path, 'utf8'), saved);
});
