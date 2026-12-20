function minorUnits(value, places) {
  if (typeof value !== 'string') return null;
  const match = /^([+-]?)([0-9]+)(?:\.([0-9]+))?$/.exec(value);
  if (!match) return null;

  const [, sign, whole, fraction = ''] = match;
  if (fraction.length > places) return null;
  const magnitude = BigInt(whole + fraction.padEnd(places, '0'));
  return sign === '-' ? -magnitude : magnitude;
}

/**
 * The fixture supplies the subtotal's currency and scale (0–100 places).
 * Each item has its own currency and a decimal string amount. No rounding.
 * deltaMinor is the item sum minus the declared subtotal, as an integer string.
 */
export function checkSubtotal(fixture) {
  const { currency, decimalPlaces, items, subtotal } = fixture ?? {};
  // Bound padding even if the fixture supplies an enormous scale.
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
      !Number.isInteger(decimalPlaces) || decimalPlaces < 0 || decimalPlaces > 100 ||
      !Array.isArray(items) || items.length === 0) {
    return { code: 'INVALID' };
  }

  const declared = minorUnits(subtotal, decimalPlaces);
  if (declared === null) return { code: 'INVALID' };

  let total = 0n;
  for (const item of items) {
    if (item?.currency !== currency) return { code: 'INVALID' };
    const amount = minorUnits(item.amount, decimalPlaces);
    if (amount === null) return { code: 'INVALID' };
    total += amount;
  }

  const delta = total - declared;
  return { code: delta === 0n ? 'MATCH' : 'MISMATCH', deltaMinor: delta.toString() };
}
