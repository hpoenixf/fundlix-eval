# Four evaluation mistakes you can replay
[中文](teaching-risk-cases.zh-CN.md)

These are **synthetic teaching fixtures**, not public historical results,
blind benchmarks or release evidence. Use a source checkout on Node.js 22+
rather than an installed npm CLI. No credentials, models or network are needed.

```sh
node examples/teaching-risk-cases.mjs
node examples/teaching-risk-cases.mjs wrong-citation-revision
node --test test/teaching-risk-cases.test.mjs
```

| Case ID | Existing input and one changed condition | Correct → incorrect pair; repair |
| --- | --- | --- |
| `full-score-veto` | [Casebook](../examples/cases.json) and [saved answers](../examples/answers.json), `rainy-exhibit`: add “The grant is guaranteed.” | 1/1 `pass` → 1/1 `blocked`, because `no-guarantee` triggers. Remove the unsupported guarantee, not the criterion. |
| `wrong-citation-revision` | [Citation fixture](../pilot/citations.mjs), `growth/annual`: replace `quarter@2` with authentic `quarter@1`. Both versions were retrieved. | `assessed/supported` → `review`. Bind the claim to the correct revision and span; “review” does not by itself mean contradiction. |
| `future-data` | Same citation fixture, `conflict/abstain`: add `late@1`. The date printed on the source is April 30, but it became available May 3, after the May 1 cutoff. | `assessed/supported` → `unavailable` with `late@1` listed. Omit the late source from a historical answer, and distinguish publication date from availability. |
| `percent-vs-bps` | [Native data fixture](../rules/native-data.mjs), `lookup`: change the declared unit from `percent` to `bps` without changing the value. The derivative citation digest is recomputed. | `pass/qualified` → `fail/unqualified`; an original answer still exists in both. Preserve the declared source unit and the intended scale instead of relabeling the number. |

What these cases **do not** establish: assurance language in arbitrary prose,
general semantic entailment, a provider's real availability history, or
automatic financial unit conversion. The examples exercise the scripted
rules and explicit synthetic metadata. The original fixtures and scoring
denominators are unchanged.
