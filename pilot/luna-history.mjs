import { readFile } from 'node:fs/promises';
import { describe } from '../analysis/pair-stats.mjs';
import { check, digest, hash, suite, suiteSha256 } from './freeze.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

const pinned = '209d2625e76a0af06a6a39d15d23dce13822d79ff6c2322e6acbd04ff25550fd';
const original = new URL('../examples/pilot/luna-history-v1.json', import.meta.url);
const keys = ['caseId', 'group', 'status', 'verdict', 'value', 'basis', 'references', 'latencyMs'];

export async function replayLunaHistory(path) {
  const load = async () => {
    if (path !== undefined) return readJson(path);
    const bytes = await readFile(original);
    return { doc: JSON.parse(bytes), sha256: hash(bytes) };
  };
  const { doc: snapshot, sha256 } = await load();
  check(sha256 === pinned, 'HISTORICAL_SNAPSHOT_MISMATCH');
  check(snapshot.schema === 'fundlix-luna-history-snapshot@1' &&
    snapshot.suiteSha256 === suiteSha256 && snapshot.selectionSha256 === digest(suite.selection),
    'HISTORICAL_SUITE_MISMATCH');
  const rows = {};
  for (const arm of ['fundlix', 'opencode']) {
    const source = snapshot.rows[arm];
    check(source.length === suite.evidence.length, 'HISTORICAL_ORDER');
    rows[arm] = source.map((row, index) => {
      const { caseId, group } = suite.evidence[index];
      check(Object.keys(row).length === keys.length && keys.every(key => Object.hasOwn(row, key)) &&
        row.caseId === caseId && row.group === group, 'HISTORICAL_ORDER');
      return { ...row, costMicrosUsd: null };
    });
  }
  const overall = describe(rows.fundlix, rows.opencode);
  const pairs = rows.fundlix.map((left, i) => {
    const right = rows.opencode[i], onRecord = !snapshot.openCodeUnverified.includes(left.caseId);
    const show = ({ status, verdict, value, basis, references, latencyMs }) =>
      ({ status, verdict, value, basis, references, latencyMs, costMicrosUsd: null });
    const outcome = left.verdict === 'unscored' || right.verdict === 'unscored' ? 'unpaired'
      : left.verdict === right.verdict ? (left.verdict === 'pass' ? 'bothPass' : 'bothFail')
      : left.verdict === 'pass' ? 'fundlixOnly' : 'openCodeOnly';
    return { caseId: left.caseId, group: left.group, outcome,
      fundlix: { ...show(left), returnedModelVerified: true },
      opencode: { ...show(right), returnedModelVerified: onRecord } };
  });
  return {
    schema: 'fundlix-luna-history-replay@1', evidenceType: 'public-historical-summary',
    reranModels: false, regradedOriginals: false, independentlyVerifiedUpstream: false,
    comparableAsControlledExperiment: false, releaseEvidence: false,
    provenance: { sourceRevision: snapshot.sourceRevision, snapshotSha256: pinned,
      suiteSha256: snapshot.suiteSha256, selectionSha256: snapshot.selectionSha256,
      evalRevision: snapshot.evalRevision, fundlixRevision: snapshot.fundlixRevision,
      openCodeVersion: snapshot.openCodeVersion, requestedModel: snapshot.requestedModel },
    overall, pairs
  };
}
