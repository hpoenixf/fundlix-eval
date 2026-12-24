# Apple cash generation: from the filing to a research conclusion

One prospectively proposed **calculation/basis** task for [Eval #125](https://github.com/hpoenixf/fundlix-eval/issues/125) and [Fundlix #911](https://github.com/hpoenixf/fundlix/issues/911). The [public question](question.md) asks for a natural, source-backed report, not a one-line answer. It occupies the `free-cash` template. The existing [Apple EPS lookup](../apple-fy2024-eps/facts.json) uses this same 10-K; retain it as an associated diagnostic, not a second independent source group. No model responses or benchmark scores have been collected for this question.

## Original public evidence

- [SEC 10-K, filed November 1, 2024](https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm) and [accession index](https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/0000320193-24-000123-index.htm): printed p.29 for annual sales and earnings; p.33 for cash flows and the signed reconciliation; p.34 for fiscal-week differences; p.25–26 and p.40 for the special tax charge, payable and escrow. As-of cutoff November 2, 2024, 12:00 UTC, after the filing's known publication date.
- [Apple October 31, 2024 results](https://www.apple.com/newsroom/2024/10/apple-reports-fourth-quarter-results/) links its [original four-page condensed statements](https://www.apple.com/newsroom/pdfs/fy2024-q4/FY24_Q4_Consolidated_Financial_Statements.pdf), p.1 and p.3. This earlier same-issuer disclosure independently corroborates the figures at the **document** level, not a second company or statistically independent sample. Do not claim the figures themselves were necessarily unknown before the 10-K.
- [Source facts, calculation reference and observed page receipts](facts.json) contain numeric observations, attribution, original file digest and exact page hashes. Neither the SEC text nor the copyrighted issuer PDF is redistributed here. The SEC page locators are the primary verified references; the original HTML bytes of the SEC filing have not been pinned for model retrieval in this packet. Do not confuse printed 10-K p.33 with issuer PDF physical p.3.

## Author-prepared reference, not a model response

苹果 2024 财年现金创造能力按报告口径有所改善，但不能仅凭一年自由现金流上升就断言盈利质量全面、持续改善。10-K p.29、p.33 表内数据以百万美元披露，换算为十亿美元：

| 同口径年度 | FY2024 | FY2023 |
| --- | ---: | ---: |
| 营收 | 391.035 | 383.285 |
| 净利润 | 93.736 | 96.995 |
| 经营现金流 | 118.254 | 110.543 |
| 购置物业、厂房及设备现金支出（支出金额） | 9.447 | 10.959 |
| 自由现金流（经营现金流减上项） | 108.807 | 99.584 |
| 自由现金流率（自由现金流/营收） | 27.83% | 25.98% |

营收同比约 +2.02%，自由现金流同比 +9.26%，自由现金流率提高约 1.84 个百分点（用未四舍五入的比例相减）。自由现金流增加 9.223 十亿美元：其中经营现金流增加 7.711，占增量约 83.61%；资本支出减少 1.512，占约 16.39%。这只是基于所定义 FCF 的现金流分解，不是报告直接披露的 GAAP 指标。

关注经营现金流的构成而不是把增长全部归于业务盈利：在 p.33 的经营活动调节表，其他流动及非流动负债项目的同比现金流贡献增加 12.521 十亿美元，应付账款项目增加 7.909；两项合计 +20.430。其余项目合计 -12.719，其中净利润同比减少 3.259、其他流动及非流动资产调节变化 -6.047，还有应收及其他调节项，最终净增现金流 7.711。负债项目的贡献是现金流量表中的当期变动差，并不是资产负债表余额，也不能单凭这些项目确认原因、可持续性或推断公司主动延迟付款。

净利润同期下降约 3.36%，2022 财年按同一公式算出的 FCF 为 111.443 十亿美元，高于 2024 财年。FY2024/22 为 52 周，FY2023 为 53 周（p.34）；本比较是报告财年，不是统一周数的增长率。p.25/40 披露国家援助裁决相关一次性净所得税费用约 10.2 十亿美元，但 p.33 所列实际缴纳的所得税净现金为 26.102 与 18.679 十亿美元，p.26 另有受限制的 escrow 与约 15.8 十亿美元待缴义务。不能把会计费用直接加回 FCF 或把待缴税款等同已支付。由此应把现金流改善与持续利润、营运资本时点、投资节奏分别看待；不是股票买卖建议。

## Proposed paired research, still unrun

Freeze the question bytes and full eligible source corpus before any paid run. Keep the raw answer, source receipts, input controls and criterion version privately. Compare one exact cost-effective model on the same question under (a) question-only/no tools and (b) identical model using only approved original source retrieval through the existing Fundlix route. An optional equal-evidence supplied arm separates retrieval from reasoning; it must be identified as **supplied**, not retrieved. If the original SEC bytes for that arm cannot be independently captured and pinned by the existing authorized source route, keep its outcome missing/unqualified rather than substitute a different source or guess. The issuer PDF has the observed digest in facts.json. Data's currently available AAPL annual revenue reader only corroborates net sales, not operating cash flow or capex. Never disclose credentials or reference numbers to the question-only runner.

Review the **same complete original answer** in two independent dimensions:

1. Numerical and source facts: check the periods/units, sales/CFO/signed PPE expense, both FCFs, growth, margin, CFO/capex contributions and bridge reconciliation against this pinned dataset. Compare at source precision (USD million, or an exactly equivalent unit); accept reasonable percent rounding (within 0.05 percentage point for the derived ratios). A valid citation must point to the correct original table/source and support that claim; source delivery, source ID matching and arithmetic are independent checks. A quarterly revenue or a sign-flipped capex is wrong even if the link is valid. Missing references or missing original answers are explicit, not silently treated as verified.
2. Research reasoning: independent readers use [existing advisory reconciliation](../../../docs/advisory-judge-pilot.md) and [blind review](../../../calibration/README.md) over the original answers. Record supported/contradicted/unsupported/indeterminate for the cash-flow bridge, competing interpretation and limitations. Do not force this natural report through the old three exact answer fields. Treat double subtraction of signed capex, presenting working-capital flows as reported balance-sheet amounts, unsupported attribution of sustainable profit or automatically adding back an accounting tax charge as substantive errors; a different valid explanation or formatting is not itself a failure.

Keep one case per arm and all attempted/missing/unknown original results in the planned denominator. Report paired differences, verified citation coverage and observed time/cost separately (unknown cost remains unknown). This public case may be memorized; it cannot estimate population accuracy from a single filing. Do not use release Eval budget or existing release results as this study.

## Existing source tool: observed and still limited

At the [actual Agent source snapshot](https://github.com/hpoenixf/fundlix/tree/59a7d6ed405fa72d1cefb36aa56dae58e3ea7b14), the actual issuer HTML and PDF were downloaded once to a local fixture. Existing `extractWebPdfLinks` and `openLinkedWebPdfOwner` with fixture-only owner/transport bound that original link, returned physical page 1 and 3 text-layer evidence with the same PDF digest, and returned the same source references on cold read (zero additional acquisitions or model calls). Their verified targeted annual and quarterly numbers, and all 10 operating-bridge rows, agreed with the SEC filing. No live account or model execution was used. The actual PDF exceeds the uploaded-PDF limit but fits the existing linked PDF profile. Structured cell extraction reports `WEB_PDF_NO_STRUCTURED_TABLE` on this original, so this source supports the ordinary original-page pathway only; read the full header and rows and verify against the SEC table. The net-sales footnote and quarter/annual columns must remain distinguishable; don't invent native cell receipts or relax the general parser for one document.

The same Agent revision's existing `calculate_change` tool also succeeded on four independently checked explicit input pairs: sales (+7,750; +2.02%), operating cash (+7,711; +6.98%), derived FCF (+9,223; +9.26%), and net income (−3,259; −3.36%), in USD million. It correctly returned **unbound arithmetic**, not source evidence. A model report must still cite the separately verified original pages or filing; numeric equality never establishes a source binding. No model was called for these arithmetic receipts.

To verify the raw original again, use the approved official issuer file above (check its SHA-256 against the pinned digest) and the existing Agent linked-PDF snapshot parser at that revision with its locked dependencies. From the Agent checkout, pass the downloaded file's path:

```sh
node --input-type=module - "$APPROVED_PUBLIC_PDF" <<'JS'
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {prepareLinkedWebPdfSnapshot} from './src/pdf/input.mts';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = await readFile(process.argv[2]);
if (hash(raw) !== 'af9646018330484238d357f1168ae74194fd768f4ea9921e4b2828c88309320c') throw Error('ORIGINAL_CHANGED');
const {snapshot} = await prepareLinkedWebPdfSnapshot(raw);
for (const page of [1,3]) console.log(page, hash(snapshot.pages[page-1]));
JS
```

Compare to facts.json, which records the actual source page hashes and local readback evidence. This uses the existing parser, not a new service or a model. Source changes require independent review, never a score from a different file.

From the Eval repo root, the deterministic offline reference check is:

```sh
node --test test/apple-fy2024-cash-generation.test.mjs
```

This checks source registration, numerical reproduction, quarter/annual distinction and the saved sanitized receipt's consistency. It does not fetch a document, classify an unobserved natural-language response, rerun a model or authenticate a provider.
