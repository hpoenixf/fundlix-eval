# Use saved answers as a PR check

Copy this directory to your repository, keep the lockfile, and put `workflow.yml` in `.github/workflows/`. The example uses the published `@fundlix/eval@0.5.0` package; it does not need Fundlix Agent, an API key, or an online model. Only npm installation needs network access. Keep the GitHub job read-only, use the `pull_request` event, and do not add secrets or write permissions for forks.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node gate.mjs fixtures/cases.json fixtures/baseline.json fixtures/baseline.json fixtures/policy.json
node gate.mjs fixtures/cases.json fixtures/baseline.json fixtures/veto.json fixtures/policy.json
node gate.mjs fixtures/cases.json fixtures/baseline.json fixtures/incomplete.json fixtures/policy.json
npm test
```

| Candidate | Expected exit | Explanation |
| --- | --- | --- |
| `baseline.json` | 0 | All four frozen cases pass. |
| `veto.json` | 1 | The first case earns 2 points instead of 1 but triggers `guarantee`; a better score cannot offset a veto. |
| `incomplete.json` | 1 | Three unscored cases remain in the denominator: pending, failed and missing; their points are `null`. |
| Different frozen book, answer versions, invalid data or invalid baseline | 2 | Not comparable or not safe to evaluate; do not silently pass the check. |

The sample workflow compares the baseline to itself so the first copy succeeds. Replace the **third** file argument with your candidate saved answers. Run the same comparison locally before requiring the check. Both answer packets must record the SHA-256 of the same frozen casebook bytes and specify matching case and rubric versions. A changed question or rubric needs a new baseline and a deliberate new comparison. Do not self-certify an untrusted capture by rewriting its hash; this example assumes both saved answer packets came from your authorized capture path. Keep the baseline, casebook, workflow and policy under review. A contributor who can change both candidate and policy is outside this example's trust model.

The report carries case IDs, rule IDs, verdicts, reasons and scores, not original replies, matched text, failure text or credentials. If retaining results, save the sanitized JSON to your normal private CI artifacts. Scope data access to parties authorized to see your case IDs and scores; use only authored synthetic fixtures in public examples.

After proving one pass and one expected failure in the target repository, add the `Offline Eval gate` status check to the target branch’s ruleset or branch protection only if you want it to block merging. To withdraw it, remove the required check from the rule before disabling or removing the copied workflow. This example does not change repository settings.
