# Reading a native report

For the same case ID, read `records[].state` in `provenance.json` to see
what evidence the adapter found. Read `answers[].status` in `answers.json`
to see how Eval handles the case. Several states share one status.

| Input | Provenance state | Eval status |
| --- | --- | --- |
| Manifest entry with `"report": null` | `no-report` | `pending` |
| Active or unknown run | `unresolved` | `pending` |
| Saved cancelled run | `cancelled` | `failed` |
| Saved failed run | `failed` | `failed` |
| Verified original text from a completed run | `verified-original-text` | `completed` |

An `UNKNOWN` segment in the report code takes precedence over the run
status. The adapter leaves that case unresolved and pending.

A null report leaves the case pending. A confirmed cancellation ends the run, so
Eval records a failure even if the report retains text. Neither case is
completed or blocked. Both lack an answer to grade. A score of zero would
mean a grader assessed an answer and awarded no points.

The adapter records `usage` as `unknown`. Neither a missing report nor a
cancellation tells you whether anyone paid for the run.

Run `node --test test/contrib-native-state-glossary.test.mjs` to check the
missing and cancelled examples offline.
