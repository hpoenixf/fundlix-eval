import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSubtotal } from '../examples/contrib/minor-unit-total.mjs';

const usd = (items, subtotal) => ({ currency: 'USD', decimalPlaces: 2, items, subtotal });
const item = (amount, currency = 'USD') => ({ currency, amount });

test('adds signed decimal amounts exactly', () => {
  const items = [item('10.05'), item('-0.05')];
  assert.deepEqual(checkSubtotal(usd(items, '10.00')), { code: 'MATCH', deltaMinor: '0' });
  assert.deepEqual(checkSubtotal(usd(items, '9.99')), { code: 'MISMATCH', deltaMinor: '1' });
  assert.deepEqual(checkSubtotal(usd(items, '10.01')), { code: 'MISMATCH', deltaMinor: '-1' });
});

test('preserves precision beyond safe integers and supports zero scale', () => {
  const large = usd([item('900719925474099312345.67'), item('0.01')], '900719925474099312345.68');
  assert.deepEqual(checkSubtotal(large), { code: 'MATCH', deltaMinor: '0' });
  assert.deepEqual(checkSubtotal({ ...large, subtotal: '900719925474099312345.67' }),
    { code: 'MISMATCH', deltaMinor: '1' });
  const yen = { currency: 'JPY', decimalPlaces: 0, items: [item('100', 'JPY'), item('-1', 'JPY')], subtotal: '100' };
  assert.deepEqual(checkSubtotal(yen), { code: 'MISMATCH', deltaMinor: '-1' });
});

test('pads short fractions and normalizes signed zero', () => {
  const values = [item('-1.2'), item('+1'), item('0.20')];
  assert.deepEqual(checkSubtotal(usd(values, '-0')), { code: 'MATCH', deltaMinor: '0' });
});

test('rejects invalid inputs without a partial result', () => {
  const invalid = [
    null,
    usd([item('1.00'), item('1.00', 'EUR')], '2.00'),
    usd([item(0)], '0'),
    usd([item('1e2')], '100'),
    usd([item('0')], undefined),
    usd([], '0'),
    { ...usd([item('0')], '0'), decimalPlaces: 101 },
    { ...usd([item('0')], '0'), decimalPlaces: 1.5 },
    { ...usd([item('0')], '0'), currency: undefined },
    usd([item('1.001')], '1.00'),
    usd([item('1.00')], '1.001'),
    usd([{ currency: 'USD' }], '1.00'),
    usd([item('not money')], '1.00'),
    { currency: 'JPY', decimalPlaces: 0, items: [item('1.1', 'JPY')], subtotal: '1' },
  ];
  for (const input of invalid) assert.deepEqual(checkSubtotal(input), { code: 'INVALID' });
});
