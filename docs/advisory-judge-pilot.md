# Real Agent, external judge, independent human review

This advisory tool compares captured judgments on one frozen answer and source set. It does not execute Fundlix, call a model, choose a human winner, approve a release, verify a provider receipt, or change the L0 scorer. All four [example files](../examples/advisory-pilot/) are fictional, including the simulated judge and reviewer decisions.

## Try the reconciliation

From the repository root, with Node 22+:

```sh
node advisory/judge-reconcile.mjs bind \
  examples/advisory-pilot/plan.json examples/advisory-pilot/originals.json
node advisory/judge-reconcile.mjs compare \
  examples/advisory-pilot/plan.json examples/advisory-pilot/originals.json \
  examples/advisory-pilot/judgments.json examples/advisory-pilot/reviews.json
node --test test/judge-reconcile.test.mjs
```

The sample deliberately has four planned cases: one agreement, one disagreement, one judge-only case awaiting human review, and one case without an original answer. It is not a model run. The disagreement row includes both reasons and requests an independent second review for high risk and disagreement.

## Operator handoff for a live pilot

1. **Freeze the task list before execution.** In the original Fundlix manifest record case/rubric versions, Run IDs, and exact prompt digests. Start with 10 distinct questions and one primary criterion per question: 4 source/evidence questions, 3 numerical or period/unit questions, and 3 conflict or justified-abstention questions. Mark high-risk items in advance. Keep these separate from judge prompt development and the later #4/#5 comparisons.
2. **Run Fundlix through its authorized route.** Save the original answer and approved, redistributable evidence for the declared source slice. Record attempts with no answer too. In a private directory assemble the four files below; retain the original Fundlix manifest outside this tool. Use `operator-capture` only for genuine captures. This tool does not fetch sources, submit test questions, or ask for a key.
3. **Bind input before showing it to the judge or reviewer.** Place case ID, version, criterion, Run ID, risk and exact UTF-8 SHA-256 of original answer and each source snippet in `plan.json`. Include the immutable Judge model revision plus the exact prompt and rubric digests. A missing original uses both null answer and null digest. Run `bind`; record the printed plan SHA-256 in both decision files. Do not trim or normalize the UTF-8 strings before hashing; changing anything in the plan means previous decisions cannot be attached without an explicit new comparison.
4. **Capture the external model judgment.** Send only explicitly authorized, fictional or openly redistributable originals to the approved model route. Provide a prewritten rubric; require one of the four verdicts and a bounded reason, not chain of thought. Save its original structured response with the operator. Deliberately omit entries with no valid model verdict; keep evidence/request IDs when observed and use `providerRequestId: null` when absent. Never claim an inference or usage merely because the importer accepted a field.
5. **Have humans read the same originals without seeing the model decision.** A first reviewer independently annotates all ten cases that have an original, including cases the judge missed. A second reviewer independently reads every high-risk case and every disagreement, plus at least two other items preselected before model judging. Record both human decisions, the arbitration rationale if needed, and any remaining uncertainty in private notes; do not overwrite the first review or captured model response. The importer surfaces the second-review queue but does not assign reviewers or perform adjudication. If the sample is smaller than planned, report the gap, not a pass or failure.
6. **Use the disagreements to choose regression work.** Keep every planned row. Report counts for attempted, judged, human-reviewed, both reviewed, unresolved, and high-risk disagreements; label the pilot descriptive. No automatic retries, no automatic release veto, no benchmark or calibration claim from ten cases. Use a sealed holdout before trusting a judge as more than advisory.

## File map and status meanings

| Local file | Required shape |
| --- | --- |
| `plan.json` | `fundlix-eval-advisory-plan@1`; `sourceType`; `judge` with `modelRevision`, `promptSha256`, `rubricSha256`; and `items` with `itemId`, `caseId`, `caseVersion`, `criterionId`, `runId`, `risk` (`standard` or `high`), `answerSha256` (nullable), and `sources` entries `{sourceId, sha256}`. |
| `originals.json` | `fundlix-eval-advisory-originals@1`; same `sourceType`; exactly the planned `items`, with `itemId`, `answer` (exact string or null), and `sources` entries `{sourceId, text}`. The file is private for captured materials. |
| `judgments.json` | `fundlix-eval-advisory-judgments@1`; same `sourceType` and exact file `planSha256`; `items` with `itemId`, `verdict`, `reason`, `evidenceIds`, and nullable `providerRequestId`. Synthetic rows have null request IDs. |
| `reviews.json` | `fundlix-eval-advisory-reviews@1`; same `sourceType` and exact file `planSha256`; `items` with `itemId`, `verdict`, `reason`, `evidenceIds`, and a stable pseudonymous `reviewerId` instead of a provider ID. |

