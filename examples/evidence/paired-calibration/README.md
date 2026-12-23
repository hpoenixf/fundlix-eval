# Three-source paired calibration (offline)

This is the three-case setup rehearsal for [#125](https://github.com/hpoenixf/fundlix-eval/issues/125), not its 15-case freeze or a result from any model. It reuses one existing case per independent source group: [BLS CPI-U](../cpi-u-basis/README.md), [Berkshire SEC 10-K, K-66](../berkshire-liquidity/README.md), and [ALFRED SOFR vintage](../sofr-release-vintage/README.md). The cases exercise reading and basis, calculation, and evidence-insufficient abstention respectively. The [historical 30-case pilot](https://github.com/hpoenixf/fundlix-eval/blob/c9e8deb504a1fa0800446eba5cf699496e87c404/pilot/freeze.mjs#L13-L46) includes all snippets in its prompt, including the future-dated control; its outcomes are a fixed-evidence reasoning comparison, not a no-retrieval baseline. This packet does not change that pilot.

`question-only` supplies the exact same question and cutoff as `matched-evidence`, but no source text and no tools. The matched arm gets the frozen, eligible excerpts; it is a supplied-evidence control, not a retrieval run. Neither arm can fetch evidence. The ordinary per-case retrieval pool only contains excerpts known by the cutoff. Filing and daily-vintage timestamps that are not pinned intraday use conservative close-of-day bounds rather than invented publication times. The late SOFR 4.31% record is separate, only reachable by explicitly requesting the negative control below, and is excluded from ordinary fingerprints and denominators. Source locators point to the official originals; the packet preserves only these publicly attributable data facts and short paraphrases, not full source pages. Prompt, scoring, evidence and packet hashes bind the exported bytes, not the current contents of the remote source URLs.

### Which rehearsal should I use?

The original frozen SOFR question asks about “the observation” without naming the series;
only its supplied excerpt actually names SOFR. Its strict grader also expects a response format
that the question never states. Use the original only to reproduce the historical rehearsal,
not to attribute a difference between its arms to retrieval or reasoning.

To reproduce the corrected-question rehearsal, select revision 2: `node "$p" --revision 2 packet` (or `demo`,
`negative-control`, or `score observations.json` after the flag). Both SOFR arms now name
the same series and effective date, and give the same alternative forms for “published” and
“not yet published,” without telling the reader which is correct or supplying a rate.
Nothing changed in the BLS or SEC questions, source eligibility, rubrics, or denominators.
The original revision remains the no-flag default. Receipts from different revisions are
rejected rather than silently pooled. This repairs the **question**, not the limitations of
a strict output grader or the need for real observed answers.

For a **new** rehearsal use `node "$p" --revision 3 packet` (or `demo`,
`negative-control`, or `score observations.json`). Revision 3 keeps revision 2's
questions, cutoffs and sources, and versions the rubric separately. Each question
asks for one answer line. In revision 2, both “2.9%” and “9.9%” on separate
lines with the required CPI labels could be marked correct just because the first
line matched. Revision 3 requires a single matching line after trimming surrounding
whitespace; it does not strip terminal punctuation. Missing answers are still
unknown, and evidence and citation checks are unchanged. Use the same revision
for freezing and scoring. Existing packets and receipts are not migrated.

From the repository root with Node.js 22 or later:

```sh
p=examples/evidence/paired-calibration/packet.mjs
node "$p" packet
node "$p" demo
node "$p" negative-control   # deliberately inject later evidence, never a scored ordinary arm
node --test test/paired-calibration.test.mjs
```

`score observations.json` is an optional saved **synthetic** receipt reader, not a live submission tool. See `demoObservations()` for the schema and example. The packet SHA and each exact arm prompt SHA must match. All six planned rows (three pairs) stay in the denominator, including failed, pending, or missing observations. Unobserved inputs remain `null`. Known empty arrays indicate observed absence, not uncertainty. Arrival of the required source (bound by its excerpt hash), citations to the right arrived evidence, exact answer correctness, and appropriate abstention are separate checks. The abstention denominators are explicitly the one abstention case and the two answerable cases respectively; the label is a synthetic observation, not a prose judge. The Berkshire arm sees both K-66 and K-55; K-55 is a valid disclosure, but not a citation for the gross calculation. The demo intentionally includes an answer with the right citation but the wrong gross/net figure. Durations and costs remain unknown in this synthetic exercise. None of this measures accuracy, proves which harness is better, or changes release policy.

A citation belongs to a **completed answer**. If a run fails or is still pending after an excerpt arrives, its delivery and any observed duration or cost are retained; its final-answer citation is unknown, not verified and not a citation failure. For completed answers, a recorded empty citation list, a wrong source, or a source outside that arm is a known miss, even if delivery telemetry is unavailable. A permitted citation with unobserved delivery remains unknown. This checks the recorded citation IDs and delivery, not whether the prose actually supports a claim.

For an additional source group outside this frozen rehearsal, the [BEA GDP vintage example](../bea-gdp-vintages/README.md) changes the cutoff by two minutes across a scheduled release and distinguishes a revised growth rate from the revision in percentage points. It is not counted in this packet's three paired cases.
