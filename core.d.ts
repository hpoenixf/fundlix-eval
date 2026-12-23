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
