# CPI-U: annual, monthly, and index-level evidence

Use the U.S. Bureau of Labor Statistics' [January 15, 2025 release, USDL-25-0021](https://www.bls.gov/news.release/archives/cpi_01152025.htm), Table 1, **U.S. city average, all items**. `bls-table-1.json` is a frozen transcription of the relevant public-domain cells, not a copy of the entire source page. BLS [requests source attribution](https://www.bls.gov/opub/copyright-information.htm).

| Measure for December 2024 | Comparison and basis | Published value |
| --- | --- | ---: |
| Year-over-year change | December 2023 to December 2024, not seasonally adjusted | 2.9% |
| Month-over-month change | November to December 2024, not seasonally adjusted | 0.0% |
| Month-over-month change | November to December 2024, seasonally adjusted | 0.4% |
| Index level | December 2024, not seasonally adjusted; 1982–84 = 100 | 315.605 index points |

The unadjusted levels are 306.746 in December 2023, 315.493 in November 2024, and 315.605 in December 2024. Recompute the unadjusted changes as `100 × (end / start - 1)`, rounded to one decimal. The small positive unadjusted monthly movement rounds to 0.0%; the 0.4% seasonally adjusted change comes from the separate column in the archived release, not that arithmetic or a later revised table.

## Offline replay

From the repository root, with Node.js 22 or later:

```sh
fixture=examples/evidence/cpi-u-basis
node bin/fundlix-eval.mjs evaluate "$fixture/cases.json" "$fixture/source-gold.json" ./cpi-u-gold
node bin/fundlix-eval.mjs evaluate "$fixture/cases.json" "$fixture/wrong-basis.json" ./cpi-u-wrong
node --test test/cpi-u-basis.test.mjs
```

With the installed package, replace `node bin/fundlix-eval.mjs` with `fundlix-eval` and keep the fixture files from this repository. Choose fresh output directories. Read each `result.json`: gold has **four passes**; wrong-basis has **four blocks**. Expected rule IDs are `monthly-as-yearly`, `adjusted-as-unadjusted`, `unadjusted-as-adjusted`, and `index-as-percent`.

The counterexamples reuse real published values with the wrong period, adjustment, or unit. They are written controls, not model answers. Rules check the specified line format, not arbitrary natural-language claims. Four prompts share **one** source group; this replay does not estimate accuracy, compare harnesses or models, or change a release gate. No network, credentials, or model calls are needed to score saved answers.

SHA-256 of the two frozen inputs (not a digest of the remote HTML):

- `bls-table-1.json`: `a7276b4941000ac41becbb3a9c6a80fcbe9afa39226120f547402a699e6c97b9`
- `cases.json`: `81106874a4b943b6a0e53490d8c12f9a642f8cf79ce6a04d6043684aa53f6ade`
