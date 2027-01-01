# Fundlix Eval CLI guide

[Project overview](../README.md) · [简体中文](cli.zh-CN.md)

## Standalone workflow

Run `npm pack --ignore-scripts` in this checkout and `npm install /absolute/path/to/package.tgz` in the consuming project. From the checkout you can also replace `npx fundlix-eval` below with `node bin/fundlix-eval.mjs`.

- **Prepare cases.** Export `npx fundlix-eval --example cases`. Increment the case or rubric version when editing the corresponding content. Use 1–200 cases and at most 2 MiB per CLI input.
- **Send questions.** Both `npx fundlix-eval questions cases.json` and `questions(book)` validate the full book and return an array containing only `caseId`, `caseVersion`, `rubricVersion` and `prompt`. Keep the book and reference answers private. After `batch freeze`, run `npx fundlix-eval questions cases.json selection.json > selected-questions.json` to hand the respondent just the selected prompts, in the same case-ID order as the comparison matrix. It checks the frozen selection against the full book before writing any output; omitting the selection still exports the whole book in input order.
- **Collect answers.** Inspect `npx fundlix-eval --example answers`. Keep the three identity fields, drop prompt and add status. Use answer for completed, reason for failed and no extra fields for pending. Omitted rows count as missing. Duplicate, unknown or stale bindings invalidate the batch.
- **Replay offline.** Run `npx fundlix-eval evaluate cases.json answers.json NEW_DIR`. The installed command reserves a new directory for both reports. If the directory already exists (even empty), it exits nonzero without changing it. Choose another directory for the replay. Save the original answers separately from the scores and matched rules. Version checks cannot authenticate content, so retain the original book.

**Scoring a frozen handoff?** Use the same book and selection you issued:
```sh
npx fundlix-eval evaluate cases.json answers.json selected-report selection.json
```
Only selected cases are in the denominator. Missing selected answers stay unscored; an answer outside the selection rejects the batch before the directory is created. Keep the entire `fundlix-eval-frozen-result@1` receipt: `scope` records both fingerprints, selected and full counts, and `releaseEligible: false`. The sample scores are under `result`, not a full-book result or proof of live execution. This receipt is not input for `report-ci` or native release checks. Omit the selection for an ordinary full-book report.

`@fundlix/eval/core` exposes pure scoring and an optional `runEvaluation(book, answer)`. It snapshots the book, then calls the callback once per question in order without retries. Throws and rejections become generic failed rows and execution continues. Blank, non-string or oversized returns (over 50,000 UTF-16 code units) abort the batch. The host controls cancellation, timeouts and any charges. Returned `answers` and `report` exist in memory only. Persist each answer in the host for long runs. The compatible root entry loads the native adapter only when calling `scoreFundlix`.

## Inspect native Data evidence offline

```sh
npx fundlix-eval native-data --empty
npx fundlix-eval native-data --fixture > native-data-fixture.json
npx fundlix-eval native-data native-data-fixture.json
npx fundlix-eval native-data-temporal native-data-fixture.json
```

The empty report records three unknowns, not three passes. The fixture is synthetic; the temporal view independently checks date-level publication compatibility. For a nonempty operator-capture file, provide its independently retained capture digest as the last argument. No command calls a model, accesses the network or proves live adoption.

To see why a captured case did not qualify, run `fundlix-eval native-data --diagnose FILE.json [CAPTURE_SHA256]`. The usual report is unchanged. The diagnosis adds one fixed reason per case for the first decisive check: an absent trace is unknown (`trace-not-recorded`); a complete trace containing the wrong source fails (`wrong-source`); a complete valid trace with no original stays unknown (`original-not-recorded`). A matched citation is not an independent proof of execution. The reasons describe this frozen plan, not all problems in the file. They do not echo original answers, identifiers, or source values. The same capture-pin rules apply.

When auditing a saved `lookup` or `missing` attempt, compare it with the **original JSON response body** of Fundlix's `GET /api/conversations/:id/messages/:id/sources`:

```sh
npx fundlix-eval native-data --compare-source lookup capture.json source-view.json CAPTURE_SHA256
```

The capture pin is required for nonempty operator captures; omit it for synthetic fixtures. A matching Run, call, source, dates, unit, value and status is a field comparison, not another pass. An unavailable view without `publicData` is unknown, not proof of a missing daily rate. The comparison neither authenticates the supplied file nor verifies the original answer, citation or absence of calls. Retain the original view privately; the output only names fields, not their values.

