# Fundlix Eval

[简体中文](README.zh-CN.md) · [CLI guide](docs/cli.md) · [Contribute](CONTRIBUTING.md) · [Roadmap](https://github.com/hpoenixf/fundlix-eval/issues/14)

**Fundlix Eval helps you answer a practical question: when a financial research agent gives a plausible answer, can you check what it got right, what it missed, and which evidence it used?** Today it scores saved [Fundlix](https://github.com/hpoenixf/fundlix) CLI reports or plain answers with explicit rules. The next layer adds a real model judge and human review over those same originals.

## Install from npm

Requires Node.js 22 or later. Run the fictional examples offline, then score your own saved answers. Use a fresh output directory for each run.

```sh
npm install @fundlix/eval
npx fundlix-eval demo
npx fundlix-eval batch demo demo-cli-batch
npx fundlix-eval --help
```

Run `npx fundlix-eval pilot demo` to compare two synthetic candidates on 30 finance tasks offline. Both score 23/30 on different tasks. [Inspect the pilot](pilot/README.md).

```js
import { readFileSync } from 'node:fs';
import { evaluate, toMarkdown } from '@fundlix/eval';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
console.log(toMarkdown(evaluate(read('cases.json'), read('answers.json'))));
```

## Try it in 60 seconds

From this checkout, with Node.js 22 or newer. Nothing to install:

```sh
npm run demo:fundlix
```

The included report is fictional. This excerpt comes from running the command:

```text
Cases: 1 · Pass: 1 · Fail: 0 · Blocked: 0 · Unscored: 0
Execution: **completed** · Verdict: **pass** · Points: 1/1 · Threshold: 1
Source: Synthetic CLI report fixture. No model was called. Usage: unknown.
```

Try `npm run demo:batch` for the ten-case synthetic flow, or `npm test` for the repository's tests. To score reports from real runs, use the [native report guide](docs/cli.md#score-a-fundlix-cli-report).

## How a real evaluation works

| Step | Available today / planned |
| --- | --- |
| **1. Run the real agent.** Freeze cases and rubrics; save the original answer and its Run ID. | Fundlix runs separately. Eval can already ingest saved CLI reports and check their binding to the submission manifest. |
| **2. Check rules and ask a model judge.** Use deterministic checks for exact contracts and a separate judge for evidence and meaning. | Exact-rule scoring is available today. Importing verdicts from a real model judge is part of [the calibration work](https://github.com/hpoenixf/fundlix-eval/issues/11); this repo does not yet run an online judge. |
| **3. Have a human decide.** Review the same answer and evidence independently; keep both judgments and their reasons when they differ. | [Planned](https://github.com/hpoenixf/fundlix-eval/issues/11). Review high-risk cases and disagreements explicitly. A model judgment is not a release decision. |
| **4. Turn failures into regression cases.** Review what changed, then rescore the same evidence or compare a new candidate on the same frozen set. | Frozen selection, pairing, and separate regrades already work. The [public benchmark](https://github.com/hpoenixf/fundlix-eval/issues/4) and [real architecture comparison](https://github.com/hpoenixf/fundlix-eval/issues/5) are tracked separately. The demo scores are not benchmark results. |

**Evidence that stays intact:** bind the original question and rubric before execution. Missing, pending and failed attempts stay in the denominator and unscored points remain `null`, not zero. Do not retry low scores, overwrite old snapshots, or mix synthetic and real data. A rule veto is independent of points. Hashes show consistency, not paid usage or provider authenticity; use the verdict in `result.json`, not the process exit code.

## Docs & contribution

- [CLI guide](docs/cli.md): prepare, score and pair batches; run a versioned regrade without submitting again.
- [Contribution guide](CONTRIBUTING.md): claim a task with `/claim`, wait for confirmation, then submit a PR with local test evidence. AI assistance is welcome.
- [Starter board](https://github.com/hpoenixf/fundlix-eval/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22): 30 contribution slots (9 easy/docs, 12 intermediate, 9 feature tasks). These tasks are separate from the planned 30 evaluation cases in [#4](https://github.com/hpoenixf/fundlix-eval/issues/4).

## FAQ

**Does the demo call a model or need a key?** No. Real agent and judge runs use their authorized execution routes; the evidence tools here work on saved artifacts.

**What does the demo prove?** It shows that the grader can read the fixture and apply the pinned rubric. It says nothing about a model's research accuracy or suitability for investment decisions.

**Can I share a report?** Share synthetic fixtures or approved, redacted aggregates. Keep original captures, credentials and private data out of GitHub.

[MIT License](LICENSE)

### Optional live candidate check

[Freeze a Fundlix candidate and score each same-Run answer](docs/candidate.md) with the installed CLI (Node 24+ for Fundlix). Run `npx fundlix-eval candidate status "$repo" --example` for an existing example batch. Only `first`, `next` and `all` can send prompts to the configured provider. The local release check is opt-in.
