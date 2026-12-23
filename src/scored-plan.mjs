// The CLI and browser ports produce the same frozen scope, score and export bytes.
import { evaluate, toMarkdown } from './evaluate.mjs';

export function frozenPlan(book, selection, cases, selectionSha256) {
  return {book:{schema:book.schema,cases},scope:{selectionSha256,
    casebookSha256:selection.casebookSha256,selectedCases:cases.length,
    totalCases:book.cases.length,releaseEligible:false}};
}

export function scorePlan({book, scope}, answers) {
  const report = evaluate(book, answers);
  const receipt = scope ? { schema: 'fundlix-eval-frozen-result@1', scope, result: report } : report;
  const notice = scope ? `Frozen selection: ${scope.selectedCases} of ${scope.totalCases} casebook cases. Not a release qualification.` : '';
  const markdown = scope
    ? `# Frozen sample score\n\n${notice}\n\nSelection SHA-256: ${scope.selectionSha256}\n\nFull casebook SHA-256: ${scope.casebookSha256}\n\n${toMarkdown(report)}`
    : toMarkdown(report);
  return { report, receipt, notice, markdown };
}
