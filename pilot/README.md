# Financial research pilot v0.1

[Roadmap #14](https://github.com/hpoenixf/fundlix-eval/issues/14) · [30 tasks #4](https://github.com/hpoenixf/fundlix-eval/issues/4) · [Evidence #8](https://github.com/hpoenixf/fundlix-eval/issues/8) · [Checks #9](https://github.com/hpoenixf/fundlix-eval/issues/9)

Experimental offline tools for Node 22+. With @fundlix/eval 0.3.0 or newer, replace `node pilot/cli.mjs` below with `npx fundlix-eval pilot`. The demo uses no network, model or credentials. The existing npm entry points and stored v1/v2 reports remain unchanged. All [records and tasks](../examples/pilot/finance-v1.json) were written for this repository and are fictional, under its MIT license. No issuer or investor records were imported.

## Reproduce from the repository root

```sh
node --test test/finance-pilot.test.mjs
out=$(mktemp -d)
node pilot/cli.mjs freeze > "$out/suite.json"
node pilot/cli.mjs freeze > "$out/second.json"
cmp "$out/suite.json" "$out/second.json"
node pilot/cli.mjs demo > "$out/pair.json"
node -e 'const p=require(process.argv[1]); console.table(p.byGroup); console.table([p.left.summary,p.right.summary])' "$out/pair.json"
```

The frozen UTF-8 file hashes to `001db2c7a2dd1d6dd9662ff2b77de7112f72302828c736c0aa77633e81fae823` (SHA-256). A changed fingerprint requires a new suite revision. The suite includes the existing deterministic selection, 10 lookups, 10 calculations or reconciliations, 10 evidence gaps, and three separate calibration examples excluded from all scores. Publication, availability and the April 30, 2026 cutoff are UTC. Source spans are zero-based half-open UTF-8 byte offsets into each one-page snippet.

### Same-task latency

`fundlix-eval pilot pair LEFT_PLAN LEFT_EVIDENCE RIGHT_PLAN RIGHT_EVIDENCE` reports
`pairedLatencyMs` for the same frozen tasks. Subtract the left time from the right
time **on each task first**. A negative delta means the right side was faster.
The p50/p95 are nearest-rank percentiles of these deltas, not the difference
between two arms’ percentiles. A completed answer that scored poorly still counts.
`incomplete` counts pairs with an unfinished side; `missingLatency` counts the
remaining completed pairs lacking either timing. Both are excluded from the
latency quantiles, never counted as zero. With no measured pairs the quantiles
are null. Failures/timeouts remain in the original outcome and arm summaries.
Timing covers the recorded run path, not just the model. This is descriptive,
not a speed ranking, cost estimate or release gate.

### Synthetic example

Both scripted candidates pass 23/30. The right fixes a wrong year on the same sales figure, but misses a margin calculation. Their equal totals conceal those changes. Only 27 pairs are jointly scored. Each side retains a failure, a timeout and a missing run.

| Stratum | Left wins | Right wins | Both same verdict | Unpaired |
| --- | ---: | ---: | ---: | ---: |
| Lookup | 0 | 1 | 8 | 1 |
| Calculation | 1 | 0 | 8 | 1 |
| Gap | 0 | 0 | 9 | 1 |

These rows are deliberately constructed from the answer key. They demonstrate accounting and cannot support a choice of Agent, provider or model.

## Plan and grade separately

1. Save a candidate declaration before collecting any answers. Use a unique lowercase opaque `id` for each run cohort, declared `agent` and `model`, population `sourceType` (`operator-capture` or `synthetic-fixture`) and `configSha256` for the common controls. Include the pinned build, task limits, tools, reasoning, context policy and budget in the controls. Exclude the one intentional variable. Retain the controls privately.
2. Generate and retain the plan. The questions export verifies the full plan and omits answer keys and rubric text. Give the runner only each ticket's Run ID and corresponding `book.cases[].prompt` UTF-8 bytes, without an extra newline. Never give the runner rubrics, expected answers or other cases. Use the recorded Run ID once. Do not backfill an answer under a different ticket.
3. Write an independent private evidence file to the format below. Grade the original once. A later comparison reads both sidecars, validates plans and recomputes both scores before using the existing frozen pairing checks.

```sh
node pilot/cli.mjs plan candidate.json > "$out/plan.json"
node pilot/cli.mjs questions "$out/plan.json" > "$out/questions.json"
node pilot/cli.mjs report "$out/plan.json" evidence.json > "$out/score.json"
node pilot/cli.mjs pair "$out/plan.json" evidence.json right-plan.json right-evidence.json > "$out/comparison.json"
```

**Private inputs.** All structured digests use SHA-256 over the repository's `selectionJson` canonical serialization. Text digests use original UTF-8 bytes. See [the executable example](cli.mjs) for exact field names. The `fundlix-pilot-plan@1` ticket binds candidate, selection, sources, case, rubric, prompt and Run. The `fundlix-pilot-evidence@1` file holds:

- `planSha256`, `observed` (nullable digests of provider, model revision, decoding, system prompt and tools), `unknownReason` (null when complete, otherwise unavailable, not-recorded or synthetic), and `attempts`. Split cohorts when observed settings change. An explicit `unknownReason: "synthetic"` cannot be paired with an `operator-capture` candidate in any projection. Local digests check consistency only.
- Each attempt has `caseId`, `runId`, `status` (completed, failed, timeout), `answer`, `answerSha256` (both null unless completed), `latencyMs` (end-to-end), `costMicrosUsd` (integer millionths of USD), `costEvidence` (observed, synthetic, unknown), and `handling` (complete, disclosed, or null for unobserved handling of partial results). Omit absent attempts. Unknown measurements are null. Extra fields and duplicate tickets are rejected.

**Public outputs.** The versioned report exports opaque fingerprints, counts and per-case rows limited to case ID, group, status, verdict, value/basis/reference matches, abstention, rule outcomes, latency and cost. Never publish private inputs. A single optional final Chinese full stop is accepted. Responses have exactly three pipe-separated fields. The underlying scorer awards one point per field and requires all three. Invalid formats fail, missing judgments remain null. Evidence hit means matching the required reference IDs. Semantic support and real source retrieval remain separate work.

Accuracy and component rates divide by all planned cases. The descriptive Wilson 95% interval treats missing as non-passes and does not establish significance on this hand-authored set. Coverage is completed/planned. Abstention rate uses completed replies, including format failures in the denominator. Only a fully supported abstention counts as justified. Nearest-rank p50/p95 use observed durations, including failures. Total cost and cost per attempt/pass require every attempted cost. A zero denominator gives null. Incomplete controls are flagged. Pairs with multiple changed factors, incompatible observed controls, populations or plans are rejected.

The three advisory rule IDs cover source availability, amount/unit/period and partial results on `late`, `sales` and `truncated`. A disclosure can satisfy the partial-source check while the answer still fails. Unknown handling does not establish a violation. Free prose is never treated as a structured compliance finding.

## Live comparison and native Child preflight

On [Fundlix 027f355](https://github.com/hpoenixf/fundlix/blob/027f355ec1c08b1134362f2abee6e2313f6de97c/src/research-project/project.mts#L815-L842), the public Astra text profile accepted `report` and rejected `report + child` with `PROJECT_OPENAI_RESPONSES_CONFIG`. Reproduce from that Fundlix checkout without submitting a Run:

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { validateResearchConfig } from './src/research-project/project.mts';
const config = JSON.parse(readFileSync('fixtures/research-cli-live-astra.json'));
for (const capabilities of [['report'], ['report','child']]) {
  try { console.log(capabilities, validateResearchConfig({...config, capabilities}).gateway.model); }
  catch (error) { console.log(capabilities, error.code); }
}
JS
```

[The first live comparison](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/results/README.md) used the same pinned mini snapshot on both arms, with two independent Fundlix CLI projects for researcher and final answer. The native Child restriction above still applies. Keep direct answering as the default. The synthetic example is separate from these results.

[Three-model comparison and offline checks](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/results/MODELS.md) · [Redacted per-task results](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/results/models.json)

## Reopen a redacted evidence sidecar (#8)

Use the private plan and evidence described above. The installed CLI can now export and verify the same sidecar without a source checkout. With a package version that includes `pilot readback`, use the entirely fictional sample below in a fresh directory. The fixture command writes only to stdout; it neither runs a model nor proves live execution.

```sh
cli=./node_modules/.bin/fundlix-eval
out=$(mktemp -d)
"$cli" pilot fixture single plan > "$out/plan.json"
"$cli" pilot fixture single evidence > "$out/evidence.json"
"$cli" pilot readback export "$out/plan.json" "$out/evidence.json" > "$out/readback.json"
"$cli" pilot readback verify "$out/plan.json" "$out/evidence.json" "$out/readback.json"
```

The result is 30 planned tickets, one missing original, and no attestation. For your own already-authorized captures, replace the two input files; keep them private. A changed sidecar exits nonzero with `READBACK_MISMATCH`. From a source checkout, the existing `node pilot/readback.mjs export|verify` commands and `node --test test/pilot-readback.test.mjs` remain available.

The verifier rebuilds the entire projection before returning a canonical digest. Every planned ticket remains visible. The source page and half-open byte span identify the frozen snippet. Only recognized reference IDs in the structured reply are listed. Null means the citation list could not be established. Counts describe the supplied fixture, with truncation unknown when the upstream total is unknown. They cannot prove an agent performed retrieval. Cost uses millionths of USD with an explicit evidence type. The reserved attestation stays null. Local consistency cannot certify execution, permissions, or numerical accuracy. Keep private inputs local and review even redacted digests for disclosure risk before sharing.

### 从安装包复算 Luna 的历史对照

使用**包含此命令**的固定安装包。把从对应提交生成的 tarball 安装到空目录，
无需仓库源码或模型凭据。下面的安装和运行只读取本地包：

```sh
npm install --offline --ignore-scripts --no-audit --no-fund /path/to/pinned-fundlix-eval.tgz
./node_modules/.bin/fundlix-eval pilot history luna
```

也可在 npm 缓存已有同一个**已发布**版本时，一条命令离线执行：

```sh
npm exec --offline --package="@fundlix/eval@${EVAL_VERSION:?set the exact published version containing history luna}" -- fundlix-eval pilot history luna
```

这里不声称旧版 npm 包已包含新命令。报告从随包发布的 30 对脱敏判定复算：
双方都通过 13、都未通过 9；仅 Fundlix 通过 2、仅 OpenCode 通过 6。
`shares` 保留 OpenCode 的通过判定，但其实际返回型号和延时未知；实付费用
未知。可传入一份精确快照副本，目录和文件名不限；错版或改动的快照、重复题号
会被拒绝，不得当成另一版合法历史。报告附来源版本、题集和判据指纹。

这是[公开历史汇总](https://github.com/hpoenixf/fundlix-eval/blob/38844c888fe6137bc05db1657c99638744cb729d/pilot/results/AGENTS-COMPARISON.md)复算，不是 `pilot demo` 的
合成展示，不会重新评分原答、重跑模型或独立证明上游执行。两组当时的运行
环境和计时边界不同，不用这份报告作发版证明。
