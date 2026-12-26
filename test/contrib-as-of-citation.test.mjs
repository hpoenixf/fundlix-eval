import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCitationTime } from '../examples/contrib/as-of-citation.mjs';

const asOf = '2026-01-04T09:00:00+08:00';
const code = (publishedAt, cutoff = asOf) => checkCitationTime({ asOf: cutoff, publishedAt }).code;

test('the same instant in another timezone is eligible, one second later is not', () => {
  assert.equal(code('2026-01-04T01:00:00Z'), 'ELIGIBLE');
  assert.equal(code('2026-01-04T00:59:59Z'), 'ELIGIBLE');
  assert.equal(code('2026-01-04T01:00:01Z'), 'FUTURE_SOURCE');
  assert.equal(code('2026-01-04T01:00:00.001Z'), 'FUTURE_SOURCE');
});

test('compares instants, not strings', () => {
  // Sorts after the as-of string, but is one hour earlier.
  const earlier = '2026-01-04T10:00:00+10:00';
  assert.ok(earlier > asOf);
  assert.equal(code(earlier), 'ELIGIBLE');
  // Sorts before the as-of string, but is one hour later.
  const later = '2026-01-03T21:00:00-05:00';
  assert.ok(later < asOf);
  assert.equal(code(later), 'FUTURE_SOURCE');
});

test('a missing, timezone-free or malformed timestamp is unknown on either side', () => {
  const unknown = [
    undefined,
    null,
    '',
    1767488400000,
    new Date(0),
    '2026-01-04',
    '2026-01-04T01:00:00',
    '2026-01-04 01:00:00Z',
    '2026-01-04T01:00Z',
    '2026-01-04T01:00:00z',
    '2026-01-04T01:00:00+0800',
    '2026-01-04T01:00:00+24:00',
    '2026-01-04T01:00:00.0001Z',
    ' 2026-01-04T01:00:00Z',
    '2026-01-04T01:00:00Z\n',
    'January 4, 2026 01:00:00 UTC',
  ];
  for (const value of unknown) {
    assert.equal(code(value), 'UNKNOWN_TIME', `publishedAt ${String(value)}`);
    // Not through code(): its default parameter would replace undefined.
    const result = checkCitationTime({ asOf: value, publishedAt: '2026-01-04T01:00:00Z' });
    assert.deepEqual(result, { code: 'UNKNOWN_TIME' }, `asOf ${String(value)}`);
  }
  assert.deepEqual(checkCitationTime(), { code: 'UNKNOWN_TIME' });
});

test('an impossible day or time is unknown, not moved to the next real one', () => {
  for (const value of [
    '2025-02-29T00:00:00Z',
    '2025-02-30T00:00:00+08:00',
    '2025-04-31T00:00:00Z',
    '2025-13-01T00:00:00Z',
    '2025-00-10T00:00:00Z',
    '2025-01-00T00:00:00Z',
    '2025-01-01T24:00:00Z',
    '2025-01-01T23:60:00Z',
    '2025-01-01T23:59:60Z',
  ]) assert.equal(code(value), 'UNKNOWN_TIME', value);
  assert.equal(code('2024-02-29T00:00:00Z'), 'ELIGIBLE');
});

test('returns the code only, with no citation content', () => {
  const result = checkCitationTime({ asOf, publishedAt: '2026-01-05T00:00:00Z', title: 'Fictional report' });
  assert.deepEqual(result, { code: 'FUTURE_SOURCE' });
});
