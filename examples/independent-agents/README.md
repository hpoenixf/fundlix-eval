# Connect two independent CLI agents to Eval

This is a transport exercise, not a comparison of model quality. Run a real OpenCode process and either Aider or Pi, installed separately from their upstream releases. A disposable localhost service deliberately sends a correct and an incorrect answer through them. An installed copy of `@fundlix/eval@0.7.5` scores the answer **captured from each program**, not a string substituted by the scorer. Both native processes can exit zero even when Eval correctly rejects the wrong NAV.

- [OpenCode](https://github.com/anomalyco/opencode/releases/tag/v1.19.6) 1.19.6 (MIT), published as `opencode-ai`. The adapter extracts the assistant text event and checks the stop event from machine-readable output.
- [Aider](https://github.com/Aider-AI/aider/releases/tag/v0.86.0) 0.86.0 (Apache-2.0), published as `aider-chat`. The adapter captures the unique complete answer line in plain, noninteractive ask output. This deliberately narrow parser is specific to the fixture, not a general Aider transcript parser.

## From an empty workspace

Copy this directory from the Eval checkout. Use Linux x86-64, Node 24 and Python 3.12. The Aider route also needs uv; the Pi route only needs the npm registry. The preparation step downloads pinned public software; the exercise sends no live model calls and uses no business credentials. Use a disposable network environment that allows loopback but blocks public egress for the replay phase. The script also supplies a fresh home, a loopback-only provider config, disabled update/analytics flags and an unreachable external proxy. Proxy variables are a backstop, not an OS egress guarantee.

```sh
npm ci --ignore-scripts --no-audit --no-fund
mkdir -p .replay-work/opencode
npm install --prefix .replay-work/opencode --ignore-scripts --no-audit --no-fund --save-exact opencode-ai@1.19.6
uv venv .replay-work/aider --python 3.12
uv pip install --python .replay-work/aider/bin/python --index-url https://pypi.org/simple aider-chat==0.86.0
python3 replay.py \
  --opencode .replay-work/opencode/node_modules/opencode-linux-x64/bin/opencode \
  --aider .replay-work/aider/bin/aider --work-dir .replay-work
```

### npm-only alternative to installing Aider

Start in this example directory on Linux x86-64 with glibc, Node 24, Python 3 and a CPU supported by OpenCode's standard Linux binary. No global CLI or `uv` is needed:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm install --prefix .replay-work/npm-pair --ignore-scripts --no-audit --no-fund --save-exact opencode-linux-x64@1.19.6 @earendil-works/pi-coding-agent@1.11.0
npm run --silent replay:pi -- --preflight
npm run --silent replay:pi
```

The first two commands install public releases; the other two use the local fixture. Stop if preflight does not say `ready: true`. The Linux binary is the same one declared by `opencode-ai@1.19.6`, without installing an unused second binary for older CPUs. The final command emits four JSON result rows on stdout. You can still pass explicit client paths to `replay.py` for Aider, a baseline OpenCode binary, or a custom installation. [What changed in the readback?](OBSERVED.md#opencode-and-pi-with-published-eval-075)

You can also append `--preflight` to the Aider command. It runs only the clients' version commands and loads the pinned installed Eval scorer. The JSON names the failing component without starting the fixture or reading secrets. An unpinned prerelease is not accepted as the pinned client.

Each scored row includes `scorerVersion` from the installed Eval package in the process that produced the verdict. Unscored rows keep `scorerVersion: null`: a package pin or a successful preflight is not a score. The output shows the native exit, loopback POST count, elapsed process time, an answer digest and the Eval verdict, but not the full native transcript. Different time or incidental CLI setup is not a quality or latency comparison. If a distro requires the baseline OpenCode binary, point the script at the corresponding pinned binary. If PyPI reports no wheel for `pyperclip==1.9.0`, install from the pinned source distribution in the isolated dependency-preparation step; do not skip dependency validation. On a version or output-contract error, check the installed versions and rerun in a clean workspace. The CLI writes one JSON receipt in plan order even when the replay is incomplete. A failed row has a fixed `failureCode`; unobserved counts and unscored points are `null`, not zero. Native stdout, stderr and exception text are not copied. The process still exits nonzero for any failed row or verdict mismatch, while preserving completed rows. The expected `fail` verdict for a negative control is not a replay failure.

See the [observed maintainer replays](OBSERVED.md) for exact combinations that ran. An untested combination never inherits a prior pass. The historical [OpenCode agent comparison](../../pilot/results/AGENTS-COMPARISON.md) is a separate corpus with a different OpenCode version. Do not pool historical model answers with these transport fixtures. This replay does not imply independent maintainer adoption, a paid-provider run or a new historical benchmark.

## A quick check before installing either CLI

From the root of the Eval checkout on Linux or macOS, with Node.js 22+, Python 3 and loopback available:

```sh
node --test test/independent-agents-replay.test.mjs
```

No install step or model key is needed. Expect **six passing tests and zero skips**: four-row receipt, capture failure and timeout, missing second CLI, successful and failed preflight, and Pi terminal-event/tool checks. This check uses stand-in processes and the scorer from the checkout. To test the actual upstream binaries with the published scorer, use [the pinned installation and replay](#from-an-empty-workspace) instead.

## Record what you reproduced

Keep the checkout commit, OS and tool versions, which of the two paths you ran, and whether dependency caches were warm. For the native replay, note setup time separately from replay time and keep its four result rows, including failed or unscored rows. Record the first failed step if setup stops early. Only share a sanitized summary if you choose: omit raw transcripts, credentials and private paths. A rerun in another clean workspace by the same maintainer is still a maintainer rerun, not an independent reader report or an upstream endorsement.
