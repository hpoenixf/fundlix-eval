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
- **The other 13 slots remain unfilled by independent real-source proposals here.** In particular “truncated” needs a different issuer or disclosure group if ADX fills “nav.” Synthetic historical snippets are useful grader controls; they do not fill this evidence gap. The [three original rehearsal families](paired-calibration/README.md) already informed setup; keep them disjoint from main scoring instead of retroactively calling them unseen.

Before a run, freeze exact questions, source identities, cutoff policy, eligible excerpts, grader and selection hash. Publish the costs and limitations of each arm separately: an excerpt provided directly is not retrieved; a completed lookup is not proof of a correct answer. No model run, true retrieval outcome, external replication, or 15-case freeze is claimed by this plan.
