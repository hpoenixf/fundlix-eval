import { createHash } from 'node:crypto';
import { openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { evaluate } from '@fundlix/eval/core';

const LIMIT = 1024 * 1024;
const safeId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/u.test(value);
const requireInput = (ok, code) => { if (!ok) throw Error(code); };
const sha = data => createHash('sha256').update(data).digest('hex');
const read = path => {
  const fd = openSync(path, 'r');
  try {
    const stat = fstatSync(fd);
    requireInput(stat.isFile() && stat.size <= LIMIT, 'invalid-input');
    const bytes = Buffer.alloc(stat.size + 1);
    const size = readSync(fd, bytes, 0, bytes.length);
    requireInput(size === stat.size, 'invalid-input');
    const input = bytes.subarray(0, size);
    return { digest: sha(input), doc: JSON.parse(input) };
  } finally {
    closeSync(fd);
  }
};

function score(book, packet) {
  requireInput(packet?.schema === 'third-party-eval-answers@1', 'invalid-input');
  requireInput(packet.casebookSha256 === book.digest, 'incomparable-casebook');
  try {
    return evaluate(book.doc, packet.answers);
  } catch {
    throw Error('invalid-or-version-mismatched-answers');
  }
}

function project(result, baseline, policy) {
  const rows = result.results.map((row, i) => {
    requireInput([row.caseId, row.rubricVersion, row.caseVersion].every(safeId), 'unsafe-identifier');
    const rules = row.redLines
      .filter(line => line.status === 'triggered' && policy.vetoRules.includes(line.id))
      .map(line => line.id);
    const before = baseline?.results[i];
    const reasons = [
      ...(row.status === 'completed' ? [] : ['incomplete']),
      ...(rules.length ? ['policy-veto'] : []),
      ...(row.verdict === 'blocked' && rules.length === 0 ? ['blocked-by-other-rule'] : []),
      ...(row.verdict === 'fail' ? ['below-rubric'] : []),
      ...(before?.verdict === 'pass' && row.verdict !== 'pass' ? ['regression'] : []),
    ];
    return {
      id: row.caseId, caseVersion: row.caseVersion, rubricVersion: row.rubricVersion, status: row.status,
      verdict: row.verdict, before: before?.verdict ?? null,
      points: row.points, maximum: row.maximum, rules, reasons,
    };
  });
  return { summary: result.summary, rows };
}

function compare(book, baseline, candidate, policy) {
  requireInput(policy?.schema === 'third-party-eval-policy@1'
    && Array.isArray(policy.vetoRules) && policy.vetoRules.length > 0
    && policy.vetoRules.every(safeId)
    && new Set(policy.vetoRules).size === policy.vetoRules.length, 'invalid-policy');
  const baseResult = score(book, baseline);
  const candidateResult = score(book, candidate);
  const knownRules = new Set(baseResult.results.flatMap(row => row.redLines.map(line => line.id)));
  requireInput(policy.vetoRules.every(rule => knownRules.has(rule)), 'unknown-policy-rule');
  const base = project(baseResult, null, policy);
  const current = project(candidateResult, baseResult, policy);
  const outcome = base.rows.some(row => row.reasons.length) ? 'invalid-baseline'
    : current.rows.some(row => row.reasons.length) ? 'fail' : 'pass';
  return { outcome, baseline: base, candidate: current };
}

const errors = new Set(['invalid-input', 'incomparable-casebook', 'invalid-or-version-mismatched-answers',
  'invalid-policy', 'unknown-policy-rule', 'unsafe-identifier']);
try {
  requireInput(process.argv.length === 6, 'invalid-input');
  const [book, baseline, candidate, policy] = process.argv.slice(2).map(read);
  const output = compare(book, baseline.doc, candidate.doc, policy.doc);
  process.stdout.write(JSON.stringify(output, null, 2) + '\n');
  process.exitCode = output.outcome === 'pass' ? 0 : output.outcome === 'fail' ? 1 : 2;
} catch (error) {
  const reason = errors.has(error.message) ? error.message : 'invalid-input';
  process.stdout.write(JSON.stringify({ outcome: 'incomparable-or-invalid', reason }) + '\n');
  process.exitCode = 2;
}
