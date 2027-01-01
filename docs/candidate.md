# Score one Fundlix candidate, then continue the frozen batch

Install with `npm install @fundlix/eval`. The optional candidate command runs in a separate process. The scoring library remains offline. Only use a reviewed, clean Fundlix checkout with the native release planner and CLI handoff. The example uses the first-parent range from v1.4.2 to b79f836. The proposed version 1.4.3 is a local batch label, with no tag or release implied.

## Freeze without a key

Use Node 24+ with native TypeScript support and Git. From the directory where you installed Eval, once per version on one designated operator machine:

```sh
repo="$HOME/.fundlix-eval/checkouts/b79f836"
mkdir -p -m 700 "$HOME/.fundlix-eval/checkouts"
git clone https://github.com/hpoenixf/fundlix.git "$repo"
git -C "$repo" checkout --detach b79f83621e6dda98efd80ed03fa561c54dc478d8
(cd "$repo" && npm ci --ignore-scripts --no-audit --no-fund)
npx --no-install fundlix-eval candidate freeze "$repo" --example
npx --no-install fundlix-eval candidate status "$repo" --example
```

Fundlix verifies the previous tag, candidate tree, four changed paths and pinned public selector. It prepares three fixed basics, three draws from seven public cases with seed `fundlix-b79f836`, and four new cases about FX gaps, disclosure timing, period matching and comparative revisions. These are text reasoning checks. They do not exercise data connectors. For a new release, copy `node_modules/@fundlix/eval/examples/release` to a separate directory, update request.json and changes.json before dispatch, and pass that directory in place of `--example`. The planner and CLI execute code from the selected Git checkout. Verify the full SHA independently before allowing provider access. Review the generated plan and questions under `~/.fundlix-eval/<version>/`. Keep that directory private, including all originals.

## Authorized dispatch only

Supply ETF_OPENAI_API_KEY through the operator's existing secret manager. Use the same repo and account for all steps. The following two commands authorize transmitting the frozen fictional prompts and spending up to one direct Astra request per case.

```sh
npx --no-install fundlix-eval candidate first "$repo" --example
npx --no-install fundlix-eval candidate all "$repo" --example
```

The first command submits one Run and immediately works it. The 45-second deadline starts at submission. Each completed Run is read back by ID through `run report --eval-batch`. The CLI verifies question identity. Eval compares the emitted and saved reports, checks the original text and hashes, then applies rubric v2 before submitting the next question. A single terminal Chinese full stop on a single line is tolerated. The adapter rechecks the frozen plan, project, tasks, manifest, projected rubric and all question bytes before dispatch and grading. No watcher is required.

`all` only expands beyond the first attempt after one original has a score, including a low score. If the first attempt ended without a score, inspect that Run before choosing `next` to try **one untouched slot**. Never replace the failed slot. A reserved submission without confirmation requires manual inspection. An attempt marker is exclusive and precedes work. On interruption, repeat `first` or `all` for read-only recovery of attempted Runs. An ambiguous dispatch consumes the slot. When running under a supervisor, invoke the installed `node_modules/.bin/fundlix-eval` directly. SIGINT/SIGTERM stops the local native CLI subprocess and prevents further slots from being launched; preserve any reservation or attempt marker. An interrupted attempt is still unknown until read back by its original Run ID. Local cancellation cannot prove that the provider stopped execution or charging. A second freeze for the version is refused. CLI and a host GUI now share the same per-version writer marker; inspect is read-only and may run concurrently. A normal exit or handled interruption releases the marker. After a hard crash, the existing host supervisor must establish that the writer and its descendants have stopped before clearing the empty writer marker; preserve all consumed attempts. Keep one local state directory and a single operator across the release. The historical example allows at most ten attempts. A modern `fundlix-release-preflight-plan@3` uses the frozen plan’s 10, 20 or 30 slots without retries. Neither path can police other machines or independent callers.

## Inspect the same operator run without changing it

```sh
npx --no-install fundlix-eval candidate inspect "$repo" --example
```

This reads the original operator's registered checkout, request and state directory. It does not open a second run, generate evidence files, contact the provider, resume work or create a release. Before freeze, an unfrozen view reports the pinned request digest and version without creating a directory. For a frozen run, the JSON contains the pinned candidate and frozen fingerprint, the same whole-plan counts as status, and one row per original case/run ID. Rows distinguish not-started, unconfirmed submission, ambiguous send, confirmed send awaiting readback, readback marker without a verifiable scored answer, unverified capture and verified score. An uncertain send remains uncertain; never redispatch it because the page was refreshed. Do not publish the operator's Run IDs or this snapshot in a public demo.

