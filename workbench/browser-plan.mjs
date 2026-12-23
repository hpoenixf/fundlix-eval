// This is a browser port, not a scoring engine. Paths resolve to exact copies of CLI source.
import { prepareSelection, selectedCases, selectionJson, planFromSelection, assertSelectionMatch } from './selection-plan.mjs';
import { frozenPlan, scorePlan } from './scored-plan.mjs';
import { questions } from './evaluate.mjs';
export { scorePlan, questions, selectionJson };
const sha = async text => {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
};
export async function freeze(book,strata,seed) {
  const { inputs,finish }=prepareSelection(book,strata,seed);
  const selection=finish(await Promise.all(inputs.map(sha)));
  const plan=frozenPlan(book,selection,selectedCases(book,selection),await sha(selectionJson(selection)));
  return {selection,plan};
}

export async function reopen(book,selection) {
  // File inputs are JSON documents. Compare canonical JSON rather than importing node:util.
  const result=await freeze(book,planFromSelection(selection),selection.seed);
  assertSelectionMatch(selectionJson(result.selection)===selectionJson(selection));
  return result;
}
