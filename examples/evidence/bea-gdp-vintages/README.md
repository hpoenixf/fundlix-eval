# One quarter, three different GDP numbers

What could you have reported at 8:29 a.m. in New York on May 29, 2025? The U.S. Bureau of Economic Analysis (BEA) had published a **0.3% contraction** for 2025-Q1. Two minutes later its second estimate was **a 0.2% contraction**. The economic period did not change; the information available to the reader did.

| Release (first page of original bulletin) | Public release time (EDT) | U.S. real GDP growth, annualized vs preceding quarter | Revision vs preceding release |
| --- | --- | ---: | ---: |
| [Advance](https://www.bea.gov/sites/default/files/2025-04/gdp1q25-adv.pdf#page=1) | 2025-04-30 08:30 | −0.3% | n/a |
| [Second](https://www.bea.gov/sites/default/files/2025-05/gdp1q25-2nd.pdf#page=1) | 2025-05-29 08:30 | −0.2% | +0.1 percentage point |
| [Third](https://www.bea.gov/sites/default/files/2025-06/gdp1q25-3rd.pdf#page=1) | 2025-06-26 08:30 | −0.5% | −0.3 percentage point |

Use the archived release bulletins, not today's revised GDP series. The first-page embargo time is the cutoff convention here, not evidence of when any downstream API first served a value. Changes are calculated from BEA's displayed one-decimal rates. They are percentage **points**, not percent changes in the rate; the third-minus-advance change (−0.2 pp) is not the third-minus-second change (−0.3 pp). Only numerical facts and locators are retained; the source PDFs are not redistributed.

Three prompts use the same quarter and source family. Each supplies only releases public by its own timestamp; no model should receive the rubric or full release schedule. The two-minute pair reuses the `late` and `amendment` ideas in the [frozen 30-case pilot](../../../pilot/README.md); the quarterly GDP figures are additional public-source evidence, not retroactive changes to those fictional cases.

## Replay with the installed scoring engine

With Node 22 or later, from this repository use the commands below, or replace `node bin/fundlix-eval.mjs` with an installed `fundlix-eval`. Choose fresh output directories.

```sh
d=examples/evidence/bea-gdp-vintages
node bin/fundlix-eval.mjs evaluate "$d/cases.json" "$d/source-gold.json" ./bea-gold
node bin/fundlix-eval.mjs evaluate "$d/cases.json" "$d/wrong-vintage-or-unit.json" ./bea-negative
node --test test/bea-gdp-vintages.test.mjs
```

The authored positives pass 3/3. Each negative targets a different mistake: using the second estimate before publication, expressing a revision as a percentage rather than percentage points, or comparing the third estimate with the wrong predecessor. These are structured scoring controls, not real Agent answers or three independent financial sources. This stand-alone candidate for [#125](https://github.com/hpoenixf/fundlix-eval/issues/125) does not change the frozen three-case rehearsal or establish a 15-case benchmark.

Local input SHA-256: `releases.json` = `94f541ce85a517a179684f4380aa52bdd882332683d7f4b7258d09c1c666fc8b`; `cases.json` = `94f4a06fc879fc909a3bb3a2b307c34d370782f8c1ec91176156e0d1888ede7a`. These hashes pin the local bytes, not the remote PDFs.