An authorized server GUI can call the same `inspectRun` projection with an enrolled local directory and a server-pinned request/candidate. **Never accept a path from the browser.** This is an operator-side read adapter, not a new run ledger. The repository's [private operator workbench](https://github.com/hpoenixf/fundlix-eval/tree/main/workbench/operator) mounts under an existing authorization and budget supervisor; it does not expose live commands to an anonymous page.

## Optional local release check

```sh
npx --no-install fundlix-eval candidate status "$repo" --example
npx --no-install fundlix-eval candidate status "$repo" --example --gate
```

Both are provider-free. Counts use all frozen planned rows (including slots without a capture). Sent requires confirmed completed work or a verified original. Unknown sends are excluded from that numerator. In modern progress and status output, `unscored` is the number of planned slots without a pass, fail, or blocked verdict. A fresh 20-question batch starts with 20 unscored; an ordinary failure or rule veto is scored, not missing. Missing or invalid reports cannot pass. Default status exits 0 for a valid incomplete batch. The legacy example’s optional local gate remains 10/10 on all three counts. For a modern `fundlix-release-preflight-request@3`, use the reviewed host planner and its frozen plan: the count (10, 20 or 30), `minPassRateBps` (9,000–10,000) and `minQualified` are read from that plan, not from a second local configuration. The modern local check requires every slot sent and retrieved, no blocked or unscored cases, and at least the frozen qualifying count. For example, 18 ordinary passes and two ordinary failures qualify under a 20-case 90% plan; missing capture or a blocked verdict does not. The local check exits 1 on a shortfall and 2 for setup or binding errors. No GitHub protection, release workflow, private Eval, usage lookup or Judge is involved. Local hashes detect drift and do not independently attest execution.

From the Eval source checkout, run `node --test test/candidate.test.mjs` and `npm test` without credentials.

### Explicit original Q&A read (private)

`fundlix-eval candidate evidence CHECKOUT PLAN_DIR CASE_ID` reads exactly one verified original frozen question and answer. It uses the same stored Run, hash-bound adapter and score reconciliation as `inspect`; no run child is launched, no files are written, no missing/unknown capture is replayed. Output is sensitive original text, not the default summary, and must stay in an authorized private session. Do not publish the JSON or store it in public artifacts/logs. The default `inspect` remains hashes only.


## Retire the checkout, keep the original private archive

A historical archive is **not** live candidate eligibility. Before removing the
checkout, independently record the original candidate commit, SHA-256 of the
exact registered `request.json` bytes and the frozen-input SHA-256 from that
run's verified inspection. Keep those three values outside the archive under
the existing operator's authorization. Do not declare trust by copying values
from an unverified `freeze.json` after moving the archive.

Copy the existing private version directory and original `request.json` to an
explicit local location, keeping the bytes and directory layout unchanged. The
version directory contains `freeze.json`, `plan.json`, `project/project.json`,
`batch/manifest.json`, `batch/tasks.json`, `batch/release-casebook.json`, the
original question files and any original attempt, submission, sent, readback,
report, capture and score files. Preserve missing attempts and reports as
missing. No other Agent source or checkout is required. Use a canonical local
path and ordinary files; the historical reader checks bounded inputs and
rejects moved/symlinked required files, wrong registered digests and invalid
material.

```sh
fundlix-eval candidate archive-inspect "$archive" "$request_file" \
  "$registered_commit" "$registered_request_sha256" "$registered_frozen_sha256"
```

This uses the same original read projection and scoring reconciliation as
`candidate inspect`, including the same Run IDs, counts, threshold and frozen
SHA-256. No Git, Agent CLI, HOME search, writer, model request, replay, generated
score sidecar or `--gate` is used. Missing or changed original evidence is not a
pass; an UNKNOWN remains unresolved. Exit 0 means the view was read, **not**
that a batch qualified or a release passed. Setup/binding errors exit 2 without
printing an answer. These local hashes bind the registered frozen inputs and
reconcile recorded evidence; they do not independently attest mutable output
markers, execution, cost or publication eligibility. The existing signed
receipt and live dispatch flows are unchanged.

Only for an explicitly authorized private original-text read:

```sh
fundlix-eval candidate archive-evidence "$archive" "$request_file" \
  "$registered_commit" "$registered_request_sha256" "$registered_frozen_sha256" "$case_id"
```

It returns only the same verified one-case original projection as `candidate
evidence`. Default `archive-inspect` contains hashes and status, not question
or answer text. Never send originals to public logs or share a path from an
untrusted client. Both operations are intended for a retained, stable archive,
not a concurrently edited copy or a new release authority.
