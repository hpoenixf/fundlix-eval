// Coordinator-only hygiene signal for explicit public/synthetic casebooks.
// Lexical similarity is not semantic equivalence or proof of blinding.
import { isMain } from '../src/is-main.mjs';
import { check, digest } from '../src/evidence-identity.mjs';
import { readLocalJson } from '../src/read-local-json.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { validatePlan } from '../src/calibration-rows.mjs';
import { questions } from '../src/evaluate.mjs';

const MAX_ITEMS = 200;
const MAX_PROMPT = 4000;
const MAX_BYTES = 4 * 1024 * 1024;
const id = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(s);
const normalize = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function feature(prompt) {
  const normalized = normalize(prompt);
  const chars = [...normalized];
  if (chars.filter((c) => c !== ' ').length < 16) return null;
  const grams = new Set();
  for (let i = 0; i + 2 < chars.length; i++) grams.add(chars.slice(i, i + 3).join(''));
  return { normalized, grams };
}
function similarity(a, b) {
  let common = 0;
  for (const gram of a) if (b.has(gram)) common++;
  return common / (a.size + b.size - common);
}

export function auditHoldoutOverlap(plan, book, frozenBookSha256) {
  check(plan?.population === 'synthetic-fixture', 'PUBLIC_SYNTHETIC_ONLY');
  check(Array.isArray(plan.items) && plan.items.length <= MAX_ITEMS, 'OVERLAP_PLAN_LIMIT');
  const ids = validatePlan(plan);
  const native = !Array.isArray(book);
  const caseRows = native ? book?.cases : book;
  check(Array.isArray(caseRows) && caseRows.length <= MAX_ITEMS, 'OVERLAP_BOOK_LIMIT');
  // Bind the complete input before projecting its prompts. The native
  // envelope and an extracted array are distinct frozen materials.
  check(typeof frozenBookSha256 === 'string' && /^[a-f0-9]{64}$/.test(frozenBookSha256) &&
    digest(book) === frozenBookSha256, 'OVERLAP_BOOK_BINDING');
  if (native) {
    // Reuse the regular Eval casebook validator, without running any answer.
    try { questions(book); } catch { throw Error('OVERLAP_BOOK_ROW'); }
  }
  const prompts = new Map(), seen = new Set();
  for (const row of caseRows) {
    check(row && typeof row === 'object' && !Array.isArray(row) && id(row.id) &&
      !seen.has(row.id), 'OVERLAP_BOOK_ROW');
    seen.add(row.id);
    if (!ids.has(row.id)) continue;
    if (typeof row.prompt === 'string' && row.prompt.length <= MAX_PROMPT) {
      const f = feature(row.prompt);
      if (f) prompts.set(row.id, f);
    }
  }
  const rows = [...plan.items].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const development = rows.filter((r) => r.split === 'development');
  const holdout = rows.filter((r) => r.split === 'holdout');
  const findings = [];
  let compared = 0;
  for (const d of development) for (const h of holdout) {
    const a = prompts.get(d.id), b = prompts.get(h.id);
    if (!a || !b) continue;
    compared++;
    let reason;
    if (a.normalized === b.normalized) reason = 'normalized-question-match';
    else {
      const score = similarity(a.grams, b.grams);
      if (score >= 0.72) reason = 'near-question-wording';
      else if (d.sourcesSha256 === h.sourcesSha256 && score >= 0.55)
        reason = 'shared-source-near-question-wording';
    }
    if (reason) findings.push({ developmentId: d.id, holdoutId: h.id, reason });
  }
  const plannedPairs = development.length * holdout.length;
  const missingIds = rows.filter((r) => !prompts.has(r.id)).map((r) => r.id);
  return {
    schema: 'fundlix-holdout-overlap@1',
    advisory: true,
    planSha256: digest(plan),
    casebookSha256: frozenBookSha256,
    status: findings.length ? 'review-suggested' :
      !plannedPairs || compared !== plannedPairs ? 'coverage-incomplete' : 'no-lexical-signal',
    coverage: { plannedPairs, comparedPairs: compared, missingIds },
    findings
  };
}

if (isMain(import.meta)) {
  try {
    const args = process.argv.slice(2);
    check(args.length === 3, 'USAGE');
    const plan = await readLocalJson(args[0], MAX_BYTES, { rejectDuplicateKeys: true });
    check(plan?.population === 'synthetic-fixture', 'PUBLIC_SYNTHETIC_ONLY');
    const book = await readLocalJson(args[1], MAX_BYTES, { rejectDuplicateKeys: true });
    const result = auditHoldoutOverlap(plan, book, args[2]);
    process.stdout.write(selectionJson(result));
  } catch {
    console.error('Expected a synthetic calibration plan, public/synthetic casebook and its independently frozen SHA-256.');
    process.exitCode = 1;
  }
}