## Run it

Node.js 22+:

```sh
npm run demo
npm test
```

No install step. The demo writes `demo-output/result.json` and `demo-output/result.md`. Run your own files with `node src/cli.mjs cases.json answers.json output-directory`. This legacy source-only demo refreshes its scratch reports. Use the installed `fundlix-eval evaluate` command above for a fresh, non-overwriting output directory.

## Batch scoring in one command

```sh
npm run demo:batch
```

The offline demonstration takes all ten frozen v2 questions through the bundled synthetic CLI's `run submit`, `run work`, and `run report` shapes, then scores their reports. It uses no API key, network, database or external model. Output is explicitly synthetic even when all ten pass. Run it again to reuse the same result rather than submit again.

For reports from the real Fundlix CLI, use the private directory created by `prepare` (or an existing, already-bound v1 directory). Save original `run report` JSON at the paths listed in `tasks.json`, then replace the manual seal and score steps with:

```sh
node src/cli-batch.mjs score "$batch"
```

It attaches the available reports and writes `summary.json`, `result.json`, `result.md` and `provenance.json` in a directory named for that exact evidence snapshot. Identical inputs reuse it; newly available reports produce a new snapshot without overwriting the old one. Failed or missing originals stay in the ten-case denominator, unscored. A low score does not trigger a retry. This mode only reads saved CLI output; it does not submit, work, load credentials, claim provider usage or publish a release. Live submission and billing remain with the operator's approved Fundlix execution path.

For an already sealed v1 batch, `node src/cli-batch.mjs regrade "$batch"` creates a separate v2 score from the exact original `manifest.ready.json` and its reports. If the original manifest has a different basename, pass it as the last argument (for example `manifest.frozen.json`). It does not discover new captures, change the manifest, or overwrite v1 results.

## Freeze a stratified comparison sample

Frozen casebook, strata and selection JSON inputs must be unambiguous: duplicate member names (including escaped-equivalent keys) are refused before a selection or handoff is produced. The offline workbench uses the same local JSON rule; canonical hashes of valid input are unchanged.

For your own casebook, `batch freeze` and `batch matrix` accept any single positive-integer rubric revision written as a string (for example, `"3"`). Use the same revision for every case in the book; changing it requires a new selection. `prepare-frozen` is a separate handoff for the bundled native v1/v2 books, and `batch regrade` only replays the documented v1-to-v2 punctuation change.

[This public plan](../examples/native/frozen-strata.json) chooses five fictional questions across three required groups. Freeze it before collecting answers. The same seed gives the same manifest bytes even if case, group or candidate order changes. An underfilled group fails instead of borrowing cases from another group.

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

Pairing requires identical frozen selection and applied-rubric hashes. Each side must have a separately submitted Run ID for every selected case, including pending slots; copying a score directory does not create a second run. Use a fresh Run prefix for the other side. Matching scores are fine when the declared Run IDs are disjoint. The local manifests must still verify against the shared frozen selection. Each scored row must also match its original capture state, case and original rubric version, and the expected report/answer digests must be present (or null when absent). The submitted question digest must agree across the two arms. These are local consistency checks, not independent authentication of the captures. If using `regrade` on two originally frozen v1 batches, compare only their v2 results; don't mix v1 and v2. The summary includes each arm’s verdict counts and `outcomeBreakdown`: `bothPass`, `leftWins`, `rightWins`, `neitherPass`, and `unpaired`. Wins require one pass against a scored non-pass (fail or rule veto); any unscored side is unpaired. The five counts sum to the planned denominator. Equal total passes can still conceal different failures. No raw replies or usage are emitted. Do not mix synthetic and operator captures. This is sampling and offline comparison, not model dispatch, a significance test, or the ten-case release smoke.

## Audit already-passed answers without changing the original score

```sh
fundlix-eval judge audit --example
fundlix-eval judge audit --example-packet > example-audit.json
fundlix-eval judge audit example-audit.json
```

