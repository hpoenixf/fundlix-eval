import assert from 'node:assert/strict';
import test from 'node:test';
import { compareBps } from '../examples/contrib/bps-compare.mjs';

test('compares percentage points and basis points with their signs', () => {
  assert.equal(compareBps('0.25', 'pct', '25', 'bp'), 'EQUAL');
  assert.equal(compareBps('-0.25', 'pct', '25', 'bp'), 'UNEQUAL');
  assert.equal(compareBps('0.25', 'pct', '25', 'pct'), 'UNEQUAL');
  assert.equal(compareBps('-10', 'bp', '-0.1', 'pct'), 'EQUAL');
  assert.equal(compareBps('+1', 'pct', '+100', 'bp'), 'EQUAL');
  assert.equal(compareBps('-0.00', 'pct', '0', 'bp'), 'EQUAL');
});

test('distinguishes adjacent basis points beyond Number.MAX_SAFE_INTEGER', () => {
  assert.equal(compareBps('90071992547409.93', 'pct', '9007199254740993', 'bp'), 'EQUAL');
  assert.equal(compareBps('90071992547409.93', 'pct', '9007199254740992', 'bp'), 'UNEQUAL');
});

test('rejects missing, malformed and sub-basis-point inputs on either side', () => {
  assert.equal(compareBps(), 'INVALID_INPUT');
  for (const [value, unit] of [
    ['0', '%'], ['0'], [undefined, 'bp'], [0, 'bp'], ['', 'pct'],
    ['1e2', 'bp'], ['0.001', 'pct'], ['1.000', 'pct'], ['0.1', 'bp'],
    [' 0', 'bp'], ['−0.25', 'pct'],
  ]) {
    assert.equal(compareBps(value, unit, '0', 'bp'), 'INVALID_INPUT');
    assert.equal(compareBps('0', 'bp', value, unit), 'INVALID_INPUT');
  }
});
