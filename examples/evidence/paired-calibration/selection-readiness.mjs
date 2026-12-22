import { readFileSync } from 'node:fs';
import { isMain } from '../../../src/is-main.mjs';
import { freezeCalibration } from './packet.mjs';
import { freezeCoverageExtension } from './coverage-extension.mjs';
import { freezeOriginalLookup } from './original-lookup.mjs';
import { freezeMissingInputs } from './missing-inputs.mjs';
import { freezeMarketBasis } from './market-basis.mjs';
import { freezeReasonedSofr } from './reasoned-sofr.mjs';
import { reportingPolicy, sourceReviewAccess } from './report-preparation.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const policy = read('./selection-plan.json');
const categories = ['original-source', 'calculation-basis', 'insufficient-evidence'];
const byId = (a, b) => a.caseId < b.caseId ? -1 : a.caseId > b.caseId ? 1 : 0;

export function selectionReadiness(plan = policy) {
  const packet = freezeCalibration();
  const reasonedSofr = freezeReasonedSofr();
  const packetsByBinding = {
    coveragePacketSha256: freezeCoverageExtension(),
    originalLookupPacketSha256: freezeOriginalLookup(),
    missingInputsPacketSha256: freezeMissingInputs(),
    marketBasisPacketSha256: freezeMarketBasis(),
    reasonedSofrPacketSha256: reasonedSofr
  };
  const supplemental = Object.values(packetsByBinding);
  const bindings = Object.fromEntries(Object.entries(packetsByBinding)
    .map(([key, { packetSha256 }]) => [key, packetSha256]));
  if (plan.schema !== policy.schema || plan.setupPacketSha256 !== packet.packetSha256 ||
      Object.entries(bindings).some(([key, hash]) => plan[key] !== hash) ||
      categories.some(group => plan.quotas[group] !== 5)) {
    throw Error('PAIRED_SELECTION_PLAN_MISMATCH');
  }
  // Do not read historical scores. The rehearsal still owns its original
  // cutoff evidence; the shortlist selects the explicitly revised SOFR rubric.
  const setupPairs = packet.planned.filter(row => row.arm === 'matched-evidence');
  const [replacementSofr] = reasonedSofr.book.cases;
  const paired = [...setupPairs.filter(row => row.caseId !== replacementSofr.id),
    ...supplemental.flatMap(({ planned }) => planned.filter(row => row.arm === 'matched-evidence'))];
  const byCase = new Map(paired.map(row => [row.caseId, row]));
  if (byCase.size !== paired.length) throw Error('PAIRED_SELECTION_DUPLICATE_PACKET_CASE');
  const inventory = new Set([...new Set(setupPairs.map(row => row.group))]
    .flatMap(group => read('../' + group + '/cases.json').cases.map(row => row.id))
    .concat(supplemental.flatMap(({ book }) => book.cases.map(row => row.id))));
  const seen = new Set(), candidates = [], excluded = [];
  for (const { caseId, categories: labels, coverage } of [...plan.proposals].sort(byId)) {
    if (!inventory.has(caseId) || seen.has(caseId))
      throw Error('PAIRED_SELECTION_UNKNOWN_OR_DUPLICATE_ID');
    seen.add(caseId);
    const unique = [...new Set(labels)];
    if (unique.some(label => !categories.includes(label)) ||
        coverage.some(tag => !policy.coverage.includes(tag)))
      throw Error('PAIRED_SELECTION_CLASSIFICATION_INVALID');
    if (unique.length !== 1 || !byCase.has(caseId)) {
      excluded.push({ caseId, reason: unique.length > 1 ? 'ambiguous-category'
        : unique.length === 0 ? 'category-not-declared' : 'paired-packet-not-prepared' });
      continue;
    }
    const { cutoff, group, sources, caseVersion, rubricVersion, questionSha256, scoringSha256,
      evidenceSha256 } = byCase.get(caseId);
    const sourceAccess = sourceReviewAccess(caseId, sources);
    candidates.push({
      caseId, category: unique[0], sourceFamily: group, coverage,
      cutoff, caseVersion, rubricVersion, questionSha256, scoringSha256, evidenceSha256,
      evidence: sources.map(({ id, knownBy, url, locator, textSha256 }) =>
        ({ id, knownBy, url, locator, textSha256 })),
      ...(sourceAccess ? { sourceAccess } : {})
    });
  }
  const selected = [], usedFamilies = new Set();
  const strata = categories.map(category => {
    const quota = plan.quotas[category], setupIds = [];
    for (const row of candidates.filter(item => item.category === category)) {
      if (usedFamilies.has(row.sourceFamily) || setupIds.length === quota) {
        excluded.push({ caseId: row.caseId,
          reason: usedFamilies.has(row.sourceFamily) ? 'source-family-already-represented' : 'above-quota' });
      } else {
        usedFamilies.add(row.sourceFamily);
        setupIds.push(row.caseId);
        selected.push(row);
      }
    }
    return { category, quota, setupIds, missing: quota - setupIds.length };
  });
  const missingCoverage = policy.coverage.filter(tag =>
    !selected.some(row => row.coverage.includes(tag)));
  const pilot = read('../../pilot/finance-v1.json');
  return {
    schema: 'fundlix-paired-selection-readiness@1',
    setupPacketSha256: packet.packetSha256,
    ...bindings,
    state: strata.some(row => row.missing > 0) || missingCoverage.length
      ? 'underfilled' : 'awaiting-independent-freeze',
    frozen: false, formalRunAuthorized: false,
    reportingPolicy: reportingPolicy(),
    selected, strata, missingCoverage,
    unclassifiedPublicProbeIds: [...inventory].filter(id => !seen.has(id)).sort(),
    excludedProposals: excluded.sort(byId),
    rights: { scope: 'existing public facts and short paraphrases only',
      fullPageRepublicationAssumed: false, fullBenchmarkReview: 'not-completed' },
    historicalPilot: {
      counts: Object.fromEntries(['lookup', 'calculation', 'gap'].map(group =>
        [group, pilot[group].length])),
      included: false, reason: 'fictional source text already supplied in historical prompts'
    }
  };
}

if (isMain(import.meta)) console.log(JSON.stringify(selectionReadiness(), null, 2));
