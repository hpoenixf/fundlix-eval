// Descriptive statistics for the repository's published 30-task cohorts only.
// A scored answer is binary. The missingness interval never imputes a vote.
import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { check, digest, groups, hash, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { validateObserved } from '../pilot/evidence.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

import { describe } from './pair-stats.mjs';
export { describe };

// Public financial pilot rows are typed observations, not truthy/falsy labels.
export function validPilotJudgment(row) {
  const fields = [row.value, row.basis, row.references];
  if (row.status === 'completed') return fields.every(v => typeof v === 'boolean') &&
    row.verdict === (fields.every(Boolean) ? 'pass' : 'fail');
  return ['failed', 'missing', 'timeout'].includes(row.status) &&
    fields.every(v => v === null) && row.verdict === 'unscored';
}

function verify(report, candidate) {
  validateObserved(report.observed, report.unknownReason, candidate.sourceType);
  check(
    report.schema === 'fundlix-pilot-report@1' &&
      report.suiteSha256 === suiteSha256 &&
      report.selectionSha256 === digest(suite.selection) &&
      report.controlsSha256 === candidate.configSha256 &&
      report.sourceType === candidate.sourceType &&
      report.planSha256 === digest(plan(candidate)) &&
      report.candidateSha256 === digest(candidate) &&
      report.observed.modelRevisionSha256 === hash(candidate.model.slice('openai/'.length)) &&
      report.rows.length === suite.book.cases.length,
    'COHORT_BINDING'
  );
  for (const [i, r] of report.rows.entries()) {
    const src = suite.evidence[i];
    check(r.caseId === src.caseId && r.group === src.group, 'FROZEN_ORDER');
    check(validPilotJudgment(r), 'VERDICT');
  }
}

export function study(doc) {
  const models = doc.schema === 'fundlix-model-pilot-public@1';
  check(
    models ||
      ['fundlix-paired-pilot-public@1', 'fundlix-architecture-defaults@1'].includes(doc.schema),
    'STUDY'
  );
  const { controls } = doc;
  check(controls.suiteSha256 === suiteSha256, 'STUDY_SUITE');
  const roles = models ? ['luna', 'terra', 'astra'] : ['single', 'team'];
  const reports = models ? doc.reports : { single: doc.report.left, team: doc.report.right };
  for (const role of roles) {
    const model = models ? controls.models[role] : controls.model;
    verify(reports[role], {
      id: 'pilot-' + role,
      agent: models ? 'single' : role,
      model: 'openai/' + model,
      configSha256: digest(controls),
      sourceType: 'operator-capture'
    });
  }
  const pairs = [];
  for (const [i, left] of roles.entries())
    for (const right of roles.slice(i + 1)) {
      const a = reports[left],
        b = reports[right];
      const keys = [
        'toolsSha256',
        'decodingSha256',
        'providerSha256',
        models ? 'systemPromptSha256' : 'modelRevisionSha256'
      ];
      check(
        keys.every((k) => a.observed[k] === b.observed[k]) &&
          (!models || a.observed.modelRevisionSha256 !== b.observed.modelRevisionSha256),
        'CONTROL_MISMATCH'
      );
      const byGroup = Object.fromEntries(
        groups.map((g) => [
          g,
          describe(
            a.rows.filter((x) => x.group === g),
            b.rows.filter((x) => x.group === g)
          )
        ])
      );
      pairs.push({
        left,
        right,
        unverifiedControls: !!(a.unknownReason || b.unknownReason),
        overall: describe(a.rows, b.rows),
        byGroup
      });
    }
  // One family of overall comparisons per study. Untestable pairs retain a slot.
  let prior = 0;
  const ranked = [...pairs].sort(
    (a, b) => (a.overall.mcnemarExactTwoSided ?? 1) - (b.overall.mcnemarExactTwoSided ?? 1)
  );
  for (const [i, pair] of ranked.entries()) {
    const p = pair.overall.mcnemarExactTwoSided;
    pair.holmOverall =
      p === null ? null : (prior = Math.min(1, Math.max(prior, (pairs.length - i) * p)));
  }
  return {
    schema: 'fundlix-paired-description@1',
    studySha256: digest(doc),
    suiteSha256,
    stopped: doc.stopped ?? null,
    pairs
  };
}

if (isMain(import.meta)) {
  const key = process.argv[2];
  check(
    process.argv.length === 3 && ['models', 'terra', 'phase1', 'astra-stopped'].includes(key),
    'USAGE'
  );
  const input = JSON.parse(
    readFileSync(new URL('../pilot/results/' + key + '.json', import.meta.url))
  );
  process.stdout.write(selectionJson(study(input)));
}
