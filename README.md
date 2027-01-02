# Fundlix Eval

[简体中文](README.zh-CN.md) · [Developer docs](https://fundlix.net/developers/eval/) · [CLI guide](docs/cli.md) · [Contribute](https://github.com/hpoenixf/fundlix-eval/blob/main/CONTRIBUTING.md) · [Roadmap](https://github.com/hpoenixf/fundlix-eval/issues/14)

**Evaluate your own agent, replay saved answers and review regressions without calling the model again.**

For teams developing any agent: freeze a casebook and rubric, collect original answers in your own system, then score and compare them independently. Deterministic scoring works without Fundlix, a model key or an account. Results retain failed, missing and unscored cases rather than quietly dropping them.

[Open the full browser workbench (Chinese UI)](https://fundlix.net/eval/workbench/) to compare saved synthetic answers locally. The [English guided first run](https://github.com/hpoenixf/fundlix-eval/blob/main/workbench/README.md#english-first-run) is available in the source-built static workbench; the hosted English link follows the separate site publication. Or use the [published npm package 0.9.0](https://www.npmjs.com/package/@fundlix/eval/v/0.9.0).

## Try it offline

**Start with six cases:** in the English guided first run, freeze the sample, score the prepared answers, expand a per-case verdict and download the JSON receipt. Expected: 1 pass, 1 fail, 1 red-line block and 3 unscored (execution failed, pending and missing), all in the denominator of six. The same synthetic fixture is runnable in a terminal with Node.js 22+:

```sh
npx --yes --ignore-scripts @fundlix/eval@0.9.0
```

The first download uses npm; scoring is local. This command gives the same six verdicts, and the [frozen CLI replay](https://github.com/hpoenixf/fundlix-eval/blob/main/workbench/README.md#english-first-run) reproduces the exact selection and receipt bytes. Neither view calls a model or establishes a release qualification.

**Already have saved answers from two versions or tool policies? Compare them under the same frozen rules without calling a model again.**

- **Browser, about a minute:** [Open the workbench](https://fundlix.net/eval/workbench/), select `美国 CPI · 同一数字的不同口径` (US CPI), keep all four questions, and click `预检并冻结题目` (freeze). Keep `公开 CPI 预制对照答案` (saved synthetic pair) as the comparison source; click `生成对照计划` (plan) and `对照评分` (score). The same frozen set gives **4/4 vs 0/4**, with four vetoes, not four missing answers. Expand `逐题判定` (per-case verdicts) and export the comparison JSON to keep the case IDs and plan digest.
- **See what missing answers do:** Without changing the frozen question set, choose `两个自定义方案` (two custom candidates), create the plan, import no captures and score. Both candidates still have four planned cases, all eight slots are unscored, and all four pairs are unmatched. No model is run and no answers are uploaded.

**Terminal alternative (published 0.9.0), after one download:** In an empty directory with Node.js 22+:

```sh
npm install --save-exact --ignore-scripts @fundlix/eval@0.9.0
node node_modules/@fundlix/eval/examples/evidence/paired-calibration/packet.mjs demo > comparison.json
```

This separate three-question synthetic example freezes both arms (question-only / matched evidence): 0/3 vs 2/3 correct, with one failed and one missing answer in the first arm. Only one pair is complete; even an answer with a verified citation can be wrong. Reproduce the result from saved JSON in the paired calibration example below. A rule pass means the frozen checks passed, not that every claim is true. Neither fixture measures a live model, establishes causal improvement, or qualifies a release.

The six-case command above prints this scorecard (synthetic example):

```text
Cases: 6 · Pass: 1 · Fail: 1 · Blocked: 1 · Unscored: 3
```

[Fundlix 2.0 regression bank](docs/roadmap-2.0.md) · 64 Chinese exact-answer cases, 8 human-review scenarios and a reproducible ten-case selection. Find the installed fixtures under `node_modules/@fundlix/eval/examples/roadmap/`.

[Replay four evaluation mistakes offline](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/teaching-risk-cases.md)

[Workbench source and local hosting guide](https://github.com/hpoenixf/fundlix-eval/blob/main/workbench/README.md) · Freeze a case selection, score saved answers on your own device and export the same receipt as the CLI. The public workbench is an offline scorer, not a hosted agent runner.

<details>
<summary>Project install, per-case output, and local tarballs</summary>

No checkout is needed. To review an unpublished version, run `npm pack --ignore-scripts` in the reviewed source checkout, then install the resulting tarball in the consumer directory and use the same commands below.

```sh
npm install --save-exact --ignore-scripts @fundlix/eval@0.9.0
cli=./node_modules/.bin/fundlix-eval
```

To keep the per-case report, run these commands in that same directory:

```sh
"$cli" --example cases > cases.json
"$cli" --example answers > answers.json
"$cli" questions cases.json > questions.json
"$cli" evaluate cases.json answers.json reports
```

The six synthetic cases include one pass, one failure to meet the rubric, one veto and three unscored cases (failed, pending, missing). Open `reports/result.md` for details. After editing the casebook, regenerate `questions.json` and share only that file with the respondent. Keep the original text and version fields as in the answers example, then score into a fresh directory.

A native macOS ARM64 smoke check of the published 0.8.0 package (Node 26.11.1, npm 11.20.0, fresh cache) matched all six synthetic outcomes across the CLI, root SDK and core SDK, preserved an existing output directory, and kept all three absent native Data observations unknown. This is an offline package check, not a full platform or live-agent qualification. The published 0.8.0 tarball has no `receipt` command or `@fundlix/eval/receipt` export. The 0.9.0 package adds both for [offline synthetic signed receipt verification](custody/release-receipt.md); these fixtures never establish live release eligibility. See [the 0.9.0 release notes](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/releases/0.9.0.md) for scope and limitations.

Looking for the input rather than the grader? [Fundlix](https://github.com/hpoenixf/fundlix) can export a saved answer; [Fundlix Data](https://github.com/hpoenixf/fundlix-data) provides dated observations. To check whether a code change has supporting files, use [Agent Engineering Suite](https://github.com/hpoenixf/agent-engineering-suite). None is required for this example.

</details>

## Connect an agent

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { runEvaluation, toMarkdown } from '@fundlix/eval/core';

const book = JSON.parse(readFileSync('cases.json', 'utf8'));
const { answers, report } = await runEvaluation(book, ({ caseId }) =>
  caseId === 'seed-bank' ? 'Shortage: 12 tokens' : 'Unknown'
);
writeFileSync('saved.json', JSON.stringify(answers), { flag: 'wx', mode: 0o600 });
console.log(toMarkdown(report));
```

Replace the example callback with `({ prompt }) => myAgent(prompt)` returning text or a promise. Your application controls credentials, timeouts and spending. To replay saved answers, call `evaluate(book, answers)` without running the agent again. [Contract and failures](docs/cli.md) · [Finance pilot](pilot/README.md) · [Model and architecture studies](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/studies.md)

**Can a CLI exit successfully with the wrong answer?** In the [OpenCode and Aider walkthrough](https://github.com/hpoenixf/fundlix-eval/blob/main/examples/independent-agents/README.md), each program returns a fictional fund’s corrected net asset value. Both exit zero for the right **and** the wrong value; Eval passes only the right one. [See the four recorded results](https://github.com/hpoenixf/fundlix-eval/blob/main/examples/independent-agents/OBSERVED.md). The two CLIs are real; their answers came from a local fixture, not a live model. This is a maintainer replay, not evidence of upstream adoption.

**Optional Fundlix integration.** After the install above, run these from your consumer project:

```sh
cli=./node_modules/.bin/fundlix-eval
"$cli" demo
"$cli" batch demo demo-cli-batch
```

The first command scores one synthetic native report (1/1). The second writes a ten-case synthetic batch under `demo-cli-batch/`; its `provider.realRequests` is 0. Neither command calls a model or needs a Fundlix checkout. [Native report guide](docs/cli.md#score-a-fundlix-cli-report).

<details>
<summary>Optional research examples and agent comparison adapters</summary>

### Try the paired calibration example

Use the package from the project-install instructions above. The one-line npx demo does not leave a local install here. Once installed, this example needs no network access or model key.

```sh
example=node_modules/@fundlix/eval/examples/evidence/paired-calibration/packet.mjs
node "$example" packet > frozen.json
node --input-type=module -e 'import { demoObservations } from "./node_modules/@fundlix/eval/examples/evidence/paired-calibration/packet.mjs"; console.log(JSON.stringify(demoObservations()))' > saved.json
node "$example" score saved.json > replayed-comparison.json
```

The public sample exports authored synthetic observations; scoring re-reads `saved.json` and checks its packet digest against the same plan exported in `frozen.json`. Inspect `replayed-comparison.json` for per-arm counts and per-case prompt digests; it reproduces the demo without overwriting the earlier report. The original observations stay in `saved.json`. The demo uses authored synthetic receipts for three questions (BLS CPI-U, a Berkshire 10-K, and the SOFR release calendar). It preserves all six planned rows, including one failed and one missing row. It compares question-only prompts with prompts given the same frozen evidence, without calling a model or fetching data. It does not test retrieval or measure model accuracy. [How to read the results (current source guide)](https://github.com/hpoenixf/fundlix-eval/tree/main/examples/evidence/paired-calibration).

### Try memory use and paired latency offline

`"$cli" memory demo` runs ten fictional cases to distinguish recall from correct use; `"$cli" memory example > memory-pair.json` and `"$cli" memory compare memory-pair.json` reproduce the score. `"$cli" pilot demo` reports paired latency only for completed pairs with measured times, preserving missing and incomplete counts. Neither exercise calls a model.

## Compare agents on the same model

Run `npx fundlix-eval agents doctor` to list providers, protocols and credential variable names.
To check local routing, download and verify Magpie with `npx fundlix-eval agents enable`, then run
`npx fundlix-eval agents check` with simulated replies. Neither step calls a model.
[Live collection](docs/cli.md#optional-agent-comparisons) requires separate confirmation.

</details>

## How a real evaluation works

| Step | Available today / planned |
| --- | --- |
| **1. Run the real agent.** Freeze cases and rubrics; save the original answer and its Run ID. | Run in your own system and retain versioned answers. The optional Fundlix adapter also checks reports against the submission manifest. |
| **2. Check rules and ask a model judge.** Use deterministic checks for exact contracts and a separate judge for evidence and meaning. | The deterministic scorer never calls a judge. The 0.9.0 package also provides a [separate optional Judge workflow](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/advisory-judge-pilot.md) with explicit per-question mode, independent failure review and the existing shared ordinary-budget host adapter; preview with `"$cli" judge workflow PRIVATE_DIR`. Live execution requires that host's existing authorization, not a new user-managed service. |
| **3. Have a human decide.** Review the same answer and evidence independently; keep both judgments and their reasons when they differ. | The [blind form and calibration report](https://github.com/hpoenixf/fundlix-eval/blob/main/calibration/README.md) retain disagreements and flag unstable verdicts. The public holdout example uses synthetic votes. Independent human validation remains open. |
| **4. Turn failures into regression cases.** Review what changed, then rescore the same evidence or compare a new candidate on the same frozen set. | Compare the [30 frozen tasks](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/README.md) and the [published architecture pilot](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/results/README.md). Keep regrades separate from new executions. |

**Evidence that stays intact:** bind the original question and rubric before execution. Missing, pending and failed attempts stay in the denominator and unscored points remain `null`, not zero. Do not retry low scores, overwrite old snapshots, or mix synthetic and real data. A rule veto is independent of points. Hashes show consistency, not paid usage or provider authenticity; use the verdict in `result.json`, not the process exit code.

## Plan comparisons across Agents and models

Freeze one question set, then create a [matrix configuration](examples/native/agent-model-matrix.json). Give each candidate a unique ID, an Agent ID and a provider-qualified model ID. Reuse the selected questions for every candidate:

```sh
cli=./node_modules/.bin/fundlix-eval
fixtures=./node_modules/@fundlix/eval/examples/native
"$cli" batch freeze "$fixtures/v1.4-cli-cases-v2.json" "$fixtures/frozen-strata.json" matrix-demo > selection.json
"$cli" batch matrix "$fixtures/v1.4-cli-cases-v2.json" selection.json "$fixtures/agent-model-matrix.json" --markdown
```

Omit `--markdown` for JSON, including the selection fingerprint and a `runPrefix` for each candidate. Pass each prefix and the same `selection.json` to `prepare-frozen`, once per candidate. The example plans 20 answers (four candidates × five questions), four single-factor comparisons and two excluded pairs with both factors changed. Save each candidate's answers once; the same saved batch can be used in more than one pair.

This is a **plan, not a run**. It does not start or switch a model, load credentials, or establish that settings actually stayed fixed. Before interpreting differences, verify the actual model, prompt, tool permissions, and data cutoff. Use `pair` only with the appropriate saved results and matching selection and rubric.

[Compare saved answers from custom Agent callbacks without cloning the repository](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/agent-matrix.md)

## Docs & contribution

- [CLI guide](docs/cli.md): prepare, score and pair batches; run a versioned regrade without submitting again.
- [Contribution guide](https://github.com/hpoenixf/fundlix-eval/blob/main/CONTRIBUTING.md): claim a task with `/claim`, wait for confirmation, then submit a PR with local test evidence. AI assistance is welcome.
- [Starter board](https://github.com/hpoenixf/fundlix-eval/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22): 30 contribution slots (9 easy/docs, 12 intermediate, 9 feature tasks). These tasks are separate from the planned 30 evaluation cases in [#4](https://github.com/hpoenixf/fundlix-eval/issues/4).


**Fork PR waiting for CI?** GitHub’s **Awaiting approval** means that an authorized maintainer needs to [approve the workflow run](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks), not that your test failed. Keep the same PR open and include your local command, Node version, result, and the workflow link if available. No need to reopen the PR or push just to get CI moving. Read the result for the current commit: approval starts the check; it does not pass or merge the PR.

## What a historical comparison actually shows

On 30 constructed finance tasks with gpt-6-luna requested for both agents, Fundlix passed 15/30 and OpenCode 19/30; both returned all 30 answers. This is a historical, descriptive comparison, not a leaderboard or a claim of superiority: runs were not interleaved, default prompts and timing differed, and one OpenCode response lacked a provider-model and latency record. Actual paid cost is unknown for both. [Read the saved observations and limitations](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/results/AGENTS-COMPARISON.md).

## FAQ

**Does the demo call a model or need a key?** No. Real agent and judge runs use their authorized execution routes; the evidence tools here work on saved artifacts.

**What does the demo prove?** It shows that the grader can read the fixture and apply the pinned rubric. It says nothing about a model's research accuracy or suitability for investment decisions.

**Can I share a report?** Share synthetic fixtures or approved, redacted aggregates. Keep original captures, credentials and private data out of GitHub.

[MIT License](LICENSE)

### Optional live candidate check

[Freeze a Fundlix candidate and score each same-Run answer](docs/candidate.md) with the installed CLI (Node 24+ for Fundlix). Run `npx fundlix-eval candidate status "$repo" --example` for an existing example batch. Only `first`, `next` and `all` can send prompts to the configured provider. The local release check is opt-in. For historical readback after retiring the Agent checkout, the current source (not the published 0.9.0 package) includes an [archive reader](docs/candidate.md#retire-the-checkout-keep-the-original-private-archive) that accepts the original private archive and independently registered digests; it cannot dispatch or qualify a release.
