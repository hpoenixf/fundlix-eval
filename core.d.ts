export const singleLineMode: 'single-line';
export const terminalZhPeriodMode: 'single-line-optional-terminal-zh-period';
export type Verdict = 'pass' | 'fail' | 'blocked' | 'unscored';
export interface Evaluation {
  schema: 'fundlix-eval-result@1';
  summary: Record<Verdict | 'total', number>;
  results: Array<{
    caseId: string;
    caseVersion: string;
    rubricVersion: string;
    status: 'completed' | 'failed' | 'pending' | 'missing';
    verdict: Verdict;
    points: number | null;
    maximum: number;
    passPoints: number;
    executionFailure: string | null;
    /** Present only for criteria-free LLM cases with no deterministic points. */
    reviewMode?: 'llm';
    criteria: Array<{
      id: string; label: string; status: 'met' | 'not-met' | 'unassessed';
      points: number | null; maximum: number; matchedLine: string | null;
    }>;
    redLines: Array<{
      id: string; label: string; status: 'triggered' | 'clear' | 'unassessed';
      matchedPhrase: string | null;
    }>;
  }>;
}
/** Validates both JSON documents and throws TypeError on invalid input. */
export function evaluate(casesDocument: unknown, answersDocument: unknown): Evaluation;
export function toMarkdown(report: Evaluation): string;

export interface Question {
  caseId: string;
  caseVersion: string;
  rubricVersion: string;
  prompt: string;
}
export interface CollectedAnswers {
  schema: 'fundlix-eval-answers@1';
  answers: Array<Omit<Question, 'prompt'> & (
    { status: 'completed'; answer: string } | { status: 'failed'; reason: string }
  )>;
}
export function questions(casesDocument: unknown): Question[];
export function runEvaluation(casesDocument: unknown, answer: (question: Question) => string | Promise<string>):
  Promise<{ answers: CollectedAnswers; report: Evaluation }>;


export type ReviewMode = 'offline' | 'llm' | 'both';
export type SemanticVerdict = 'supported' | 'contradicted' | 'unsupported' | 'indeterminate';
export type ReviewFailure = 'RULE_RED_LINE' | 'OFFLINE_FAILED' | 'LLM_CONTRADICTED' | 'LLM_UNSUPPORTED';
export interface ReviewSignal {
  code: 'RULE_PASS_SEMANTIC_ADVERSE' | 'RULE_FAIL_SEMANTIC_SUPPORTED' | 'VETO_SEMANTIC_SUPPORTED' |
    'SEMANTIC_DIRECTION_DISAGREEMENT' | 'SEMANTIC_ADVERSE_BASIS_DIFFERS';
  phase: 'initial' | 'failureReview' | 'both';
}
export interface ReviewPhase {
  required: boolean;
  verdict: SemanticVerdict | null;
  state: 'no-original' | 'not-required' | 'pending' | 'indeterminate' | 'judged';
}
/** Pure advisory projection. Pass only independently verified semantic judgments.
 * Never changes the deterministic score or grants eligibility or model admission. */
export function reviewRequirements(casesDocument: unknown, report: Evaluation, observed?: Record<string, {
  initial?: SemanticVerdict | null; failureReview?: SemanticVerdict | null; priorFailureReasons?: ReviewFailure[];
}>): {
  schema: 'fundlix-eval-review-requirements@1'; advisoryOnly: true;
  summary: { planned: number; initialRequired: number; failureReviewRequired: number; pending: number };
  rows: Array<{caseId: string; caseVersion: string; rubricVersion: string; mode: ReviewMode; originalAvailable: boolean;
    originalExecution: Evaluation['results'][number]['status']; ruleVerdict: Verdict;
    /** Advisory differences only; absence is not proof of correctness or agreement. */
    reviewSignals: ReviewSignal[]; initial: ReviewPhase; failureReview: ReviewPhase & {reasons: ReviewFailure[]}; pending: boolean }>;
};
