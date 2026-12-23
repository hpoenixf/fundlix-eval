// Deterministic public case selection. No dispatch, model, or private-export support.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { evaluate } from './evaluate.mjs';

const schema = 'fundlix-eval-frozen-selection@1';
const planSchema = 'fundlix-eval-strata@1';
const alpha = (a,b) => (a<b?-1:a>b?1:0);
const id = x => typeof x==='string' && /^[a-z][a-z0-9-]{0,63}$/.test(x);
const sha = x => typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const object = x => x!==null && typeof x==='object' && !Array.isArray(x);
const shape = (x,fields) => object(x) && Object.keys(x).length===fields.length && fields.every(k=>Object.hasOwn(x,k));
const require = (ok,code) => {if (!ok) throw Error(code);};

function ordered(x) {
  if (Array.isArray(x)) return x.map(ordered);
  if (object(x)) return Object.fromEntries(Object.keys(x).sort(alpha).map(k=>[k,ordered(x[k])]));
  return x;
}
export const selectionJson = x => JSON.stringify(ordered(x),null,2)+'\n';
const canonicalHash = x => hash(selectionJson(x));
const byId = (a,b) => alpha(a.id,b.id);

export function freezeSelection(book, plan, seed) {
  require(typeof seed==='string' && /^[A-Za-z0-9._-]{1,128}$/.test(seed),'INVALID_SELECTION_SEED');
  evaluate(book,{schema:'fundlix-eval-answers@1',answers:[]});
  const versions = new Set(book.cases.map(c=>c.rubric.version));
  // evaluate() already validates each rubric version. The selection records one shared revision,
  // independent of the two built-in native smoke books.
  require(versions.size===1,'MIXED_OR_UNSUPPORTED_RUBRIC');
  require(shape(plan,['schema','strata']) && plan.schema===planSchema && Array.isArray(plan.strata) &&
    plan.strata.length>=1 && plan.strata.length<=200,'INVALID_STRATA_PLAN');
  const cases = new Map(book.cases.map(c=>[c.id,c])), used = new Set(), unique = new Set();
  const strata = plan.strata.map(row=>{
    require(shape(row,['id','count','candidates']) && id(row.id) && !unique.has(row.id) &&
      Number.isInteger(row.count) && row.count>0 && row.count<=200 && Array.isArray(row.candidates) &&
      row.candidates.length<=200,'INVALID_STRATUM');
    unique.add(row.id);
    require(row.candidates.length>=row.count,'MISSING_STRATUM_COVERAGE');
    for (const c of row.candidates) {
      require(id(c) && cases.has(c),'STRATUM_CASE_UNAVAILABLE');
      require(!used.has(c),'DUPLICATE_STRATUM_CASE');
      used.add(c);
    }
    const candidates=[...row.candidates].sort(alpha);
    const ranked=candidates.map(c=>[hash(JSON.stringify([schema,seed,row.id,c])),c])
      .sort(([a,x],[b,y])=>alpha(a,b)||alpha(x,y));
    const selected=ranked.slice(0,row.count).map(([,c])=>c).sort(alpha);
    return {id:row.id,count:row.count,candidates,selected};
  }).sort(byId);
  const canonicalBook={...book,cases:[...book.cases].sort(byId)};
  return {schema,seed,casebookSha256:canonicalHash(canonicalBook),rubricVersion:book.cases[0].rubric.version,strata};
}

export function verifySelection(selection, book) {
  require(selection?.schema===schema && Array.isArray(selection.strata) &&
    selection.strata.every(s=>shape(s,['id','count','candidates','selected'])),'INVALID_FROZEN_SELECTION');
  const plan={schema:planSchema,strata:selection.strata.map(({id,count,candidates})=>({id,count,candidates}))};
  require(isDeepStrictEqual(freezeSelection(book,plan,selection.seed),selection),'FROZEN_SELECTION_MISMATCH');
  const selected=new Set(selection.strata.flatMap(s=>s.selected));
  return [...book.cases].filter(c=>selected.has(c.id)).sort(byId);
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
