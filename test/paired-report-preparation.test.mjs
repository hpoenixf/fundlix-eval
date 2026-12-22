import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freezeCalibration } from '../examples/evidence/paired-calibration/packet.mjs';
import { freezeCoverageExtension } from '../examples/evidence/paired-calibration/coverage-extension.mjs';
import { freezeOriginalLookup } from '../examples/evidence/paired-calibration/original-lookup.mjs';
import { freezeMissingInputs } from '../examples/evidence/paired-calibration/missing-inputs.mjs';
import { freezeMarketBasis } from '../examples/evidence/paired-calibration/market-basis.mjs';
import { freezeReasonedSofr } from '../examples/evidence/paired-calibration/reasoned-sofr.mjs';
import { selectionReadiness } from '../examples/evidence/paired-calibration/selection-readiness.mjs';
import { projectReportRow, reportingPolicy, sourceReviewAccess } from '../examples/evidence/paired-calibration/report-preparation.mjs';

test('HUD archive is reviewer-only metadata bound to the same original excerpt and original date', () => {
  const packet = freezeMarketBasis();
  const task = packet.planned.find(row => row.caseId.startsWith('fha-') && row.arm === 'matched-evidence');
  const report = selectionReadiness();
  const rowsWithAccess = report.selected.filter(row => Object.hasOwn(row, 'sourceAccess'));
  assert.deepEqual(rowsWithAccess.map(({ caseId }) => caseId), [task.caseId]);
  const [row] = rowsWithAccess;
  const [source] = row.evidence;
  const note = row.sourceAccess;
  assert.equal(note.sourceId, source.id);
  assert.equal(note.textSha256, source.textSha256);
  assert.equal(note.archiveUrl, 'https://archives.hud.gov/news/2024/2023-05hsgml.pdf#page=3');
  assert.equal(note.disclosureUrl, 'https://archives.hud.gov/news/2023/pr23-041.cfm');
  assert.equal(note.disclosedOn, '2023-02-22');
  assert.equal(source.knownBy, '2023-02-23T05:00:00Z');
  assert.equal(note.effectiveFrom, '2023-03-20');
  assert.equal(note.archiveIsNewDisclosure, false);
  assert.match(note.rights.reference, /uscode\.house\.gov.*105/);
  assert.equal(report.selected.length, 15);
  assert.equal(report.frozen, false);
  assert.equal(report.formalRunAuthorized, false);
  assert.doesNotMatch(JSON.stringify(packet), /archives\.hud\.gov/);
  assert.throws(() => sourceReviewAccess(task.caseId, [{ ...source, textSha256: '0'.repeat(64) }]),
    /PAIRED_SOURCE_ACCESS_BINDING/);
});

test('strict reference, reviewer agreement and original availability stay separate', () => {
  const ready = selectionReadiness();
  assert.deepEqual(ready.reportingPolicy, reportingPolicy());
  assert.equal(ready.reportingPolicy.inferHumanVerdictFromReference, false);
  const show = (strictReference, independentVotes = [], hasOriginal = true) =>
    projectReportRow({ hasOriginal, strictReference, independentVotes });
  const outcomes = (report) => [report.strictReference, report.humanSemanticReview, report.crossAxisComparison];

  assert.deepEqual(outcomes(show('not-assessed', [], false)), ['not-assessed', 'not-reviewable', null]);
  assert.deepEqual(outcomes(show('unmatched')), ['unmatched', 'not-reviewed', null]);
  assert.deepEqual(outcomes(show('matched', ['incorrect'])), ['matched', 'not-reviewed', null]);
  assert.deepEqual(outcomes(show('matched', ['correct', 'incorrect'])), ['matched', 'reviewer-disagreement', null]);
  assert.deepEqual(outcomes(show('unmatched', ['correct', 'correct'])), ['unmatched', 'correct', 'human-correct-reference-missed']);
  assert.deepEqual(outcomes(show('vetoed', ['correct', 'correct'])), ['vetoed', 'correct', 'human-correct-reference-missed']);
  assert.deepEqual(outcomes(show('matched', ['incorrect', 'incorrect'])), ['matched', 'incorrect', 'reference-match-human-incorrect']);
  assert.deepEqual(outcomes(show('not-assessed', ['correct', 'correct'])), ['not-assessed', 'correct', null]);
  assert.deepEqual(outcomes(show('matched', ['correct', 'correct'])), ['matched', 'correct', 'aligned']);

  for (const f of [
    () => show('unmatched', [], false),
    () => show('not-assessed', ['correct'], false),
    () => show('matched', ['correct', 'correct', 'incorrect']),
    () => show('matched', new Array(2)),
    () => show('matched', ['correct', 'no-label']),
    () => show('incorrect') // strict outputs must not be interpreted as semantic truth
  ]) assert.throws(f, /PAIRED_REVIEW_INPUT/);
});

test('the reporting and access metadata preserve all six prior packet hashes', () => {
  assert.deepEqual([
    freezeCalibration(), freezeCoverageExtension(), freezeOriginalLookup(),
    freezeMissingInputs(), freezeMarketBasis(), freezeReasonedSofr()
  ].map(item => item.packetSha256), [
    '46b417f4e9fc04f8e0dd9d9ec13ad92a89c5dda414fb0a7aad0061c275ddd080',
    '4c2107e444f533414c571545350b6f420396e4d9ec67dd7367c358f5ba44b7a2',
    '49c5bf31c6e5283f39fef31fef65fc9c79b5ce36379defc904a50aa7eb48fee4',
    '3467b57b139e85114cd7b71fc4096fb6e55175c648a294a4ff4ba1258ceeece9',
    '96c3832fee9d3ed3fc5efa5b6fd8fd4a6717056d2ad29a7b51ef657e246d5de0',
    '0197795ea8d39584d9b5daa2b329d8158847342dafcb7fcfc1c1dc8aad1ebf16'
  ]);
});
