# Fundlix Eval

A small, offline tool for checking saved answers against explicit rubrics. It does not call a model, fetch data, or require a database. All example inputs and answers are fictional. [中文](README.zh-CN.md)

## Run it

Node.js 22+:

```sh
npm run demo
npm test
```

No install step. The demo writes `demo-output/result.json` and `demo-output/result.md`. Run your own files with `node src/cli.mjs cases.json answers.json output-directory`. Report files in the selected output directory are replaced on each successful run.

## Batch scoring in one command

```sh
npm run demo:batch
```

The offline demonstration takes all ten frozen v2 questions through the bundled synthetic CLI's `run submit`, `run work`, and `run report` shapes, then scores their reports. It uses no API key, network, database or external model. Output is explicitly synthetic even when all ten pass. Run it again to reuse the same result rather than submit again.

For reports from the real Fundlix CLI, use the private directory already created by `prepare-v2` (or `prepare` for an existing v1 batch). Save original `run report` JSON at the paths listed in `tasks.json`, then replace the manual seal and score steps with:

```sh
node src/cli-batch.mjs score "$batch"
```

It attaches the available reports and writes `summary.json`, `result.json`, `result.md` and `provenance.json` in a directory named for that exact evidence snapshot. Identical inputs reuse it; newly available reports produce a new snapshot without overwriting the old one. Failed or missing originals stay in the ten-case denominator, unscored. A low score does not trigger a retry. This mode only reads saved CLI output; it does not submit, work, load credentials, claim provider usage or publish a release. Live submission and billing remain with the operator's approved Fundlix execution path.

For an already sealed v1 batch, `node src/cli-batch.mjs regrade "$batch"` creates a separate v2 score from the exact original `manifest.ready.json` and its reports. If the original manifest has a different basename, pass it as the last argument (for example `manifest.frozen.json`). It does not discover new captures, change the manifest, or overwrite v1 results.

## Freeze a stratified comparison sample

[This public plan](examples/native/frozen-strata.json) chooses five fictional questions across three required groups. Freeze it before collecting answers. The same seed gives the same manifest bytes even if case, group or candidate order changes. An underfilled group fails instead of borrowing cases from another group.

```sh
node src/cli-batch.mjs freeze examples/native/v1.4-cli-cases-v2.json \
  examples/native/frozen-strata.json dexter-preview > selection.json
node src/prepare-cli-smoke.mjs prepare-frozen "$leftBatch" left-test selection.json
node src/prepare-cli-smoke.mjs prepare-frozen "$rightBatch" right-test selection.json
# After saving each side's original CLI reports, use the normal scoring command.
node src/cli-batch.mjs score "$leftBatch"
node src/cli-batch.mjs score "$rightBatch"
node src/cli-batch.mjs pair "$leftScoreDirectory" "$rightScoreDirectory"
```

Pairing requires identical frozen selection and applied-rubric hashes. Different runs have different submission manifests; those must still independently verify against the frozen selection. If using `regrade` on two originally frozen v1 batches, compare only their v2 results; don't mix v1 and v2. The summary gives counts and how many cases were scored on both sides, never raw replies or usage. Do not mix synthetic and operator captures. This is sampling and offline comparison, not model dispatch, a significance test, or the ten-case release smoke.

## What the result means

- [Casebook](examples/cases.json): give each case and rubric a version, list weighted criteria, and set a passing score. A criterion matches one of its accepted **whole lines** after Unicode, whitespace and case normalization.
- [Answers](examples/answers.json): bind every supplied answer to the exact case and rubric versions. Use `completed`, `pending` or `failed`; a case with no entry is `missing`. Only completed answers earn points. Unscored points are null in JSON, not zero.
- A forbidden phrase is checked independently. It blocks a completed answer even when the point threshold is met. The report shows the matched rule; it does not reproduce the full answer.

The examples deliberately use short, structured answers. Literal rules cannot judge paraphrases, conflicting claims, negation, or evidence quality. Use these checks for regression tests, not as a substitute for review or investment advice.

## Score a Fundlix CLI report

`npm run demo:fundlix` runs the whole path with a fictional native CLI report: it checks the published text, grades the submitted case, and prints the score **1/1** alongside the matching line. No key, model, database, install step or network is involved. A successful fixture does **not** prove that a real model ran.

For an existing run, keep the handoff local:

