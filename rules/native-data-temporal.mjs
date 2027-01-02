// Optional, independently versioned publication-date check for the existing
// frozen three-case native data plan. Never modifies or claims the old grade.
import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { check, digest } from '../src/evidence-identity.mjs';
import { inspectNative, planSha256 } from './native-data.mjs';

const policy = JSON.parse(readFileSync(new URL('./native-data-temporal-policy.json', import.meta.url), 'utf8'));
export const publicationPolicySha256 = digest(policy);

function localDate(utc, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    calendar: 'iso8601', numberingSystem: 'latn', timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(utc)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function inspectNativeTemporal(doc, capturePin) {
  check(policy.planSha256 === planSha256, 'TEMPORAL_POLICY_PLAN_MISMATCH');
  // Respect all original structural, content, scope and capture-pin checks.
  // Baseline qualification still matters; date-only evidence is not an identity proof.
  const baseline = inspectNative(doc, capturePin);
  const byCase = new Map(doc.attempts.map(row => [row.id, row]));
  const constraints = new Map(policy.constraints.map(row => [row.caseId, row]));
  const cases = baseline.cases.map(row => {
    const constraint = constraints.get(row.id);
    let publicationDateCheck = 'not-applicable', result = row.result;
    if (constraint) {
      if (row.result !== 'pass') publicationDateCheck = 'baseline-not-qualified';
      else {
        // A passed baseline row has exactly one validated call and a valid timestamp.
        const call = byCase.get(row.id).trace.calls[0];
        check(call.requestedOn === constraint.effectiveDate && constraint.granularity === 'date-only',
          'TEMPORAL_POLICY_CASE_MISMATCH');
        const retrieved = localDate(call.retrievedAt, constraint.timezone);
        if (retrieved < constraint.publicationDate) {
          publicationDateCheck = 'before-publication-date';
          result = 'fail';
        } else if (retrieved === constraint.publicationDate) {
          // ALFRED date-only vintage cannot establish the exact intraday release time.
          publicationDateCheck = 'same-day-time-unverified';
          result = 'unknown';
        } else publicationDateCheck = 'date-compatible';
      }
    }
    return { ...row, baselineResult: row.result, result, qualified: result === 'pass', publicationDateCheck };
  });
  const count = outcome => cases.filter(row => row.result === outcome).length;
  return {
    ...baseline,
    schema: 'fundlix-native-data-temporal-summary@1',
    publicationPolicySha256,
    baselineCounts: { qualified: baseline.qualified, failed: baseline.failed, unknown: baseline.unknown },
    qualified: count('pass'), failed: count('fail'), unknown: count('unknown'), cases
  };
}

if (isMain(import.meta)) {
  try {
    const [path, pin, extra] = process.argv.slice(2);
    check(path && extra === undefined, 'USAGE');
    process.stdout.write(selectionJson(inspectNativeTemporal((await readJson(path)).doc, pin)));
  } catch {
    console.error('Expected a valid bound native data evidence file and operator capture pin.');
    process.exitCode = 1;
  }
}
