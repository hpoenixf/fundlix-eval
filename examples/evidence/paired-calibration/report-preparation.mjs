// Reporting contract for a possible later reviewed run. This is not an evaluator or a freeze.
const strictStates = Object.freeze(['matched', 'unmatched', 'vetoed', 'not-assessed']);
const humanStates = Object.freeze(['correct', 'incorrect', 'not-reviewed', 'reviewer-disagreement', 'not-reviewable']);
const comparisons = Object.freeze(['aligned', 'human-correct-reference-missed', 'reference-match-human-incorrect']);

export function reportingPolicy() {
  return {
    schema: 'fundlix-paired-report-preparation@1',
    strictReference: [...strictStates],
    humanSemanticReview: [...humanStates],
    crossAxisComparison: [...comparisons, null],
    requiredIndependentReviews: 2,
    inferHumanVerdictFromReference: false,
    missingOriginalIsModelError: false,
    formalRunAuthorized: false
  };
}

// A future operator must supply validated independent review receipts for the same original.
// The projector consumes labels only and cannot authenticate reviewers or grant run authority.
export function projectReportRow({ hasOriginal, strictReference, independentVotes }) {
  if (typeof hasOriginal !== 'boolean' || !strictStates.includes(strictReference) ||
      !Array.isArray(independentVotes) || independentVotes.length > 2 ||
      Array.from(independentVotes).some(vote => vote !== 'correct' && vote !== 'incorrect') ||
      (!hasOriginal && (strictReference !== 'not-assessed' || independentVotes.length !== 0))) {
    throw Error('PAIRED_REVIEW_INPUT');
  }
  const humanSemanticReview = !hasOriginal ? 'not-reviewable'
    : independentVotes.length < 2 ? 'not-reviewed'
    : independentVotes[0] === independentVotes[1] ? independentVotes[0] : 'reviewer-disagreement';
  let crossAxisComparison = null;
  if (strictReference !== 'not-assessed' && ['correct', 'incorrect'].includes(humanSemanticReview)) {
    const matched = strictReference === 'matched';
    const correct = humanSemanticReview === 'correct';
    crossAxisComparison = matched === correct ? 'aligned'
      : correct ? 'human-correct-reference-missed' : 'reference-match-human-incorrect';
  }
  return { hasOriginal, strictReference, humanSemanticReview, crossAxisComparison };
}

const hudCase = 'fha-2023-annual-mip-basis-point-conversion';
const hudOriginal = 'https://www.hud.gov/sites/default/files/OCHCO/documents/2023-05hsgml.pdf';
const hudExcerptSha = '36bb9a9a0d779331c8975ffb4f53ef7d587db6bea36af4ec9d7d54eb22abae4e';

// This alternate access path is reviewer metadata only, never an alternate excerpt or a second producer.
export function sourceReviewAccess(caseId, sources) {
  if (caseId !== hudCase) return null;
  const source = sources.find(row => row.id === 'hud-ml-2023-05-annual-mip');
  if (source?.url !== hudOriginal || source.textSha256 !== hudExcerptSha) throw Error('PAIRED_SOURCE_ACCESS_BINDING');
  return {
    sourceId: source.id,
    textSha256: source.textSha256,
    archiveUrl: 'https://archives.hud.gov/news/2024/2023-05hsgml.pdf#page=3',
    documentId: 'HUD Mortgagee Letter 2023-05',
    locator: 'PDF page 3, Annual Mortgage Insurance Premium, Mortgage Term of More Than 15 Years',
    disclosedOn: '2023-02-22',
    disclosureUrl: 'https://archives.hud.gov/news/2023/pr23-041.cfm',
    effectiveFrom: '2023-03-20',
    archiveIsNewDisclosure: false,
    rights: {
      basis: 'US federal agency work; facts paraphrased, excluding logo, table reproduction and third-party content',
      reference: 'https://uscode.house.gov/us/usc/t17/s105/'
    }
  };
}
