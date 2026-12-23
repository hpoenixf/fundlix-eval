# Net asset value, market price and a missing holding

One closed-end fund; three related questions. The January 16, 2025 [issuer announcement](https://adamsfunds.com/news/adams-diversified-equity-fund-announces-2024-performance/) and the [year-end fact sheet, p. 1](https://www.adamsfunds.com/wp-content/uploads/adx_fact_sheet_123124.pdf#page=1) identify ADX's December 31, 2024 NAV as **$22.64 per share**. The market price, **$20.20**, is a different measure. Confirm both in the December 31 [N-CEN filing, common stock entry](https://www.sec.gov/Archives/edgar/data/2230/000110465925022940/primary_doc.xml) (`marketPricePerShare`, `netAssetValuePerShare`). Using the NAV as denominator gives (22.64 − 20.20) / 22.64 = **10.8%** to one decimal. Dividing by market price gives 12.1%, which answers a different question.

Page 1 reports 96 holdings; [page 2](https://www.adamsfunds.com/wp-content/uploads/adx_fact_sheet_123124.pdf#page=2) lists only the ten largest equity positions, totaling 41.6% of net assets. Costco is absent from that list. Neither “held” nor “not held” follows from the abbreviated disclosure. We do not claim its position was unknowable from all publicly available filings.

The casebook contains the neutral questions; values and evidence locators live separately in `facts.json`. Use the same question bytes in any arm; give the allowed source extracts only to the supplied-evidence control, not to the question-only arm. A runner must never receive the rubric or controls. The CLI replay below tests authored answers, **not** successful retrieval or any model. No complete table, chart, third-party benchmark series, or authored publication text is republished. The date in the fact-sheet title identifies its portfolio period, not its publication date; this is a retrospective exercise checked on 2026-12-23, not a claim about what was public on 2024-12-31. The issuer announcement and SEC filing carry the same fund's disclosures; they are not independent portfolios.

From this directory, using an installed `@fundlix/eval@0.7.4` CLI, choose unused output directories:

```sh
fundlix-eval evaluate cases.json source-gold.json ./out-gold
fundlix-eval evaluate cases.json wrong-basis.json ./out-wrong
```

Expect 3/3 accepted authored controls and 3/3 targeted rejections: market price as NAV, wrong discount denominator, unsupported zero holding. Not model results. See the [15-slot research plan](../finance-15-plan.md) for how related questions count.
