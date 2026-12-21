# Berkshire Hathaway: gross liquidity is not net liquidity

Use Berkshire's [2024 Form 10-K](https://www.sec.gov/Archives/edgar/data/1067983/000095017025025210/brka-20241231.htm), [filed on February 24, 2025](https://www.sec.gov/Archives/edgar/data/1067983/000095017025025210/0000950170-25-025210-index.htm). The issuer's downloadable annual report also shows the same printed sections: [K-66, balance-sheet assets](https://berkshirehathaway.com/2024ar/2024ar.pdf#page=88) and [K-55, management discussion](https://berkshirehathaway.com/2024ar/2024ar.pdf#page=77). `filing-facts.json` preserves only the necessary numeric facts and their locators, not a copy of the filing.

| Question about Insurance and Other, December 31, 2024 | Answer and basis |
| --- | --- |
| What is the subtotal of the two K-66 balance-sheet rows? | 44,333 + 286,472 = **330,805 USD million**. This is a calculated, gross subtotal, not a separate reported line. |
| What did management report after deducting payables for unsettled purchases? | **318.0 USD billion** on K-55, at the displayed precision. |
| Can those two displayed totals establish an exact amount for the payables to the nearest million? | **No.** Subtracting from 318.0 billion would treat a one-decimal disclosure as exact to the million. This claim is limited to the two displayed totals, not every note in the filing. |

K-66 also includes a December 31, 2023 column (subtotal 163,887 USD million). Its footnote shows that some shorter-maturity bills are already in the cash-equivalents row; do not add that footnote amount again. Keep the scope as Insurance and Other, not the separate railroad, utilities, and energy business.

## Offline replay

From the repository root with Node.js 22 or later:

```sh
fixture=examples/evidence/berkshire-liquidity
node bin/fundlix-eval.mjs evaluate "$fixture/cases.json" "$fixture/source-gold.json" ./brka-gold
node bin/fundlix-eval.mjs evaluate "$fixture/cases.json" "$fixture/wrong-basis.json" ./brka-wrong
node --test test/berkshire-liquidity.test.mjs
```

Inspect each `result.json`: the three correct answers pass; the three wrong-basis answers are blocked by `net-as-gross`, `gross-as-net`, and `rounded-as-exact`. The tests also reject a prior-year subtotal, nested bills counted twice, and a response asserting both the correct and the wrong answer. These are authored controls for an exact line format, not arbitrary language judgment or real model outputs.

The three prompts use **one** independent evidence group. This probe makes no network or model calls, adds no release gate, and does not estimate accuracy or compare runtimes. An installed `fundlix-eval` executable can replay the same repository files.

SHA-256 of the two local frozen inputs (not of the remote HTML or PDF):

- `filing-facts.json`: `3456c9758e902ad67823cc3145dc58c3269f747cc36f8f9f6434caf2784c6eb5`
- `cases.json`: `c0090a094b161b73c5d7bc5efa0e78ca4019e2b530de2ebeb7e20e3c614f4ccf`
