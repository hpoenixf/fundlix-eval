const STATUSES = ['completed', 'failed', 'pending', 'missing'];
const VERDICTS = ['pass', 'fail', 'blocked', 'unscored'];

function rowCodes(row) {
  const { status, verdict, points, maximum } = row ?? {};
  const codes = [];
  if (!STATUSES.includes(status)) codes.push('UNKNOWN_STATUS');
  if (!VERDICTS.includes(verdict)) codes.push('UNKNOWN_VERDICT');
  if (codes.length) return codes; // nothing else can be judged

  if (status !== 'completed') {
    if (verdict !== 'unscored') codes.push('VERDICT_WITHOUT_ANSWER');
    if (points !== null) codes.push('POINTS_WITHOUT_ANSWER');
    return codes;
  }

  // A case without point criteria (maximum 0) has no points even when it was answered:
  // the scorer leaves it unscored for a reviewer, or blocked by a red line.
  if (maximum === 0 && points === null && ['unscored', 'blocked'].includes(verdict)) return codes;
  if (verdict === 'unscored') codes.push('ANSWER_UNSCORED');
  else if (points === null) codes.push('ANSWER_WITHOUT_POINTS');
  if (points !== null && !(Number.isSafeInteger(points) && Number.isSafeInteger(maximum) &&
      points >= 0 && points <= maximum)) codes.push('INVALID_POINTS');
  return codes;
}

/**
 * Lists contradictions between status, verdict and points in the rows of a saved
 * fundlix-eval-result@1 document, as { row, code } with the row's index in `results`:
 *   UNKNOWN_STATUS, UNKNOWN_VERDICT  a value the scorer never writes
 *   VERDICT_WITHOUT_ANSWER           not completed, but has a verdict
 *   POINTS_WITHOUT_ANSWER            not completed, but points are not null (0 is not null)
 *   ANSWER_UNSCORED                  completed, but unscored although the case has points
 *   ANSWER_WITHOUT_POINTS            completed with a verdict, but points are null
 *   INVALID_POINTS                   points are not an integer from 0 to the maximum
 * It reads only those fields and `maximum`. It does not compare points with the pass
 * threshold, so an empty list does not mean that a verdict is right.
 */
export function reconcileVerdicts(result) {
  if (result?.schema !== 'fundlix-eval-result@1' || !Array.isArray(result.results)) {
    throw new TypeError('Expected a fundlix-eval-result@1 document');
  }
  return result.results.flatMap((entry, row) => rowCodes(entry).map(code => ({ row, code })));
}
