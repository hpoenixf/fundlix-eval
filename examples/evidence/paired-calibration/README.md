# Three-source paired calibration (offline)

This is the three-case setup rehearsal for [#125](https://github.com/hpoenixf/fundlix-eval/issues/125), not its 15-case freeze or a result from any model. It reuses one existing case per independent source group: [BLS CPI-U](../cpi-u-basis/README.md), [Berkshire SEC 10-K, K-66](../berkshire-liquidity/README.md), and [ALFRED SOFR vintage](../sofr-release-vintage/README.md). The cases exercise reading and basis, calculation, and evidence-insufficient abstention respectively. The [historical 30-case pilot](https://github.com/hpoenixf/fundlix-eval/blob/c9e8deb504a1fa0800446eba5cf699496e87c404/pilot/freeze.mjs#L13-L46) includes all snippets in its prompt, including the future-dated control; its outcomes are a fixed-evidence reasoning comparison, not a no-retrieval baseline. This packet does not change that pilot.

`question-only` supplies the exact same question and cutoff as `matched-evidence`, but no source text and no tools. The matched arm gets the frozen, eligible excerpts; it is a supplied-evidence control, not a retrieval run. Neither arm can fetch evidence. The ordinary per-case retrieval pool only contains excerpts known by the cutoff. Filing and daily-vintage timestamps that are not pinned intraday use conservative close-of-day bounds rather than invented publication times. The late SOFR 4.31% record is separate, only reachable by explicitly requesting the negative control below, and is excluded from ordinary fingerprints and denominators. Source locators point to the official originals; the packet preserves only these publicly attributable data facts and short paraphrases, not full source pages. Prompt, scoring, evidence and packet hashes bind the exported bytes, not the current contents of the remote source URLs.

From the repository root with Node.js 22 or later:

```sh
p=examples/evidence/paired-calibration/packet.mjs
node "$p" packet
node "$p" demo
node "$p" negative-control   # deliberately inject later evidence, never a scored ordinary arm
node --test test/paired-calibration.test.mjs
```

`score observations.json` is an optional saved **synthetic** receipt reader, not a live submission tool. See `demoObservations()` for the schema and example. The packet SHA and each exact arm prompt SHA must match. All six planned rows (three pairs) stay in the denominator, including failed, pending, or missing observations. Unobserved inputs remain `null`. Known empty arrays indicate observed absence, not uncertainty. Arrival of the required source (bound by its excerpt hash), citations to the right arrived evidence, exact answer correctness, and appropriate abstention are separate checks. The abstention denominators are explicitly the one abstention case and the two answerable cases respectively; the label is a synthetic observation, not a prose judge. The Berkshire arm sees both K-66 and K-55; K-55 is a valid disclosure, but not a citation for the gross calculation. The demo intentionally includes an answer with the right citation but the wrong gross/net figure. Durations and costs remain unknown in this synthetic exercise. None of this measures accuracy, proves which harness is better, or changes release policy.

## Proposed 15-case selection: readiness only

This is a partial step for [#125](https://github.com/hpoenixf/fundlix-eval/issues/125), not its formal freeze. The [selection plan](./selection-plan.json) declares five cases in each primary category: original-source lookup, calculation/basis, and insufficient evidence. Before examining model outcomes, declare one primary category per case. An ambiguous case does not fill a slot. Review paired case IDs in ASCII order within each category, in the category order above, with at most one case per source family across the shortlist. Do not transfer empty places between categories or count an unpaired case.

```sh
node examples/evidence/paired-calibration/selection-readiness.mjs
node --test test/paired-selection-readiness.test.mjs
```

The current preview shows **three setup IDs and twelve open places**, four per category. Seven other public-source probe IDs have not been bound into this pairing. The historical 30 fictional tasks remain a separate supplied-evidence regression. NAV versus trading price and incomplete holdings are still uncovered. The report keeps cutoff, original locator and evidence digest separate from question/scoring identity and rights. It retains only the scope of the existing public facts and short paraphrases; it neither copies full pages nor assumes republication rights. Published prompts may already be known to models. The full evidence and rights review, independent review and formal freeze have not been completed. This command does not dispatch, spend, score or modify release acceptance.
