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

- `planSha256`, `observed` (nullable digests of provider, model revision, decoding, system prompt and tools), `unknownReason` (null when complete, otherwise unavailable, not-recorded or synthetic), and `attempts`. Split cohorts when observed settings change. Local digests check consistency only.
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

[The first live comparison](results/README.md) used the same pinned mini snapshot on both arms, with two independent Fundlix CLI projects for researcher and final answer. The native Child restriction above still applies. Keep direct answering as the default. The synthetic example is separate from these results.