1. **At submission**, record the case ID and version, rubric version, Run ID and SHA-256 of the exact UTF-8 question (no added newline) in a trusted local manifest. Follow [the example](examples/native/manifest.json), but set `sourceType` to `operator-capture`. The CLI report cannot independently identify the submitted prompt. Do not assign a question to an answer after seeing it.
2. On the machine holding the run, save the output of Fundlix’s `run report --project PROJECT --run RUN` as the manifest’s relative report file. Keep the actual report and submission record private. Set `report` to `null` if no original report is available.
3. From this repo, run:

```sh
node src/score-fundlix.mjs examples/cases.json /private/batch/manifest.json /private/batch/new-results
```

The optional **new** output directory receives `result.md`, `result.json` and `provenance.json`; without it, the command prints a Markdown score only. Scores cover the declared batch, not unrelated questions in the casebook. Pending, failed and missing originals remain unscored, never zero. The offline importer checks the original text’s byte count/hash, matching publication fields, submitted prompt hash and rubric version. These are consistency checks, not authentication or evidence of a paid invocation. Usage is unknown unless separately observed by the original caller. Use `result.json` verdicts, not successful process exit, to determine pass/fail.

## Ten-case v1.4 CLI smoke

The [frozen smoke casebook](examples/native/v1.4-cli-cases.json) tests short, fictional wealth and research scenarios with exact answer rules. It exercises original answer delivery and scoring, not general financial advice, file or data tools, or portfolio suitability.

From this repo, create a fresh **private** batch directory outside the checkout before you submit:

```sh
batch=/private/fundlix-v140-run-01
node src/prepare-cli-smoke.mjs prepare "$batch" f140rc1
```

The `tasks.json` file lists the Run IDs, exact UTF-8 question files (no extra newline) and expected paths for original CLI reports. Send only each listed question file with its Run ID. Do not include answer keys, a PDF, private data, or network tools. Save each original `run report` JSON at its listed path under `reports/` (owner access only). The helper never runs Fundlix or calls a model. An optional final argument to `prepare` reuses an existing lantern Run for a bridge check; omit it for a new release candidate's own 10-run batch.

```sh
node src/prepare-cli-smoke.mjs seal "$batch"
node src/score-fundlix.mjs examples/native/v1.4-cli-cases.json "$batch/manifest.ready.json" "$batch/scores"
```

The denominator stays ten even if reports are missing. `seal` does not certify that a capture is complete; the grader checks original text and reports per-case status. For another score snapshot, seal to a new basename such as `manifest.final.json` and use a new output directory. Keep actual captures and usage records private. The preparation helper and Eval do not attest to a provider call.

### Prepare a new v2 batch

For new runs, use `prepare-v2` instead of `prepare`; never pass a prior Run ID to it. After saving the reports at the paths listed in `tasks.json`, seal and score directly with the v2 casebook:

```sh
node src/prepare-cli-smoke.mjs prepare-v2 "$batch" f140rc2
# Run the listed questions; save each original CLI report before sealing.
node src/prepare-cli-smoke.mjs seal "$batch"
node src/score-fundlix.mjs examples/native/v1.4-cli-cases-v2.json "$batch/manifest.ready.json" "$batch/scores"
```

### Regrade frozen captures with the v2 punctuation rule

[V2](examples/native/v1.4-cli-cases-v2.json) accepts one final Chinese stop character (`。`) on a reply that, after trimming the outside whitespace, consists of one physical line. It does not discard decimal points, commas, ASCII periods, repeated punctuation, extra lines, or changed values. V1 remains strict. To reproduce a score from existing original reports without resubmitting a question:

```sh
node src/score-fundlix.mjs --regrade \
  examples/native/v1.4-cli-cases.json \
  examples/native/v1.4-cli-cases-v2.json \
  "$batch/manifest.ready.json" "$batch/scores-v2"
```

Use the unchanged v1 submission manifest and original report files. The tool verifies that original binding first, then allows only the punctuation-rule and version change. Give it a new output directory: v2 provenance records the original casebook and recomputed v1 score hashes, plus the retained report and answer hashes. The original files and previous score directories stay unchanged. This is rescoring, not a new model run.

[MIT](LICENSE)

## Contributing

[Pick a starter, claim it, and submit verifiable results](CONTRIBUTING.md).
