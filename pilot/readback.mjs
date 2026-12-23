// Public projections are recomputed from a plan and its private evidence.
import { isDeepStrictEqual } from 'node:util';
import { isMain } from '../src/is-main.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { check, digest, suite, suiteSha256 } from './freeze.mjs';
import { validate } from './evidence.mjs';
import { parse } from './report.mjs';

export function project(frozen, evidence) {
  const attempts = validate(frozen, evidence);
  const rows = frozen.tickets.map((ticket, i) => {
    const a = attempts[i];
    const refs = parse(a?.answer)?.[2].toUpperCase().split('+');
    const sources = suite.evidence[i].sources.map(s => ({
      id: s.id, sha256: s.sha256, published: s.published, available: s.available,
      page: s.page, span: [...s.span], returned: s.returned, total: s.total,
      truncated: s.total === null ? null : s.returned < s.total
    }));
    const known = refs && new Set(refs).size === refs.length &&
      refs.every(id => sources.some(s => s.id === id));
    return {
      ...ticket,
      status: a?.status ?? 'missing',
      answerSha256: a?.answerSha256 ?? null,
      sources,
      citedSourceIds: known ? refs : null,
      handling: a?.handling ?? null,
      usage: {
        amountMicros: a?.costMicrosUsd ?? null,
        currency: 'USD',
        evidence: a?.costEvidence ?? 'unknown'
      }
    };
  });
  return {
    schema: 'fundlix-pilot-readback@1', suiteSha256, asOf: suite.asOf,
    planSha256: digest(frozen), selectionSha256: frozen.selectionSha256,
    candidateSha256: digest(frozen.candidate), sourceType: frozen.candidate.sourceType,
    evidenceSha256: digest(evidence), observed: { ...evidence.observed },
    unknownReason: evidence.unknownReason, attestation: null, rows
  };
}

export function verify(frozen, evidence, saved) {
  const expected = project(frozen, evidence);
  check(isDeepStrictEqual(saved, expected), 'READBACK_MISMATCH');
  return { schema: 'fundlix-readback-check@1', readbackSha256: digest(expected),
    planned: expected.rows.length, attestation: null };
}

if (isMain(import.meta)) {
  try {
    const [command, ...paths] = process.argv.slice(2);
    check((command === 'export' && paths.length === 2) ||
      (command === 'verify' && paths.length === 3), 'USAGE');
    const docs = await Promise.all(paths.map(async p => (await readJson(p)).doc));
    process.stdout.write(selectionJson(command === 'export' ? project(...docs) : verify(...docs)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_READBACK_INPUT');
    process.exitCode = 2;
  }
}
