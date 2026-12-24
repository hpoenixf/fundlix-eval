export { evaluate, questions, reviewRequirements, runEvaluation, singleLineMode, terminalZhPeriodMode, toMarkdown } from './src/evaluate.mjs';

// Keep the original API without loading the native CLI stack for plain evaluations.
export async function scoreFundlix(...args) {
  const native = await import('./src/score-fundlix.mjs');
  return native.scoreFundlix(...args);
}
