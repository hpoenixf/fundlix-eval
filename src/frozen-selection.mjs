// Deterministic public case selection. No dispatch, model, or private-export support.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { prepareSelection, selectedCases, selectionJson, planFromSelection, assertSelectionMatch } from './selection-plan.mjs';

const schema = 'fundlix-eval-frozen-selection@1';
const alpha = (a,b) => (a<b?-1:a>b?1:0);
const sha = x => typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const require = (ok,code) => {if (!ok) throw Error(code);};

const canonicalHash = x => hash(selectionJson(x));
export { selectionJson };

export function freezeSelection(book, plan, seed) {
  const { inputs, finish }=prepareSelection(book,plan,seed);
  return finish(inputs.map(hash));
}

export function verifySelection(selection, book) {
  const plan=planFromSelection(selection);
  assertSelectionMatch(isDeepStrictEqual(freezeSelection(book,plan,selection.seed),selection));
  return selectedCases(book, selection);
}

export function selectionProof(selection, originalBook, appliedBook, records) {
  const chosen=verifySelection(selection,originalBook);
  const byCase=new Map(records.map(r=>[r.caseId,r]));
  require(records.length===chosen.length && byCase.size===chosen.length &&
    chosen.every(c=>byCase.get(c.id)?.promptSha256===hash(c.prompt) &&
      byCase.get(c.id).caseVersion===c.version && byCase.get(c.id).rubricVersion===c.rubric.version),
    'SELECTION_RUN_MANIFEST_MISMATCH');
  const applied=chosen.map(c=>({id:c.id,rubric:appliedBook.cases.find(a=>a.id===c.id).rubric}));
  return {schema,sha256:canonicalHash(selection),appliedRubricSha256:canonicalHash(applied),
    caseIds:chosen.map(c=>c.id)};
}

export function pairFrozen(left, right, { includeOutcomeBreakdown = false } = {}) {
  const parse=({result,resultSha256,provenance})=>{
    const s=provenance.selection;
    require(result?.schema==='fundlix-eval-result@1' && provenance.resultSha256===resultSha256 &&
      ['synthetic-fixture','operator-capture'].includes(provenance.sourceType) &&
      s?.schema===schema && sha(s.sha256) &&
      sha(s.appliedRubricSha256) && Array.isArray(s.caseIds) && Array.isArray(result.results) &&
      s.caseIds.length>0 && s.caseIds.length===result.results.length && new Set(s.caseIds).size===s.caseIds.length &&
      isDeepStrictEqual(s.caseIds,[...result.results].map(r=>r.caseId).sort(alpha)),
      'INVALID_OR_UNBOUND_SCORE');
    const rows=[...result.results].sort((a,b)=>alpha(a.caseId,b.caseId));
    require(rows.every(r=>['pass','fail','blocked','unscored'].includes(r.verdict)),'INVALID_OR_UNBOUND_SCORE');
    return {s,rows,sourceType:provenance.sourceType};
  };
  const a=parse(left), b=parse(right);
  require(a.s.sha256===b.s.sha256 && isDeepStrictEqual(a.s.caseIds,b.s.caseIds),'PAIR_SELECTION_MISMATCH');
  require(a.sourceType===b.sourceType,'PAIR_SOURCE_TYPE_MISMATCH');
  require(a.s.appliedRubricSha256===b.s.appliedRubricSha256 &&
    a.rows.every((r,i)=>r.caseVersion===b.rows[i].caseVersion && r.rubricVersion===b.rows[i].rubricVersion),
    'PAIR_RUBRIC_MISMATCH');
  const counts=rows=>Object.fromEntries(['pass','fail','blocked','unscored'].map(
    verdict=>[verdict,rows.filter(r=>r.verdict===verdict).length]));
  const pair = {schema:'fundlix-eval-paired-score@1',selectionSha256:a.s.sha256,appliedRubricSha256:a.s.appliedRubricSha256,
    total:a.rows.length,scoredOnBoth:a.rows.filter((r,i)=>r.verdict!=='unscored'&&b.rows[i].verdict!=='unscored').length,
    left:{sourceType:a.sourceType,...counts(a.rows)},right:{sourceType:b.sourceType,...counts(b.rows)}};
  // Keep historical pilot report bytes unchanged; the CLI opts into the additive breakdown.
  if (includeOutcomeBreakdown) {
    const breakdown = {bothPass:0,leftWins:0,rightWins:0,neitherPass:0,unpaired:0};
    for (const [i, row] of a.rows.entries()) {
      const x = row.verdict, y = b.rows[i].verdict;
      if (x === 'unscored' || y === 'unscored') breakdown.unpaired++;
      else if (x === 'pass' && y === 'pass') breakdown.bothPass++;
      else if (x === 'pass') breakdown.leftWins++;
      else if (y === 'pass') breakdown.rightWins++;
      else breakdown.neitherPass++;
    }
    pair.outcomeBreakdown = breakdown;
  }
  return pair;
}
