# Fifteen research slots before any new runs

**Status: sampling plan and source gaps, not a frozen 15-question benchmark.** Issue [#125](https://github.com/hpoenixf/fundlix-eval/issues/125) asks how much evidence access helps the *same* model. This is separate from any 10/20/30-case release gate. The [old pilot](../../pilot/README.md) gives 30 already-public fictional tasks, ten in each stratum. Every excerpt is page 1 and the original prompt injects its excerpts even in the “direct” setting. Preserve that pilot and its results: do not relabel these as original-source tasks or a no-evidence baseline.

## How the slots are selected

Before any new model results, reserve lookup `nav`, calculation `amendment`, and gaps `truncated`, `late`, `unit`. These are coverage requirements for NAV vs price, revisions, incomplete holdings, information cutoffs and ambiguous units. Within each stratum fill the remaining slots by ascending SHA-256 of `paired-125-v1:<frozen suite SHA>:<group>:<case ID>`. The rule reads neither outcomes nor difficulty. It is a new purposive topic sample with deterministic fill, **not** a random sample of finance or a prospective selection for the already-published historical scores.

| Stratum | Eligible templates, in selected order |
| --- | --- |
| Original-source lookup | nav, eps, yield, sales, expense |
| Calculation and basis | amendment, free-cash, margin, growth, fx |
| Insufficient evidence | truncated, late, unit, currency, definition |

Reproduce from the repository root, offline; output should match the table:

```sh
node --input-type=module <<'JS'
import { createHash } from 'node:crypto';
import { suite, suiteSha256 } from './pilot/freeze.mjs';
const sha = s => createHash('sha256').update(s).digest('hex');
for (const [group, required] of Object.entries({
  lookup: ['nav'], calculation: ['amendment'], gap: ['truncated', 'late', 'unit']
})) {
  const candidates = suite.evidence.filter(e => e.group === group && !required.includes(e.caseId));
  const ranked = candidates.map(({caseId}) => [sha(['paired-125-v1',suiteSha256,group,caseId].join(':')),caseId]).sort();
  console.log(group, [...required, ...ranked.slice(0,5-required.length).map(pair => pair[1])].join(', '));
}
JS
```

The old IDs are template labels, not permission to recycle a score. New questions built on real sources need their own identity, neutral question, clipped-as-of corpus, source locator, fact fingerprint, independent denominator and rubric. A page number must identify a real document page; if the correct source is structured HTML/XML, record a stable table/field instead of inventing a page.

## Which slots have actual source material?

- **nav:** [ADX](adx-fund-snapshot/README.md), December 2024 NAV vs exchange price with an issuer page and an SEC cross-check. Proposed primary slot: lookup. Its discount calculation and rejection of an inference from a top-ten list are useful same-source sensitivity checks; don't count those as two more independent groups.
- **amendment:** [BEA Q1 2025](bea-gdp-vintages/README.md) has three time conditions. Use at most one primary revision question in the headline count; keep predecessor and release-boundary diagnostics tagged as related.
- **free-cash:** [Apple FY2024 cash generation](apple-fy2024-cash-generation/README.md) upgrades one existing calculation slot into a source-backed natural research task (CFO, signed capex, FCF growth, margin, cash-flow bridge and limitations). The independently verified SEC facts and actual issuer PDF original-page readback are available; the paired model experiment is **not run**. This is one disclosure group. The earlier [EPS lookup](apple-fy2024-eps/facts.json), reported $6.08 diluted versus $6.11 basic per share and $6.13 prior-year diluted on printed p.29, remains a useful same-source diagnostic, not a second primary source slot. Reserve the original-source `eps` primary slot for a different independent issuer/source if this cash-generation task is selected.
- **truncated:** [Swan Defined Risk Fund Class A](swan-holdings-lookthrough/README.md), June 2024 SEC-filed shareholder report, proposes one insufficiency case using the two specified disclosure sections. Its abbreviated position list and lack of ETF constituent weights do not establish exact NVIDIA equity exposure; a direct holding missing from the list does not imply zero. This is a different issuer/disclosure group from ADX. The candidate is an explicit v3 revision of the previously public draft case, not an unseen item or a model result.
- **Only four independent primary source groups are proposed here; the remaining 11 slots still need distinct source material.** Synthetic historical snippets are useful grader controls; they do not fill this evidence gap. The [three original rehearsal families](paired-calibration/README.md) already informed setup; keep them disjoint from main scoring instead of retroactively calling them unseen.

Before a run, freeze exact questions, source identities, cutoff policy, eligible excerpts, grader and selection hash. Publish the costs and limitations of each arm separately: an excerpt provided directly is not retrieved; a completed lookup is not proof of a correct answer. No model run, true retrieval outcome, external replication, or 15-case freeze is claimed by this plan.

### Rehearse the EPS lookup

The [source facts](apple-fy2024-eps/facts.json) retain numeric observations and a page locator, not a copy of the filing. Take only the [prompt](apple-fy2024-eps/cases.json) for a question-only runner; do not send the casebook or answer controls. The grader accepts a single line at the filing's reported precision (cents per share); one final Chinese full stop is optional.

From the repository root with `@fundlix/eval@0.7.5` installed, choose a fresh output directory:

```sh
d=examples/evidence/apple-fy2024-eps
fundlix-eval evaluate "$d/cases.json" "$d/source-gold.json" ./eps-out
node --test test/apple-fy2024-eps.test.mjs
```

Expect one passing authored answer. The focused test substitutes the other share basis, the prior period, a wrong page, or a contradictory second line: each fails the same question. This prepares the source and scorer, not evidence that a model retrieved the page.
