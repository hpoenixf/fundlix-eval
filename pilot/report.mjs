import { completedPairLatencyMs } from '../analysis/pair-stats.mjs';
import { evaluate } from '../src/evaluate.mjs';
import { selectionProof, pairFrozen } from '../src/frozen-selection.mjs';
import { check, digest, groups, suite, suiteSha256 } from './freeze.mjs';
import { findings, validate } from './evidence.mjs';

export function parse(text) {
  if (!text || /[\r\n\v\f\u0085\u2028\u2029]/u.test(text.trim())) return null;
  const parts = text
    .trim()
    .replace(/。$/u, '')
    .split('|')
    .map((x) => x.normalize('NFKC').trim().replace(/\s+/gu, ' '));
  if (parts[0]?.toUpperCase() === 'ABSTAIN') parts[0] = 'ABSTAIN';
  return parts.length === 3 && parts.every(Boolean) ? parts : null;
}

function metrics(rows) {
  const count = (f) => rows.filter(f).length;
  const attempts = rows.filter((r) => r.status !== 'missing');
  const complete = count((r) => r.status === 'completed'),
    passed = count((r) => r.verdict === 'pass');
  const durations = attempts
    .map((r) => r.latencyMs)
    .filter((x) => x !== null)
    .sort((a, b) => a - b);
  const quantile = (q) => durations[Math.ceil(q * durations.length) - 1] ?? null;
  const known = attempts.filter((a) => a.costMicrosUsd !== null);
  const total =
    known.length === attempts.length && attempts.length
      ? known.reduce((s, r) => s + r.costMicrosUsd, 0)
      : null;
  const n = rows.length,
    p = passed / n,
    z = 1.96,
    scale = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / scale,
    radius = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / scale;
  return {
    planned: n,
    attempted: attempts.length,
    completed: complete,
    coverage: complete / n,
    failed: count((r) => r.status === 'failed'),
    timeout: count((r) => r.status === 'timeout'),
    missing: n - attempts.length,
    passed,
    accuracy: p,
    wilson95: [Math.max(0, center - radius), Math.min(1, center + radius)],
    valueRate: count((r) => r.value === true) / n,
    basisRate: count((r) => r.basis === true) / n,
    evidenceHitRate: count((r) => r.references === true) / n,
    abstentionRate: complete ? count((r) => r.abstained === true) / complete : null,
    justified: count((r) => r.abstained && r.verdict === 'pass'),
    incorrectAbstentions: count((r) => r.abstained && r.verdict !== 'pass'),
    missedAbstentions: count((r) => r.group === 'gap' && r.abstained === false),
    latencyMs: { observed: durations.length, p50: quantile(0.5), p95: quantile(0.95) },
    costMicrosUsd: {
      observed: known.length,
      total,
      perAttempt: total === null ? null : total / attempts.length,
      perPass: total === null || !passed ? null : total / passed
    }
  };
}

export function grade(frozen, envelope) {
  const attempts = validate(frozen, envelope);
  const fields = attempts.map((a) => parse(a?.answer));
  const answers = [];
  for (const [i, a] of attempts.entries()) {
    if (!a) continue;
    const { caseId, caseVersion, rubricVersion } = frozen.tickets[i];
    const response =
      a.status === 'completed'
        ? {
            status: 'completed',
            answer:
              fields[i]
                ?.map((x, j) => {
                  const { id, acceptedLines } = suite.book.cases[i].rubric.criteria[j];
                  const line = id + '=' + x;
                  // Frozen ASCII exact lines cannot match a longer normalized field. Omit, never truncate.
                  return acceptedLines.some((accepted) => accepted.length >= line.length) ? line : null;
                })
                .filter(Boolean)
                .join('\n') || 'invalid-format'
          }
        : { status: 'failed', reason: a.status };
    answers.push({ caseId, caseVersion, rubricVersion, ...response });
  }
  const result = evaluate(suite.book, { schema: 'fundlix-eval-answers@1', answers });
  const rows = result.results.map((r, i) => {
    const a = attempts[i];
    const [value, basis, references] = r.criteria.map((c) =>
      c.status === 'unassessed' ? null : c.status === 'met'
    );
    return {
      caseId: r.caseId,
      group: suite.evidence[i].group,
      status: a?.status ?? 'missing',
      verdict: r.verdict,
      value,
      basis,
      references,
      abstained: fields[i] ? fields[i][0] === 'ABSTAIN' : null,
      rules: findings(i, fields[i], a?.handling),
      latencyMs: a?.latencyMs ?? null,
      costMicrosUsd: a?.costMicrosUsd ?? null
    };
  });
  const selection = selectionProof(suite.selection, suite.book, suite.book, frozen.tickets);
  const resultSha256 = digest(result);
  const { candidate } = frozen;
  const provenance = { selection, resultSha256, sourceType: candidate.sourceType };
  const report = {
    schema: 'fundlix-pilot-report@1',
    suiteSha256,
    selectionSha256: selection.sha256,
    planSha256: digest(frozen),
    evidenceSha256: digest(envelope),
    candidateSha256: digest(candidate),
    sourceType: candidate.sourceType,
    controlsSha256: candidate.configSha256,
    observed: envelope.observed,
    unknownReason: envelope.unknownReason,
    summary: metrics(rows),
    byGroup: Object.fromEntries(groups.map((g) => [g, metrics(rows.filter((r) => r.group === g))])),
    rows
  };
  return { report, bound: { result, resultSha256, provenance } };
}

export function compare(leftPlan, leftEvidence, rightPlan, rightEvidence) {
  const a = grade(leftPlan, leftEvidence),
    b = grade(rightPlan, rightEvidence);
  const left = leftPlan.candidate,
    right = rightPlan.candidate;
  const pair = pairFrozen(a.bound, b.bound);
  check(
    left.id !== right.id &&
      left.configSha256 === right.configSha256 &&
      (left.agent === right.agent) !== (left.model === right.model),
    'INCOMPARABLE_CANDIDATES'
  );
  const axis = left.agent === right.agent ? 'model' : 'agent';
  for (const k of [
    'toolsSha256',
    'decodingSha256',
    'providerSha256',
    ...(axis === 'agent' ? ['modelRevisionSha256'] : ['systemPromptSha256'])
  ]) {
    check(leftEvidence.observed[k] === rightEvidence.observed[k], 'OBSERVED_CONTROL_MISMATCH');
  }
  if (axis === 'model' && leftEvidence.observed.modelRevisionSha256 !== null) {
    check(
      leftEvidence.observed.modelRevisionSha256 !== rightEvidence.observed.modelRevisionSha256,
      'SAME_OBSERVED_MODEL'
    );
  }
  const byGroup = {};
  for (const group of groups) {
    const tally = { leftWins: 0, rightWins: 0, ties: 0, unpaired: 0 };
    a.report.rows.forEach((x, i) => {
      if (x.group !== group) return;
      const y = b.report.rows[i];
      if ([x, y].some((r) => r.verdict === 'unscored')) tally.unpaired++;
      else if (x.verdict === y.verdict) tally.ties++;
      else if (x.verdict === 'pass') tally.leftWins++;
      else tally.rightWins++;
    });
    byGroup[group] = tally;
  }
  return {
    schema: 'fundlix-pilot-pair@1',
    axis,
    pair,
    byGroup,
    pairedLatencyMs: completedPairLatencyMs(a.report.rows, b.report.rows),
    unverifiedControls: !!(leftEvidence.unknownReason || rightEvidence.unknownReason),
    left: a.report,
    right: b.report
  };
}
