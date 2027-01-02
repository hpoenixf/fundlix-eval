// This is a browser port, not a scoring engine. Paths resolve to exact copies of CLI source.
import { prepareSelection, selectedCases, selectionJson, planFromSelection, assertSelectionMatch } from './selection-plan.mjs';
import { frozenPlan, scorePlan, buildMatrixPlan, prepareMatrixScore, captureRecord, matrixMarkdown } from './scored-plan.mjs';
import { questions, reviewRequirements } from './evaluate.mjs';
export { scorePlan, questions, selectionJson, matrixMarkdown, reviewRequirements };
export {parseUnambiguousJson} from './selection-plan.mjs';
export { compareEnvironments } from './environment-comparison.mjs';
import {auditPasses as auditCore} from './pass-audit.mjs';
const sha = async text => {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
};
export const auditPasses=packet=>auditCore(packet,sha);
// The full workbench and guided sample share one default selection scope.
export function workbenchStrata(book,count) {
  return {schema:'fundlix-eval-strata@1',strata:[{id:'workbench',count,candidates:questions(book).map(c=>c.caseId)}]};
}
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

// Same matrix plan as batch matrix; same scorer as agents compare. All hashes
// cover canonical bytes. Demo captures are explicitly synthetic and never
// treated as model execution. Imported records must have the original binding.
export async function planComparison(book,selection,config) {
  const original=structuredClone({book,selection,config});
  const {plan:scope}=await reopen(original.book,original.selection);
  const plan=buildMatrixPlan(scope.book.cases,original.selection,scope.scope.selectionSha256,original.config);
  return {plan,planSha256:await sha(selectionJson(plan)),selected:scope.book};
}
export async function compareSaved(context,captures) {
  const {inputs,finish}=prepareMatrixScore(structuredClone(context),captures);
  return finish(await Promise.all(inputs.map(sha)));
}
export async function syntheticCapture(context,id,answers) {
  const chosen=new Set(context.plan.caseIds);
  const record=captureRecord(context.planSha256,id,'synthetic-fixture',
    {...answers,answers:answers.answers.filter(a=>chosen.has(a.caseId))});
  return {...record,captureSha256:await sha(selectionJson(record))};
}
