// Compare a separately recorded submission sequence with frozen tickets.
// Neither the order of saved answers nor completion timestamps prove submission order.
import { isMain } from '../src/is-main.mjs';
import { diagnoseRoutes } from './routes.mjs';
import { gradeCapture } from '../memory/compare.mjs';
import { check, digest } from '../pilot/freeze.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

function schedule(plan, capture) {
  if (plan.schema === 'fundlix-memory-capture-plan@1') {
    gradeCapture(plan, capture);
    return { planned: plan.tickets.length, tickets: plan.tickets, attempts: capture.attempts };
  }
  check(plan.schema === 'fundlix-route-plan@1', 'UNSUPPORTED_PLAN');
  // Observed control drift disqualifies scores, not the identity of a submitted ticket.
  // Diagnostics still reject a damaged plan, capture, Run binding or runtime envelope.
  const { planned, reports } = diagnoseRoutes(plan, capture);
  const exceptions = Object.entries(reports)
    .filter(([, r]) => r.mismatched?.length || r.unknown?.length)
    .map(([role, { status, mismatched, unknown }]) => [role, { status, mismatched, unknown }]);
  return {
    planned, routeControlExceptions: exceptions.length ? Object.fromEntries(exceptions) : null,
    tickets: plan.order.flatMap(({ caseId, roles }) => roles.flatMap(role =>
      plan.plans[role]?.tickets.filter(t => t.caseId === caseId) ?? [])),
    attempts: Object.values(capture.evidence).flatMap(e => e?.attempts ?? [])
  };
}

export function auditOrder(plan, capture, journal = null) {
  const { planned, tickets, attempts, routeControlExceptions } = schedule(plan, capture);
  const planSha256 = digest(plan);
  const position = new Map(tickets.map((t, i) => [t.runId, i + 1]));
  const captured = new Set(attempts.map(a => a.runId));
  const base = {
    schema: 'fundlix-order-audit@1', population: plan.config.population,
    planSha256, evidenceSha256: digest(capture), planned, ticketed: tickets.length,
    ...(routeControlExceptions ? { routeControlExceptions } : {}),
    unavailable: planned - tickets.length, captured: captured.size, missing: planned - captured.size
  };
  if (journal === null) return { ...base, journalSha256: null, status: 'UNKNOWN', recorded: null };
  check(journal.schema === 'fundlix-submissions@1' && journal.planSha256 === planSha256 &&
    Object.keys(journal).length === 3 && Array.isArray(journal.runIds), 'JOURNAL_BINDING');
  const seen = new Set();
  let highest = 0, firstDeviation = null;
  for (const [i, id] of journal.runIds.entries()) {
    check(position.has(id), 'UNPLANNED_RUN');
    const rank = position.get(id);
    if (!firstDeviation && rank <= highest) {
      firstDeviation = { event: i + 1, ticket: rank,
        reason: seen.has(id) ? 'REPEATED_RUN' : 'OUT_OF_ORDER' };
    }
    highest = Math.max(highest, rank);
    seen.add(id);
  }
  const withoutCapture = [...seen].filter(id => !captured.has(id)).length;
  const withoutSubmission = [...captured].filter(id => !seen.has(id)).length;
  // A single recorded event cannot establish any relative order.
  const status = firstDeviation ? 'DEVIATION' : seen.size < 2 ? 'UNKNOWN' :
    seen.size === planned && captured.size === planned ? 'MATCH' : 'PARTIAL';
  return {
    ...base, journalSha256: digest(journal), status, recorded: journal.runIds.length,
    distinct: seen.size, repeated: journal.runIds.length - seen.size,
    withoutCapture, withoutSubmission, firstDeviation
  };
}

if (isMain(import.meta)) {
  try {
    const paths = process.argv.slice(2);
    check(paths.length === 2 || paths.length === 3, 'USAGE');
    const docs = await Promise.all(paths.map(async p => (await readJson(p)).doc));
    process.stdout.write(selectionJson(auditOrder(...docs)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_ORDER_INPUT');
    process.exitCode = 2;
  }
}
