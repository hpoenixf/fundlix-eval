// Shared by the CLI and the offline browser workbench. No Node or DOM dependency.
import { evaluate } from './evaluate.mjs';
const schema = 'fundlix-eval-frozen-selection@1';
const planSchema = 'fundlix-eval-strata@1';
const alpha = (a,b) => (a<b?-1:a>b?1:0);
const id = x => typeof x==='string' && /^[a-z][a-z0-9-]{0,63}$/.test(x);
const object = x => x!==null && typeof x==='object' && !Array.isArray(x);
const shape = (x,fields) => object(x) && Object.keys(x).length===fields.length && fields.every(k=>Object.hasOwn(x,k));
const require = (ok,code) => {if (!ok) throw Error(code);};

function ordered(x) {
  if (Array.isArray(x)) return x.map(ordered);
  if (object(x)) return Object.fromEntries(Object.keys(x).sort(alpha).map(k=>[k,ordered(x[k])]));
  return x;
}
export const selectionJson = x => JSON.stringify(ordered(x),null,2)+'\n';
const byId = (a,b) => alpha(a.id,b.id);

// Reuse the deterministic, order-independent digest ranking in offline research.
export function rankedSample(candidates, digests, count) {
  require(candidates.length===digests.length && digests.every(x=>/^[a-f0-9]{64}$/.test(x)) &&
    Number.isInteger(count) && count>=0 && count<=candidates.length,'INVALID_SELECTION_DIGEST');
  return candidates.map((c,i)=>[digests[i],c]).sort(([a,x],[b,y])=>alpha(a,b)||alpha(x,y))
    .slice(0,count).map(([,c])=>c).sort(alpha);
}

export function prepareSelection(book, plan, seed) {
  require(typeof seed==='string' && /^[A-Za-z0-9._-]{1,128}$/.test(seed),'INVALID_SELECTION_SEED');
  evaluate(book,{schema:'fundlix-eval-answers@1',answers:[]});
  const versions = new Set(book.cases.map(c=>c.rubric.version));
  // evaluate() already validates each rubric version. The selection records one shared revision,
  // independent of the two built-in native smoke books.
  require(versions.size===1,'MIXED_OR_UNSUPPORTED_RUBRIC');
  require(shape(plan,['schema','strata']) && plan.schema===planSchema && Array.isArray(plan.strata) &&
    plan.strata.length>=1 && plan.strata.length<=200,'INVALID_STRATA_PLAN');
  const cases = new Map(book.cases.map(c=>[c.id,c])), used = new Set(), unique = new Set();
  const inputs = [];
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
    const offset=inputs.length;
    inputs.push(...candidates.map(c=>JSON.stringify([schema,seed,row.id,c])));
    return {id:row.id,count:row.count,candidates,offset};
  });
  const canonicalBook={...book,cases:[...book.cases].sort(byId)};
  inputs.push(selectionJson(canonicalBook));
  const rubricVersion=book.cases[0].rubric.version;
  // Both ports hash these exact UTF-8 strings. Ordering and selection live only here.
  function finish(digests) {
    require(digests.length===inputs.length && digests.every(x=>/^[a-f0-9]{64}$/.test(x)), 'INVALID_SELECTION_DIGEST');
    const rankedStrata=strata.map(({id,count,candidates,offset})=>{
      return {id,count,candidates,selected:rankedSample(candidates,digests.slice(offset,offset+candidates.length),count)};
    }).sort(byId);
    return {schema,seed,casebookSha256:digests.at(-1),rubricVersion,strata:rankedStrata};
  }
  return {inputs,finish};
}

export function selectedCases(book, selection) {
  const selected=new Set(selection.strata.flatMap(s=>s.selected));
  return [...book.cases].filter(c=>selected.has(c.id)).sort(byId);
}

export function planFromSelection(selection) {
  require(selection?.schema===schema && Array.isArray(selection.strata) &&
    selection.strata.every(s=>shape(s,['id','count','candidates','selected'])),'INVALID_FROZEN_SELECTION');
  return {schema:'fundlix-eval-strata@1',strata:selection.strata.map(({id,count,candidates})=>({id,count,candidates}))};
}

export function assertSelectionMatch(matches) { require(matches,'FROZEN_SELECTION_MISMATCH'); }

// JSON.parse accepts repeated object members, keeping the last value. For
// evidence and frozen-selection inputs, reject that cross-parser ambiguity. Call only after
// JSON.parse succeeds; then string tokens followed by a colon are object keys.
export function rejectDuplicateJsonKeys(text) {
  const levels=[];
  for(const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|[{}\[\]]/gu)){
    const value=token[0];
    if(value==='{')levels.push(new Set());
    else if(value==='[')levels.push(null);
    else if(value==='}'||value===']')levels.pop();
    else{
      let next=token.index+value.length;
      while(next<text.length&&/[ \t\r\n]/u.test(text[next]))next++;
      if(text[next]!==':')continue;
      const keys=levels.at(-1),key=JSON.parse(value);
      if(!keys||keys.has(key))throw Error('JSON_INPUT_DUPLICATE_KEY');
      keys.add(key);
    }
  }
}

export function parseUnambiguousJson(text) {
  const doc=JSON.parse(text);
  rejectDuplicateJsonKeys(text);
  return doc;
}
