function basisPoints(value, unit) {
  if (typeof value !== 'string') return null;
  if (unit === 'bp') return /^[+-]?\d+$/.test(value) ? BigInt(value) : null;
  if (unit !== 'pct') return null;

  const match = /^([+-]?\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const [, whole, fraction = ''] = match;
  return BigInt(whole + fraction.padEnd(2, '0'));
}

/** Compare signed decimal strings exactly. One percentage point (pct) is 100 bp. */
export function compareBps(left, leftUnit, right, rightUnit) {
  const a = basisPoints(left, leftUnit);
  const b = basisPoints(right, rightUnit);
  if (a === null || b === null) return 'INVALID_INPUT';
  return a === b ? 'EQUAL' : 'UNEQUAL';
}
