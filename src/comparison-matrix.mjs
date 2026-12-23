// Node I/O port for the portable matrix contract. No second planner.
import { createHash } from 'node:crypto';
import { selectionJson, verifySelection } from './frozen-selection.mjs';
import { buildMatrixPlan } from './scored-plan.mjs';
export { modelId, matrixMarkdown } from './scored-plan.mjs';
export function planMatrix(book,selection,config) {
  const cases=verifySelection(selection,book);
  const selectionSha256=createHash('sha256').update(selectionJson(selection)).digest('hex');
  return buildMatrixPlan(cases,selection,selectionSha256,config);
}
