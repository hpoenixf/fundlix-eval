# Historical regression: an unchanged NAV answer rejected for its final full stop

[Eval issue #1](https://github.com/hpoenixf/fundlix-eval/issues/1) records five otherwise-matching answers rejected by the strict v1 rubric. [PR #48](https://github.com/hpoenixf/fundlix-eval/pull/48) changed the default for **new** batches to v2. The old strict rubric was working as specified; the defect here is the false rejection in the default new-batch workflow, not corruption of a capture or of a numeric value.

| Replay of the `corrected-source` case | Before, v1 default | After, v2 default |
| --- | --- | --- |
| Correct NAV (1.18 yuan), one final `。` | fail | pass |
| Correct NAV, no final punctuation | pass | pass |
| Wrong NAV (1.19 yuan), one final `。` | fail | fail |

The two historical versions use byte-identical prompts and synthetic report inputs for each pair, and the same expected financial answer. The matching rule changes intentionally: v2 allows one literal fullwidth stop at the end of a one-line reply. The script runs the actual historical `prepare`, `seal`, and scoring commands, not an emulation or an edited verdict. Its stdout shows the measured verdict, rubric version, and matching input digests. No model runs and no historical score or publication is changed. This is a retrospective guard written after the fix; the historical version does **not** claim that this guard found the defect. The controls are not a general numeric, source, or citation validator.

## Reproduce from an empty directory

Use Git and Node.js 22 or newer. Clone a branch containing this example with full history, then run from that checkout:

```sh
mkdir -p ./replay-work
git worktree add --detach ./replay-work/before 5d5c7f2f83ba06f8aa537e71c360c398e110284a
git worktree add --detach ./replay-work/after 8af5f76fcdb2b9887cc21d6a92d7eef27543be5c
node examples/regressions/terminal-period.mjs \
  ./replay-work/before ./replay-work/after ./replay-work
```

The replay itself runs offline without dependencies. For missing objects, fetch full history from the official repository before rerunning. For a dirty or mismatched worktree, create fresh detached worktrees. A nonzero CLI status, changed input digest, or mismatched verdict fails the replay; build and environment errors are not reported as detections.
