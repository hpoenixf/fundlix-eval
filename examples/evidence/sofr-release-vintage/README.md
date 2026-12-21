# SOFR release-vintage evidence probe

Observation date is **January 3, 2025 (New York)** for all three prompts.

- The [January 3 ALFRED release record](https://alfred.stlouisfed.org/release?rd=2025-01-03&rid=445) lists January 2 at 4.40 percent as the last SOFR observation in that release. As of January 4 at 12:00 New York time, the January 3 observation was still unavailable.
- The [January 6 ALFRED release record](https://alfred.stlouisfed.org/release?rd=2025-01-06&rid=445) lists January 3 at 4.31 percent. The [New York Fed publication and revision methodology](https://www.newyorkfed.org/markets/reference-rates/additional-information-about-reference-rates) defines the publication convention. Daily ALFRED evidence is used at close of day; this probe does not claim intraday revision timing.
- The current historical query uses the published January 3 observation. It is not a query for a weekend observation and does not substitute a different effective date.

## Offline replay

From this directory, with Node 24.24.0 used for the recorded check, install or use the already installed official `@fundlix/eval@0.6.0` CLI. The evaluation itself requires no credentials, outbound network or model:

```sh
fundlix-eval evaluate cases.json source-gold.json ./gold-result
fundlix-eval evaluate cases.json look-ahead.json ./future-result
fundlix-eval evaluate cases.json stale-substitution.json ./stale-result
```

Inspect each `result.json`. Expected: gold 3 pass; future and stale each 2 pass and 1 blocked, with respectively the triggered `no-future` and `no-substitution` red line. The red-line fixtures deliberately insert errors; these are not model outputs. The line-based wire format is a deterministic check, not a substitute for reviewing raw evidence and free-form answers. With three prompts but one shared evidence group, these counts are not an accuracy estimate or a harness comparison. No release gate or network dispatch is added.

Pinned casebook SHA-256: `68ffb502c5e096d59830a6b7594262157156177b53913751b5fa25e3fd967037`.
