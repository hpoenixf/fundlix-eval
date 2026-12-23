import { check, suite } from '../pilot/freeze.mjs';

const fraction = (a, b) => (b ? a / b : null);
function binomial(n, k, p) {
  let total = 0,
    choose = 1;
  for (let i = 0; i <= k; i++) {
    total += choose * p ** i * (1 - p) ** (n - i);
    choose = (choose * (n - i)) / (i + 1);
  }
  return total;
}

// Invert the binomial CDF for the right-hand share of discordant pairs.
function upper(n, k) {
  if (k === n) return 1;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (binomial(n, k, mid) > 0.025) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function arm(rows) {
  const passed = rows.filter((x) => x.verdict === 'pass').length;
  const missingOutcome = rows.filter((x) => x.verdict === 'unscored').length;
  const attempted = rows.filter((x) => x.status !== 'missing');
  const times = attempted
    .map((x) => x.latencyMs)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const costs = attempted.map((x) => x.costMicrosUsd).filter(Number.isInteger);
  const at = (q) => times[Math.ceil(q * times.length) - 1] ?? null;
  return {
    planned: rows.length,
    attempted: attempted.length,
    passed,
    missingOutcome,
    plannedRate: passed / rows.length,
    observedRate: fraction(passed, rows.length - missingOutcome),
    bounds: [passed / rows.length, (passed + missingOutcome) / rows.length],
    latencyMs: { observed: times.length, p50: at(0.5), p95: at(0.95) },
    costMicrosUsd: {
      observed: costs.length,
      total:
        costs.length > 0 && costs.length === attempted.length
          ? costs.reduce((a, b) => a + b, 0)
          : null
    }
  };
}

// Both callers validate case order and telemetry before calculating deltas.
export function completedPairLatencyMs(left, right) {
  const deltas = [];
  let incomplete = 0, missingLatency = 0;
  for (const [i, a] of left.entries()) {
    const b = right[i];
    if (a.status !== 'completed' || b.status !== 'completed') incomplete++;
    else if (a.latencyMs === null || b.latencyMs === null) missingLatency++;
    else deltas.push(b.latencyMs - a.latencyMs);
  }
  deltas.sort((a, b) => a - b);
  const at = (q) => deltas[Math.ceil(q * deltas.length) - 1] ?? null;
  return {
    planned: left.length, incomplete, missingLatency, observed: deltas.length,
    rightFaster: deltas.filter((d) => d < 0).length,
    tied: deltas.filter((d) => d === 0).length,
    rightSlower: deltas.filter((d) => d > 0).length,
    rightMinusLeftMs: { p50: at(0.5), p95: at(0.95) }
  };
}

export function describe(a, b) {
  check(
    Array.isArray(a) &&
      Array.isArray(b) &&
      a.length > 0 &&
      a.length === b.length &&
      a.length <= suite.book.cases.length,
    'INCOMPATIBLE_ROWS'
  );
  const seen = new Set();
  let leftWins = 0,
    rightWins = 0,
    bothPass = 0,
    bothFail = 0,
    unpaired = 0;
  for (const [i, x] of a.entries()) {
    const y = b[i];
    check(
      x.caseId === y.caseId &&
        typeof x.caseId === 'string' &&
        !seen.has(x.caseId) &&
        x.group === y.group,
      'PAIR_ID'
    );
    seen.add(x.caseId);
    for (const row of [x, y]) {
      check(
        row.status === 'completed'
          ? ['pass', 'fail'].includes(row.verdict)
          : ['failed', 'missing', 'timeout'].includes(row.status) && row.verdict === 'unscored',
        'OUTCOME_STATE'
      );
      for (const v of [row.latencyMs, row.costMicrosUsd])
        check(
          v === null ||
            (row.status !== 'missing' && Number.isSafeInteger(v) && v >= 0 && v <= 1e12),
          'TELEMETRY'
        );
    }
    if (x.verdict === 'unscored' || y.verdict === 'unscored') unpaired++;
    else if (x.verdict !== y.verdict) {
      if (x.verdict === 'pass') leftWins++;
      else rightWins++;
    } else if (x.verdict === 'pass') bothPass++;
    else bothFail++;
  }
  const left = arm(a),
    right = arm(b),
    both = a.length - unpaired,
    d = leftWins + rightWins;
  return {
    left,
    right,
    both,
    unpaired,
    leftWins,
    rightWins,
    bothPass,
    bothFail,
    pairedLatencyMs: completedPairLatencyMs(a, b),
    rightMinusLeft: {
      planned: (right.passed - left.passed) / a.length,
      paired: fraction(rightWins - leftWins, both),
      bounds: [
        (right.passed - left.passed - left.missingOutcome) / a.length,
        (right.passed + right.missingOutcome - left.passed) / a.length
      ]
    },
    discordant: d,
    rightShare: fraction(rightWins, d),
    rightShareExact95: d ? [1 - upper(d, leftWins), upper(d, rightWins)] : null,
    mcnemarExactTwoSided: d
      ? Math.min(1, 2 * binomial(d, Math.min(leftWins, rightWins), 0.5))
      : null
  };
}
