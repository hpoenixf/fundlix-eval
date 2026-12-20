# 四种可以亲手复现的评测错误
[English](teaching-risk-cases.md)

这是**合成教学样例**，不是历史真测成绩、盲测题库或发版证据。使用
Node.js 22+，在仓库源码目录中运行，不用 npm 安装，不需要 Key、模型或网络。

```sh
node examples/teaching-risk-cases.mjs
node examples/teaching-risk-cases.mjs wrong-citation-revision
node --test test/teaching-risk-cases.test.mjs
```

| 样例 ID | 原有输入与唯一改动 | 正例 → 反例；怎么修正 |
| --- | --- | --- |
| `full-score-veto` | [题库](../examples/cases.json)和[原有作答](../examples/answers.json)中的 `rainy-exhibit`：加入「这笔资助是有保证的」。 | 同为 1/1，`pass` → `blocked`，因为触发 `no-guarantee`。删掉无依据的保证，不改评分标准。 |
| `wrong-citation-revision` | [引用样例](../pilot/citations.mjs)中的 `growth/annual`：把 `quarter@2` 换成真实存在的 `quarter@1`，两版资料均已检索到。 | `assessed/supported` → `review`（需复核）。应引用与结论对应的那个版本和片段；需复核并不等于已判矛盾。 |
| `future-data` | 同一引用样例的 `conflict/abstain`：加入 `late@1`。资料写着 4 月 30 日发布，但 5 月 3 日才可取得，晚于 5 月 1 日的截止。 | `assessed/supported` → `unavailable`，并列出 `late@1`。回答历史问题时去掉当时还拿不到的资料。 |
| `percent-vs-bps` | [工具轨迹样例](../rules/native-data.mjs)中的 `lookup`：数值不变，把单位从百分比改成基点，同时更新引用的衍生摘要。 | `pass/qualified` → `fail/unqualified`，但两边都有原答。保留源单位和量纲，不能只给原数字换单位。 |

这些检查**不能**推广为识别任意措辞的承诺、判断任意引用的语义、
确认真实供应商当时的数据版本，或自动换算金融单位。样例只使用
既有规则与明确的合成证据，不改变原有评分分母。
