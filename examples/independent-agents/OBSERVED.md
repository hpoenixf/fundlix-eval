# Observed maintainer replays

## OpenCode and Pi with published Eval 0.6.1

On 2026-12-22, the maintainer used a new Linux x64 checkout (baseline `d88a4f4`), Node 24.24.0, and Python 3.12.16. The official public npm registry supplied `opencode-ai@1.19.6` (MIT), `@earendil-works/pi-coding-agent@1.11.0` (MIT), and `@fundlix/eval@0.6.1` (MIT). The package lock pins the scoring artifact's registry integrity. Preflight confirmed all three exact versions in 2.45 s without a model fixture or credential.

| Native CLI | Authored transport case | Native exit | Local fixture POSTs | Process time | Installed Eval verdict |
| --- | --- | --- | --- | --- | --- |
| OpenCode 1.19.6 | Correct NAV | 0 | 2 | 6539 ms | pass (1/1) |
| OpenCode 1.19.6 | Incorrect NAV | 0 | 2 | 6819 ms | fail (0/1) |
| Pi 1.11.0 | Correct NAV | 0 | 1 | 1631 ms | pass (1/1) |
| Pi 1.11.0 | Incorrect NAV | 0 | 1 | 702 ms | fail (0/1) |

The frozen fictional prompt digest is `0fbafc599b2e07d6c6828778f31c27d49380382902d1ee278cc73e7b253035ca`. The same positive bytes arrived via both clients (`a5fc6be7d2c117f82f295871063f09b228849ca542738a3b7d53ded765abd11d`), and so did the same negative bytes (`72c6c728226d67b304542691064865b996fa711cfc26507c8493636718ce522c`). The installed scorer handled those captured bytes, not the fixture's input object. OpenCode's adapter checks a text event and a stop event. Pi's adapter checks the final local assistant message, rejects tool events, and does not treat partial deltas as answers.

Package setup wall times for this one environment were 19.82 s for Eval, 50.40 s for OpenCode and 66.04 s for Pi. The complete replay took 20.17 s, including setup and subprocess overhead; it ran alongside offline validation. These are setup observations, not comparative latency claims. Aider's public Python index timed out in this environment, so it was not scored in this replay. Its earlier result below still applies only to the pinned earlier configuration. The direct Pi release download also timed out; the same pinned upstream version was obtained from npm.

The replay used isolated homes, no business credentials, and a fixed loopback-only model endpoint. A kernel-level network namespace could not be configured in this environment, so these records do **not** establish OS-level egress isolation. This is real installed CLI execution with synthetic replies, not a paid-model run, independent reproduction, provider latency benchmark or evidence of upstream adoption.

## Earlier OpenCode and Aider with published Eval 0.5.0

Linux x64, Node 24.24.0, Python 3.12.16, Eval 0.5.0 installed from npm. One frozen fictional prompt, SHA-256 `0fbafc599b2e07d6c6828778f31c27d49380382902d1ee278cc73e7b253035ca`. All requests below went to the local synthetic model endpoint. No live model calls, and the CLI terminal output was not retained here.

| CLI | Synthetic transport case | Native exit | Local POSTs | Process time (single sample) | Eval verdict |
| --- | --- | --- | --- | --- | --- |
| OpenCode 1.19.6 | Correct NAV | 0 | 2 | 3471 ms | pass (1/1) |
| OpenCode 1.19.6 | Wrong NAV | 0 | 2 | 2886 ms | fail (0/1) |
| Aider 0.86.0 | Correct NAV | 0 | 1 | 3059 ms | pass (1/1) |
| Aider 0.86.0 | Wrong NAV | 0 | 1 | 2958 ms | fail (0/1) |

Equal transport answers produced equal SHA-256 digests across native clients. Eval catches the wrong number that a successful process exit cannot distinguish. OpenCode needed a short machine-event extractor; Aider needed a narrowly scoped terminal-output matcher plus an isolated metadata cache to avoid a startup lookup. The original published OpenCode study used different software; the registry did not supply its archived version, so this transport check pins its actual installed registry version instead.

These times include process startup, not installation or provider latency: do not generalize from them. Installation wall time is not comparable across machines or warmed caches. This is a maintainer-run example, not independent external replay or genuine-model validation of the Aider lane.
