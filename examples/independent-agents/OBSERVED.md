# Observed maintainer replay

Linux x64, Node 24.24.0, Python 3.12.16, Eval 0.5.0 installed from npm. One frozen fictional prompt, SHA-256 `0fbafc599b2e07d6c6828778f31c27d49380382902d1ee278cc73e7b253035ca`. All requests below went to the local synthetic model endpoint. No live model calls, and the CLI terminal output was not retained here.

| CLI | Synthetic transport case | Native exit | Local POSTs | Process time (single sample) | Eval verdict |
| --- | --- | --- | --- | --- | --- |
| OpenCode 1.19.6 | Correct NAV | 0 | 2 | 3471 ms | pass (1/1) |
| OpenCode 1.19.6 | Wrong NAV | 0 | 2 | 2886 ms | fail (0/1) |
| Aider 0.86.0 | Correct NAV | 0 | 1 | 3059 ms | pass (1/1) |
| Aider 0.86.0 | Wrong NAV | 0 | 1 | 2958 ms | fail (0/1) |

Equal transport answers produced equal SHA-256 digests across native clients. Eval catches the wrong number that a successful process exit cannot distinguish. OpenCode needed a short machine-event extractor; Aider needed a narrowly scoped terminal-output matcher plus an isolated metadata cache to avoid a startup lookup. The original published OpenCode study used different software; the registry did not supply its archived version, so this transport check pins its actual installed registry version instead.

These times include process startup, not installation or provider latency: do not generalize from them. Installation wall time is not comparable across machines or warmed caches. This is a maintainer-run example, not independent external replay or genuine-model validation of the Aider lane.