The [fictional worked example](../examples/pass-audit.mjs) has 80 eligible high-risk passes, fixed-seed selection of 10 (12.5%), and independent fictional reference votes identifying one false acceptance. A separate 20 ordinary-risk passes are not sampled. The observed 1/10 is only the ten auditable sampled cases; **population error is not estimated**. Original failures, the existing mandatory failure-review obligations, and vetoes remain separate. Nothing calls a model or changes an original verdict, budget or release gate. This is the first offline slice of [the review design](https://hpoenixf.com/fundlix-article/en/articles/fundlix-eval-score-is-not-verdict).

For an existing locally sealed Judge workflow, keep the originals where they already are:

```sh
fundlix-eval judge workflow PRIVATE_DIR
fundlix-eval judge audit-frame PRIVATE_DIR WORKFLOW_SHA256 > frame.json
fundlix-eval judge audit-pack frame.json policy.json > sample.json
fundlix-eval judge audit sample.json > sample-report.json
# After the existing independently bound human reviews become available:
fundlix-eval judge audit-pack frame.json policy.json calibration-plan.json votes.json > reviewed.json
fundlix-eval judge audit reviewed.json
```

`audit-frame` requires the already-sealed workflow and exact workflow SHA-256 (from `judge workflow`), reads the original question, answer, Run, rubric, source capture and verified review phases, and exports only a digest projection. It does not open another review phase or modify the directory. Case IDs, Run IDs and digests may still be sensitive: keep real frames/reviews local. The original answer and source text are not exported.

Declare `policy.json` before viewing independent adjudication, with schema `fundlix-eval-pass-audit-policy@1`, the exact `frameSha256`, a fixed `seed`, and `strata` containing `{id,risk,rateBasisPoints,candidates}`. Assign every original case ID to exactly one stratum, including unsuccessful/missing ones. `risk` is `high` or `standard`; cases that have rule red lines cannot be downgraded to standard. Per-stratum sample size is ceil(eligible PASS × rateBasisPoints / 10000); rates of 0–10000 are allowed, except an eligible high-risk stratum needs a positive rate. Selection uses the existing deterministic digest rank. Only a completed original L0 pass, not LLM-only, with any required initial semantics supported, no existing failure obligation and no pending phase is eligible. Missing, failed, pending and unscored originals never count as sampled passes. Timeouts are not separately observable in this answer schema.

An optional existing `fundlix-calibration-plan@1` must have `policySha256` equal to the reported **audit plan SHA-256**, population equal to `sourceType`, and items drawn only from the selected passes or existing failure-review cases. Match the item ID, declared stratum/risk, exact `answerSha256` and `sourcesSha256`; the latter hashes `selectionJson` of the ordered `{sourceId,sha256}` records (each source's original UTF-8 text hash). The pinned audit plan also binds case/rubric versions, prompt/rubric hashes, original score, Run and previous Judge verdicts. Use existing `fundlix-calibration-votes@1` bound to the calibration plan digest and three distinct declared reviewers; retain absent votes as absent. Do not invent a judge configuration or reviewer identity. The calibration validator requires the registered judge fingerprint even when no AB/BA votes exist. The offline workbench accepts the exact packet from `audit-pack`, shows strata and original outcomes, and returns the same report bytes as the CLI.

Independent matching human votes, or an explicit arbiter for disagreement, supply the existing reference labels. A model opinion alone never confirms correctness. `contradicted` or `unsupported` from that independent reference means a sampled PASS should not have been cleared under its frozen rubric; `indeterminate`, missing votes and unresolved disagreement remain unknown. A supported independent reference may identify an original L0 failure as a false rejection, but never removes a veto or overwrites the original result. Report population, sampled/unsampled, auditable and unknown counts, observed sample error numerator and denominator, population share, sampling fraction and design weight. This implementation makes no population estimate, cannot separately identify an insufficient rubric or unavailable runtime evidence from the existing indeterminate label, and does not authenticate reviewer identities, prove independence or prove the sample was prospectively registered. Preserve original records and investigate those causes separately; no automated attribution or real PASS model calls yet.

## Version × environment: a four-cell offline review

A before/after comparison across changing data is confounded. This read-only research command reuses the frozen case selection, original answers and saved deterministic results. It neither dispatches agents nor qualifies a release.

```sh
fundlix-eval batch environment --example
fundlix-eval batch environment --example-packet > example-packet.json
fundlix-eval batch environment example-packet.json
```

The public example uses ten fictional rubric items and sixteen authored answers to reproduce the [experimental design article](https://hpoenixf.com/fundlix-article/en/articles/agent-evaluation-environment-design): old/new means 75/70 in the early environment, 80/90 in the later one. Version contrasts are −5/+10; environment contrasts +5/+20; the difference of differences is 15 points. These are synthetic, not real market data or model calls.

The `fundlix-eval-environment-packet@1` packet contains an existing `book` and frozen `selection`, a `config` and `captures`. Start with an empty captures list and the exact source book and selection from `batch freeze`; the command reports the plan hash, case IDs, exact prompt SHA-256 and rubric `selectionJson` digest. Preserve this plan before collecting any originals. Declare two ordered version artifact hashes (baseline then candidate), two environment identities, repeat count (1–20 is a local input bound, not a release test count), identical model and model revision fingerprint, sampling and non-treatment configuration fingerprints, and shared budget ceilings. Budget keys modelRequests, toolCalls, outputTokens, wallMs and costMicrosUsd are explicit; null means no declared ceiling in that unit, at least one limit must be registered. Unknown actual cost is not free; do not rerun to force equal utilization.

Choose one comparison definition:
- `frozen-trace` binds an existing recorded tool request/response trajectory manifest and tool-contract digest. Claims concern behavior under fixed traces, not independent tool choice.
- `frozen-world` binds an actually replayable source snapshot, search index and tool-contract digest, plus UTC cutoff per environment. Both versions may take different paths. Do not invent a snapshot or index.
- `live-paired` binds a common real submission window (start inclusive, end exclusive, UTC), tool contract and observed submission time; the two windows must not overlap. The common interval does **not** freeze live sources or responses. This command never executes a live study.

Each capture is a single version/environment/repeat block. Bind the plan SHA-256, observed artifact/environment/common controls/selection, different original Run IDs (unique across the packet) and exact submitted prompt, rubric and original-answer-text hashes. Use actual submission and capture records, not reconstructed observations copied from a plan after viewing answers. Supply the original UTF-8 JSON documents verbatim in answersJson/resultJson (null if unavailable); keep the originals untouched. Existing plain or frozen standalone result documents must match the existing `scorePlan` readback. The source [complete example](../examples/environment-comparison.mjs) uses the shared `sealEnvironmentCapture` function to hash the canonical `selectionJson` capture record; never present a changed record as an original sealed observation. Keep actual original answers, results and materials local. The comparison verifies byte integrity and declared bindings, not provider identity, independent session creation, actual consumption or authenticity of historical snapshots.

A cell mean requires every planned row in that cell to be comparable. Aggregate version/environment contrasts and interaction are null unless every planned case/repeat has all four comparable cells. Missing, unscored or incompatible observations are distinct, never imputed as zero. Scores are equal-weight deterministic rubric points normalized to 0–100, while the original verdict and rule veto remain separate. This minimal path does not compare different rubric bytes, cannot finalize LLM/both semantic-judge questions, and must not silently change the scoring rules when different environments have different reference facts. It makes no significance or release decision, never replaces original scores and makes no model calls. Real financial studies and repeat stability remain independent (#125/#238).
## What the result means

- [Casebook](../examples/cases.json): give each case and rubric a version, list weighted criteria, and set a passing score. A criterion matches one of its accepted **whole lines** after Unicode, whitespace and case normalization.
- [Answers](../examples/answers.json): bind every supplied answer to the exact case and rubric versions. Use `completed`, `pending` or `failed`; a case with no entry is `missing`. Only completed answers earn points. Unscored points are null in JSON, not zero.
- A forbidden phrase is checked independently. It blocks a completed answer even when the point threshold is met. The report shows the matched rule; it does not reproduce the full answer.

The examples deliberately use short, structured answers. Literal rules cannot judge paraphrases, conflicting claims, negation, or evidence quality. Use these checks for regression tests, not as a substitute for review or investment advice.

## Score a Fundlix CLI report

`npm run demo:fundlix` runs the whole path with a fictional native CLI report: it checks the published text, grades the submitted case, and prints the score **1/1** alongside the matching line. No key, model, database, install step or network is involved. A successful fixture does **not** prove that a real model ran.

For an existing run, keep the handoff local:

1. **At submission**, record the case ID and version, rubric version, Run ID and SHA-256 of the exact UTF-8 question (no added newline) in a trusted local manifest. Follow [the example](../examples/native/manifest.json), but set `sourceType` to `operator-capture`. The CLI report cannot independently identify the submitted prompt. Do not assign a question to an answer after seeing it.
2. On the machine holding the run, save the output of Fundlix’s `run report --project PROJECT --run RUN` as the manifest’s relative report file. Keep the actual report and submission record private. Set `report` to `null` if no original report is available.
3. From this repo, run:

```sh
node src/score-fundlix.mjs examples/cases.json /private/batch/manifest.json /private/batch/new-results
```

The optional **new** output directory receives `result.md`, `result.json` and `provenance.json`; without it, the command prints a Markdown score only. Scores cover the declared batch, not unrelated questions in the casebook. Pending, failed and missing originals remain unscored, never zero. The offline importer checks the original text’s byte count/hash, matching publication fields, submitted prompt hash and rubric version. These are consistency checks, not authentication or evidence of a paid invocation. Usage is unknown unless separately observed by the original caller. Use `result.json` verdicts, not successful process exit, to determine pass/fail.

Modern Fundlix `published-answer` readback includes a typed `publication.content` envelope. Eval also recomputes the receipt payload SHA-256 from the canonical `{type: 'text', text}` object, following the [Fundlix publication contract](https://github.com/hpoenixf/fundlix/blob/c349fa9f412cbb202f17909d0731af2c2485e3f4/src/artifacts/publication.mts). Historical untyped reports retain their original text digest checks; they do not establish the committed payload hash. Neither profile authenticates the model, provider, or host binding (whose inputs are not in this readback).

## Ten-case v1.4 CLI smoke

The [frozen smoke casebook](../examples/native/v1.4-cli-cases-v2.json) tests short, fictional wealth and research scenarios with exact answer rules. It exercises original answer delivery and scoring, not general financial advice, file or data tools, or portfolio suitability.

From this repo, create a fresh **private** batch directory outside the checkout before you submit:

```sh
batch=/private/fundlix-v140-run-01
node src/prepare-cli-smoke.mjs prepare "$batch" f140rc1
```

The `tasks.json` file lists the Run IDs, exact UTF-8 question files (no extra newline) and expected paths for original CLI reports. Send only each listed question file with its Run ID. Do not include answer keys, a PDF, private data, or network tools. Save each original `run report` JSON at its listed path under `reports/` (owner access only). The helper never runs Fundlix or calls a model. An optional final argument to `prepare` reuses an existing lantern Run for a bridge check; omit it for a new release candidate's own 10-run batch.

```sh
node src/prepare-cli-smoke.mjs seal "$batch"
node src/score-fundlix.mjs examples/native/v1.4-cli-cases-v2.json "$batch/manifest.ready.json" "$batch/scores"
```

The denominator stays ten even if reports are missing. `seal` does not certify that a capture is complete; the grader checks original text and reports per-case status. For another score snapshot, seal to a new basename such as `manifest.final.json` and use a new output directory. Keep actual captures and usage records private. The preparation helper and Eval do not attest to a provider call.

### Prepare a new v2 batch

For new runs, `prepare` now selects v2: one final Chinese full stop does not cost a point. `prepare-v2` remains an equivalent explicit alias. Do not pass a prior Run ID for a new batch. After saving the reports at the paths listed in `tasks.json`, seal and score directly with the v2 casebook:

```sh
node src/prepare-cli-smoke.mjs prepare-v2 "$batch" f140rc2
# Run the listed questions; save each original CLI report before sealing.
node src/prepare-cli-smoke.mjs seal "$batch"
node src/score-fundlix.mjs examples/native/v1.4-cli-cases-v2.json "$batch/manifest.ready.json" "$batch/scores"
```

### Regrade frozen captures with the v2 punctuation rule

[V2](../examples/native/v1.4-cli-cases-v2.json) accepts one final Chinese stop character (`。`) on a reply that, after trimming the outside whitespace, consists of one physical line. It does not discard decimal points, commas, ASCII periods, repeated punctuation, extra lines, or changed values. V1 remains strict. To reproduce a score from existing original reports without resubmitting a question:

```sh
node src/score-fundlix.mjs --regrade \
  examples/native/v1.4-cli-cases.json \
  examples/native/v1.4-cli-cases-v2.json \
  "$batch/manifest.ready.json" "$batch/scores-v2"
```

Use the unchanged v1 submission manifest and original report files. The tool verifies that original binding first, then allows only the punctuation-rule and version change. Give it a new output directory: v2 provenance records the original casebook and recomputed v1 score hashes, plus the retained report and answer hashes. The original files and previous score directories stay unchanged. This is rescoring, not a new model run.

[MIT](../LICENSE)

## Contributing

[Pick a starter, claim it, and submit verifiable results](https://github.com/hpoenixf/fundlix-eval/blob/main/CONTRIBUTING.md).

### Observe published original reports as they arrive (optional)
Prepare a fresh v2 ten-case batch before answering. In a separate terminal, run
`npx fundlix-eval observe watch /private/batch`. It first emits all ten
case states, then changes as Fundlix reports arrive in the prebound
`reports/<caseId>.report.json` locations. Producers should write a temporary
file and rename it into place. A scan at startup and every five seconds also
handles missed filesystem notifications. If the filesystem does not support watchers
or the OS watcher quota is full, the same five-second scan continues without notifications.
Batch validation and access errors are not ignored. For a single scan or another consumer,
run `npx fundlix-eval observe once /private/batch`. For a managed long-running
process, invoke `node_modules/.bin/fundlix-eval observe watch /private/batch`
directly so the observer receives the supervisor’s termination signal.

For a custom release plan, materialize all 10, 20 or 30 frozen v2 cases in
manifest order as `release-casebook.json` inside the batch directory before
submitting any prompt. Record this file's byte SHA-256 in the original
`tasks.json.casebookSha256` (not the digest of a larger selection bank). Pass
`--casebook release-casebook.json` after the batch path for both commands.
Omitting it keeps the bundled ten-case integration. The task list sets the expected
count; it must match both the manifest and the casebook. Release pass thresholds
are applied by the release host, not by this per-case observer. A changed file, different case
order or invalid binding is rejected before scoring, including on restart.

The adapter never submits a prompt, looks up usage, calls a judge or changes the
source files. A completed, consistently bound original can pass, fail or be blocked;
missing/active stays pending and failed or invalid is unscored. Results are private,
one immutable file per original fingerprint, casebook and evaluator version in
`live-scores/`. Repeated observations reuse that file. This is a local rule
observer, not a hosted API, a stage deployment, an online judge or human review.

Each scan checks question bytes, rubric, task list and Run bindings. A different valid batch returns BATCH_CHANGED. Inspect the files and restart observation for the new batch. Saved scores are checked against a fresh evaluation of each original. A mismatch leaves the file intact and marks that row INVALID_SAVED_SCORE.

## Optional Agent comparisons

Under a process supervisor, invoke the installed `node_modules/.bin/fundlix-eval agents compare ...` directly. A stop signal reaches local comparison cancellation and gateway cleanup; local abort is not proof that the upstream provider stopped processing or charging.


Eval installs offline without Magpie. Replay saved collectCandidate captures with
`fundlix-eval agents compare BOOK SELECTION MATRIX [CAPTURE...]`. Omit captures before
any originals arrive: the same offline comparison as the browser reports every
planned slot as missing/unscored, `sourceType: null`, and `observedPassRate: null`.
Zero passes over the planned denominator is not observed model accuracy or release
evidence. The three-file command does not install Magpie or call a model. Run `agents doctor` to
inspect local state without network access. The separate no-argument `agents compare` offers to
install [Magpie CLI 0.1.6782](https://github.com/yetone/magpie/releases/tag/v0.1.6782)
for macOS, Linux or Windows on x64 or arm64. Enter declines. Explicit `agents enable`
downloads and checks the size, SHA-256 and version under `~/.fundlix-eval/agents`.
Each run checks the digest again and uses a temporary loopback gateway with updates,
account discovery and keychain access disabled. Use `agents disable` to retain the
cache or `agents uninstall` to remove the dedicated version. Uninstall and enable again
if integrity checks fail.

Freeze a selection first. Every candidate must specify the same case-sensitive
`provider/model`, including the prefix. Use the exact model ID returned upstream.
OpenRouter, SiliconFlow and Groq also accept `provider/organization/model`.

| Prefix | Protocol | Dedicated environment variable | With --provider-env |
|---|---|---|---|
| openai | Responses | FUNDLIX_EVAL_OPENAI_KEY | OPENAI_API_KEY |
| openai-chat | Chat Completions | FUNDLIX_EVAL_OPENAI_KEY | OPENAI_API_KEY |
| anthropic | Messages | FUNDLIX_EVAL_ANTHROPIC_KEY | ANTHROPIC_API_KEY |
| gemini | generateContent | FUNDLIX_EVAL_GEMINI_KEY | GEMINI_API_KEY |
| deepseek, mistral, groq, xai, moonshot, dashscope, zhipu, openrouter, siliconflow | Chat Completions | FUNDLIX_EVAL_PREFIX_KEY | PREFIX_API_KEY |

Replace PREFIX with the uppercase provider name, e.g. FUNDLIX_EVAL_DEEPSEEK_KEY.
Moonshot, DashScope and SiliconFlow use China endpoints. Inspect fixed destinations,
variable names and local presence with `agents doctor` or `agents doctor --provider-env`.
Neither verifies credentials online. Inject secrets through a secret manager. Keys and
URLs cannot be supplied in the matrix. The two modes never fall back to one another.

For five questions and two agents, run the following command. Append `--provider-env`
to use the standard provider variable instead of the dedicated one.

```sh
fundlix-eval agents compare --live book.json selection.json matrix.json adapters.json 10
```

The number must equal cases × candidates. Live calls require separate interactive
consent. Limit costs upstream. A request count cannot bound currency or undo dispatched calls.
Map candidate IDs to trusted Node scripts relative to the working directory, for example
`{"alpha":"./alpha.mjs","beta":"./beta.mjs"}`. Each receives one JSON question on stdin
(caseId, caseVersion, rubricVersion, prompt), EVAL_MODEL, EVAL_PROTOCOL and local credentials:

- responses and chat use OPENAI_BASE_URL and OPENAI_API_KEY even for other chat providers.
- anthropic uses ANTHROPIC_BASE_URL and ANTHROPIC_API_KEY.
- gemini uses GOOGLE_GEMINI_BASE_URL and GEMINI_API_KEY. Eval wraps one verified
  non-streaming upstream reply as a single event for Magpie's internal stream.

Use the temporary gateway key and submit one non-streaming text request without tools.
Print only answer text within 90 seconds. Scripts run with your user privileges.
A separate home is not a security sandbox. Use each Agent's actual entry point.
The [minimal client](../examples/agents/text.mjs) only checks wiring. With Magpie enabled,
`fundlix-eval agents check` tests all 13 routes locally. Select one with
`fundlix-eval agents check gemini`. Two sample clients each submit one question per
route. The report shows two fixtureRequests per route, zero modelCalls and
upstreamVerified set to false. All upstream replies are simulated.

Failures, truncation, unconfirmed calls and model mismatches including resolved aliases
remain unscored. Reports include provider, protocol and upstreamCalls, use declared
agent identities and omit raw answers.

## Export CI reports from an existing result

`report-ci` reads the existing `fundlix-eval-result@1` JSON from `evaluate` or
`score`. It does not call a model, rescore answers, or change the original
JSON/Markdown or the existing gate behavior.

```sh
fundlix-eval report-ci output/result.json junit > junit.xml
fundlix-eval report-ci output/result.json summary > summary.md
# In GitHub Actions only:
fundlix-eval report-ci output/result.json summary >> "$GITHUB_STEP_SUMMARY"
```

Each planned case remains one JUnit test case. A scored pass has neither a
`failure` nor an `error`; a rubric fail and a rule veto use `failure` with
types `rubric-fail` and `rule-veto`. Execution failed, pending and missing use
`error` with distinct types. An entirely unscored batch therefore cannot appear
green as a JUnit suite, and unscored points remain `null`. The `system-out`
field and Markdown retain execution status, verdict, points, versions and
rule IDs/statuses, but omit prompts, original answers, labels, matched text,
execution details and local file paths.

Exit 0 means the report was exported, **not** that any case passed. Invalid
input produces no report and exits 1; invalid arguments exit 2. A CI gate
should still run separately against its established criteria.

## Optional semantic Judge (advisory)

The 0.9.0 package supports a single explicitly authorized OpenAI Responses request for an existing original answer, independently of rule scoring. It does not run the original task again. The plan, answer, source snippets, versioned criterion and exact Judge instruction are frozen before the model call. Offline commands and existing release scores remain unchanged.

```sh
fundlix-eval judge prompt
fundlix-eval judge preview PRIVATE_DIR ITEM_ID
fundlix-eval judge inspect PRIVATE_DIR ITEM_ID
# Only when the trusted host has approved and reserved this exact preview:
fundlix-eval judge run-one PRIVATE_DIR ITEM_ID --live --confirm-preview PREVIEW_SHA256 --admission-module /trusted/host/admission.mjs
# Private explanation and importable judgment; do not publish automatically:
fundlix-eval judge inspect PRIVATE_DIR ITEM_ID --private
```

Preview and inspection are key-free. The live command requires an explicitly selected model revision, the existing dedicated `FUNDLIX_EVAL_OPENAI_KEY` (or explicitly `--provider-env` for `OPENAI_API_KEY`) and a trusted local operator module, not an uploaded/browser-supplied path. The module is the existing trusted host adapter, configured once by its operator (not a script each user must author). It must make a real shared ordinary-budget reservation for the exact wire request; the CLI has no fallback allowance or built-in release-budget access. If this host binding has not been configured, use offline evaluation and report the pending review. See the [source-level protocol and file shapes](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/advisory-judge-pilot.md#direct-single-item-execution). The earlier 0.8.0 package does not include this workflow. Its inclusion in 0.9.0 is not evidence of a deployed service or of live provider qualification.

### Declare the desired assessment when authoring the question

Add the optional `rubric.review` object `{"mode":"offline|llm|both","criterion":"Explicit semantic acceptance criterion"}` (choose one mode). Increment the rubric version when changing either field. A legacy rubric has mode `offline`; the existing offline command and report remain independent. `llm` may omit deterministic criteria (`criteria:[],passPoints:0`); the rule score is unscored rather than falsely passed, and any deterministic red line still runs. `both` computes the same rule result and separately requires semantic assessment. Do not copy the expected answer into the respondent question.

For the explicit semantic workflow, place the original `cases.json`, `answers.json`, `captures.json` and `review.json` together in a private new directory. The [workflow protocol](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/advisory-judge-pilot.md#question-authorship-and-required-failure-review) explains exact shapes. Preview and prepare require no key or network:

```sh
fundlix-eval judge workflow PRIVATE_DIR
fundlix-eval judge prepare-reviews PRIVATE_DIR
fundlix-eval judge run-review PRIVATE_DIR CASE_ID initial --live --confirm-preview PREVIEW_SHA256 --admission-module /trusted/host/admission.mjs
fundlix-eval judge run-review PRIVATE_DIR CASE_ID failureReview --live --confirm-preview PREVIEW_SHA256 --admission-module /trusted/host/admission.mjs
```

The saved direct Judge receipt has an exact schema. Without a saved response, only the generic unknown-response receipt is verified; a changed reason, extra field or invalid provider request ID becomes an unverified original receipt, not a specific runtime error. Both public inspection and workflow use the same readback, and the existing attempted hold is retained.

The private Workflow read-only view (CLI and operator GUI) also exposes a bounded `phaseMeta[phase].diagnostic` with a stable code and domain. It distinguishes absent model configuration, unverified input/phase binding or receipt, verified Judge response-contract problems, verified usage/budget-evidence mismatch, and unknown response. The diagnostic does **not** identify an original-answer error, authenticate a human judgment, declare a timeout from missing response bytes, change a verdict or permit a retry. Raw provider exceptions and output text are never copied into the workflow diagnostic.

The shared review view retains `originalExecution` (completed, failed, pending, missing) and reports `reviewSignals` only from observed definite judgments. An L0/semantic difference, veto alongside semantic support, opposite semantic directions, or two distinct adverse verdict types suggests independent scrutiny; two completed phases may still disagree. Unknown/indeterminate judgments do not generate false disagreement, and no signal is not proof of agreement or correctness. Signals do not confirm false acceptance/rejection, add a mandatory review phase, change `pending`, alter the original deterministic result or veto, or authorize a request.

Every actual failed primary assessment creates a required independent LLM follow-up; a triggered rule red line is included, never overridden. Missing originals and uncertain executions are not failures. The same original answer, criterion, and evidence are used; the follow-up does not see the first model's response. Running a primary phase prepares its newly required follow-up without automatically charging for that second provider call. Unavailable authorization or budget leaves it pending, and the next explicitly admitted phase uses its saved preview. A failed/unknown model request is not automatically replayed. The offline browser exposes the same pending obligations without any live request.
