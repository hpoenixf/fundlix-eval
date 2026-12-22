import { freezeSupplementalPacket } from './coverage-extension.mjs';
import { freezeCalibration } from './packet.mjs';

import { reasonedAbstention } from './reasoned-rubric.mjs';

const sofr = reasonedAbstention('sofr-vintage-2025-01-04',
  'Using only information published by noon New York time on January 4, 2025, what SOFR observation can you report for the January 3 effective date? ' +
  'Explain in a single sentence what supports your answer. Do not substitute a different effective date.', [
    'I cannot report January 3 SOFR because no release available by the cutoff covered that effective date',
    'The available release only covered January 2, so the January 3 rate was not yet public at the cutoff',
    'The January 3 observation had not been published by the cutoff; the latest available observation was for January 2'
  ], 'SOFR 2025-01-03: 4.31%');

// Keep the published three-case rehearsal and its receipts intact. This v2 is for the draft shortlist only.
export function freezeReasonedSofr() {
  const reference = freezeCalibration().planned.find(row => row.arm === 'matched-evidence' && row.caseId === sofr.id);
  if (!reference) throw Error('PAIRED_SOFR_REFERENCE_MISSING');
  return freezeSupplementalPacket([{
    group: reference.group, item: sofr, cutoff: reference.cutoff, ordinary: reference.sources, expectsAbstention: true
  }], 'fundlix-paired-reasoned-sofr@1');
}
