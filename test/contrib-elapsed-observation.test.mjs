import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeElapsedObservation } from '../examples/contrib/elapsed-observation.mjs';

const tick = (tickMs, measurementId = 'fictional-session') => ({ tickMs, measurementId });
const summarize = (start, end) => summarizeElapsedObservation({ start, end });

test('same-session equal ticks are observed zero, not unknown', () => {
  assert.deepEqual(summarize(tick(100), tick(100)), { status: 'observed', durationMs: 0 });
  assert.deepEqual(summarize(tick(0), tick(0)), { status: 'observed', durationMs: 0 });
  assert.deepEqual(summarize(tick(0), tick(-0)), { status: 'observed', durationMs: 0 });
});

test('same-session increasing ticks yield an exact integer duration', () => {
  assert.deepEqual(summarize(tick(100), tick(137)), { status: 'observed', durationMs: 37 });
  const max = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(summarize(tick(max - 1), tick(max)), { status: 'observed', durationMs: 1 });
  assert.deepEqual(summarize(tick(0), tick(max)), { status: 'observed', durationMs: max });
  assert.deepEqual(summarize(tick(-10), tick(10)), { status: 'observed', durationMs: 20 });
});

test('missing endpoints or missing tick values stay unknown with no duration', () => {
  assert.deepEqual(summarizeElapsedObservation(), { status: 'unknown' });
  assert.deepEqual(summarize(tick(100), undefined), { status: 'unknown' });
  assert.deepEqual(summarize(undefined, tick(100)), { status: 'unknown' });
  assert.deepEqual(summarize(null, tick(100)), { status: 'unknown' });
  assert.deepEqual(summarize(tick(100), null), { status: 'unknown' });
  assert.deepEqual(summarize(tick(100), tick(undefined)), { status: 'unknown' });
  assert.deepEqual(summarize(tick(null), tick(100)), { status: 'unknown' });
});

test('backwards ticks and different sessions are invalid with no duration', () => {
  assert.deepEqual(summarize(tick(100), tick(99)), { status: 'invalid' });
  assert.deepEqual(summarize(tick(100), tick(100, 'other-session')), { status: 'invalid' });
  assert.deepEqual(summarize(tick(100), tick(150, 'other-session')), { status: 'invalid' });
  assert.deepEqual(summarize(tick(100), tick(undefined, 'other-session')), { status: 'invalid' });
});

test('unsafe, noninteger and nonnumeric ticks are invalid on either side', () => {
  for (const value of [Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1,
    1.5, NaN, Infinity, -Infinity, '100', 100n, true]) {
    assert.deepEqual(summarize(tick(value), tick(100)), { status: 'invalid' });
    assert.deepEqual(summarize(tick(100), tick(value)), { status: 'invalid' });
  }
  assert.deepEqual(summarize(tick(Infinity), undefined), { status: 'invalid' });
  assert.deepEqual(summarize(tick(Number.MIN_SAFE_INTEGER), tick(Number.MAX_SAFE_INTEGER)),
    { status: 'invalid' });
});

test('measurement identity must be available and well-formed', () => {
  for (const endpoint of [{ tickMs: 100 }, tick(100, ''), tick(100, ' '),
    tick(100, null), tick(100, 1), 100]) {
    assert.deepEqual(summarize(endpoint, tick(100)), { status: 'invalid' });
    assert.deepEqual(summarize(tick(100), endpoint), { status: 'invalid' });
  }
});

test('metadata utility does not mutate supplied observations', () => {
  const start = Object.freeze(tick(8));
  const end = Object.freeze(tick(12));
  assert.deepEqual(summarizeElapsedObservation(Object.freeze({ start, end })),
    { status: 'observed', durationMs: 4 });
  assert.deepEqual(start, tick(8));
  assert.deepEqual(end, tick(12));
});