- Verdicts: `supported`, `contradicted`, `unsupported`, `indeterminate`. These describe the frozen criterion; they are not global answer quality scores. Evidence IDs refer only to that row's frozen source snippets.
- An item can be `agree` or `disagree` only when both decisions exist. `awaiting-human`, `human-only`, `not-assessed`, and `no-original` are separate states and never become a scored zero.
- The command writes a **private working report** to stdout with separately retained model and human reasons. It does not copy original answer text or source snippets. Reasons, reviewer IDs, and request IDs remain potentially private; do not publish this report unredacted. Protect the directory before redirecting output to a new file. Publish only explicitly approved aggregates.
- Input digests are consistency checks, not proof of signer, model invocation or reviewer identity. Count provider requests and spend only from separate approved provider/usage evidence. The original case/question ledger and the comparison matrix stay unchanged.

## Direct single-item execution

The development branch adds an explicit direct provider port for the above operator protocol, not a replacement scoring engine. The original command continues to import and reconcile previously saved external judgments and human reviews.

In an owner-controlled private directory (mode 0700 on Unix), retain `plan.json`, `originals.json` and a `rubric.json` of schema `fundlix-eval-live-judge-rubric@1`:

- `revision`: the independently retained criterion revision; changing it creates a new plan.
- `maxOutputTokens`: explicit bounded integer (256–32768) chosen according to the admitted wire profile, not a default model/token price.
- `criteria`: exactly one entry for every existing plan item: `itemId, caseId, caseVersion, criterionId, question, questionSha256, criterion`. Use the exact original question, its UTF-8 digest and the intended semantic criterion text. Do not let the model generate its own rubric.
- Set the plan's `judge.promptSha256` to the fixed instruction hash from `judge prompt`, and `judge.rubricSha256` to the exact rubric file digest. Use a supported explicit `openai/MODEL_REVISION` identity. The result must return the same model. Aliases that return another revision do not qualify.

The source/installed-development commands are listed in [CLI guide](cli.md#optional-semantic-judge-advisory). A preview binds the source/input hashes and exact request bytes; it is not authorization. Only an operator-captured original with an explicitly confirmed preview may run. Synthetic fixtures are preview-only; their tests inject a simulated transport rather than send a genuine request.

For live operation, the trusted same-host module supplied with `--admission-module` exports asynchronous `authorizeJudge(preview, wire)`. It must enforce the actual operator's consent to send these exact originals to the selected provider and reserve this exact single request under the **same ordinary accounting ledger** as other ordinary Eval jobs, using the existing `fundlix-study-slot-budget@1` reservation contract and verified input/output bounds. It must retain unresolved holds across days, reserve release capacity, and persist the reservation before returning. The module is trusted executable operator configuration, not an arbitrary input document or browser-supplied URL. A structurally valid reservation alone does not prove that the shared policy has been enforced. There is no sample allow-all admission or fallback to the release budget. The host remains responsible for the actual ledger and after-call settlement, using the captured verified usage; the existing fixed Study supervisor does not by itself enroll this new ordinary Judge purpose. Do not enable paid execution until actual authorized host enrollment exists.

The provider transport is the existing fixed Responses route (no tools, no stream/background behavior, no redirects, `store:false`, 75-second request deadline). A per-plan/item attempt is consumed before network submission; reopening the same private directory reads existing evidence and never resends an unknown or judged attempt. Private attempt/response/receipt files are newly created, never overwritten. Keep their directory, including stale writer markers after interruption, to preserve the no-replay boundary; do not copy or delete it to retry. A network failure, malformed output, wrong model or fabricated source ID produces no judgment. Missing answers never call the model. Missing usage remains unknown, not zero. Cost is a conservative tariff estimate from verified provider usage, not a billing receipt. An out-of-bound result retains an unresolved reservation. The native HTTP request ID and response ID are distinct; neither is fabricated when absent. The default CLI summary omits the free-text explanation; only the private inspection returns the existing `fundlix-eval-advisory-judgments@1` document. Raw and private receipt bytes must not go to public reports.

The portable deterministic rule scorer and original release eligibility are untouched. A supported semantic judgment cannot excuse a triggered deterministic red line or silently turn its failed score into a pass. The SOFR fixture tests distinguish equivalent wording, wrong value, future information and justified lack of availability using mocked judgments; these are deterministic integration controls, not new real model outcomes or independent calibration.
