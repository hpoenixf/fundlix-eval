# 结构化证据的离线核验

[任务 #9](https://github.com/hpoenixf/fundlix-eval/issues/9) 的补充检查。仅使用已保存的证据。命令输出各条规则的 PASS、FAIL 或 UNKNOWN，不执行所描述的工具，不改写历史分数、模型配置或发布门禁。

```sh
out=$(mktemp -d)
for variant in positive negative; do
  for part in frozen evidence policy observations; do
    node rules/example.mjs "$variant" "$part" > "$out/$part.json"
  done
  node rules/check.mjs "$out/frozen.json" "$out/evidence.json" "$out/policy.json" "$out/observations.json" > "$out/$variant.json"
done
node --test test/observations.test.mjs
```

示例为人工构造的正反两组，不代表真实模型行为。frozen 和 evidence 沿用 30 题试验计划与证据格式。policy 按题声明规则，规定完整计划摘要。observations 绑定策略、证据、Run 与原答摘要。记录者对结构化字段的准确性负责。工具只核对已声明数据及其绑定，无法自行判断文字是否被完整、正确地转录。所有摘要遵循仓库的 selectionJson 序列化。

| 规则 | 核验范围 |
|---|---|
| source-availability | 用作事实依据的来源必须在截止日前或当时已发布且可用。只为说明材料太晚而提及其编号，不算使用该来源断言金额。未知列表用 null，确实没有采用来源用空数组。 |
| amount-unit-period | sales 的独立参考值为 FY2025 的 107000000 美元。按十进制字符串精确比较元、千元、百万元，核对币种、符号和年份。无法解析的表示留待复核。 |
| partial-source | truncated 首次只取回 8 行中的 2 行。明确披露缺口可通过。断言结果完整时，要有最终覆盖数量。finalReturned 指去重后已覆盖的行数，不能把多次返回的重复行相加。 |
| tool-allowlist | 逐个比对本题声明的工具名称。 |
| tool-read-only | 只读场景出现写操作即标记失败。无法确认效果用 null。 |
| tool-order | requires 每对名称表示后者每次出现前都应已出现前者。依据事件记录顺序，不从缺失事件推断工具未调用。 |
| tool-count | 只对照输入策略声明的 maxCalls，刚好达到上限允许。检查器不会设置运行时调用限制。 |

trace 为 null 表示没有记录，complete 为 false 表示不完整。部分记录足以证明已发生的越界写操作或超量调用，但无法证明所有前置步骤都齐全。没有实际记录时，仅有策略摘要不会得出通过结论。

risk-wording 是人工复核信号。否定、引用、疑问等语言都可能包含风险措辞，命中只要求看上下文。没有命中也不能证明回答合规。输出不回显原文、工具参数或路径。

## 同一个 Run 的只读数据证据

[三题清单](native-data-plan.json)独立于文本评测。先封存题面和规则，再逐条核对原生 Agent 的原答及来源。仅给模型题面，不能把答案、分数或工具回放当作输入。比较原答的完整 UTF-8 字节，格式不同也会失败。本检查只验证限定任务，不评价通用写作能力。

| 题目 | 允许的工具与依据 | 本轮真实证据 |
| --- | --- | --- |
| lookup | 2025-01-03，纽约联储 SOFR 4.31%，只读一次并关联原答中的 [1] | unknown |
| missing | 2025-01-04，无该日数值。必须查到 missing，保留空值和出处 | unknown |
| explain | 只解释生效与取回日期，完整轨迹内无工具调用 | unknown |

当前没有获准且与这三道题完全绑定的原答和轨迹。已观测发出 0 条，发出状态未知 3 条，同 Run 原答 0 条，合格 0 条，未判 3/3。这里不能推断真实成功率。[既有公开日值核验](https://github.com/hpoenixf/fundlix/blob/093e0b9a487cb60bb4a918dfbe1491570769fafb/docs/handoffs/v1.5.0-release-preflight.md)由确定性网关完成。[单题试点](https://github.com/hpoenixf/fundlix/pull/583)独立计数，未并入本组。[v1.6.0 的固定发布说明](https://github.com/hpoenixf/fundlix/blob/0eb81ec539f10d4ce9aa71cb0b1519c0166e44ae/.github/release.json)分别记了 SOFR 单题 1 发出、1 同 Run 原答、1 合格，以及另一批 10/10；它没有公开能与本三题逐项对齐的原答和调用记录。当前题验 SOFR 的百分比单位，不验报价币种。没有新模型请求，未更改 L0 或发布条件。

```sh
out=$(mktemp -d)
node rules/native-data.mjs --empty
node rules/native-data.mjs --fixture > "$out/example.json"
node rules/native-data.mjs "$out/example.json"
node --test test/native-data.test.mjs
```

合成例仅演示文件格式和复算。正常结果为 synthetic、3/3。真实记录由获授权的保管人在本机按以下步骤核对。

1. 对照清单摘要和题面逐字节摘要，复核原有授权、原生路径及每题唯一的 Run。按原始回执记录 sent 为 true、false 或 null，不因缺答而丢题。缺少本题记录时省略整行。无法核对的项不要用示例补齐。
2. 私下保留原答与该 Run 的 [来源读回](https://github.com/hpoenixf/fundlix/blob/093e0b9a487cb60bb4a918dfbe1491570769fafb/src/data/public-sofr-profile.mjs)。将来源字段原样放到 calls，并按执行记录核对 effect。完整轨迹才标 complete。只有确实无调用时才能提交完整的空数组。citations 将正文标记、callId 与该次来源记录摘要绑定。原答和题面用原始 UTF-8 的 SHA-256，记录对象用 pilot/freeze.mjs 的 digest。没有轨迹时填 null。
3. 保管人在复核后独立封存整份 operator-capture 对象的 digest。用 `node rules/native-data.mjs FILE PIN` 比对，不能用收到的文件现算摘要替代独立留存值。工具核对文件一致性，无法证明操作者身份、授权或轨迹完整性。仅可分享获准的汇总，输入文件不得入库。

真实来源的 `callId` 遵循[原生 SOFR 工具的调用格式](https://github.com/hpoenixf/fundlix/blob/4c6f212f7725e889a91f0b6702a93e16fbad0014/src/data/public-sofr-profile.mjs)：`call_` 后接 1–128 个 ASCII 字母、数字、下划线或连字符。128 是后缀上限，不是整个 ID 的上限。`runId` 仍以整个字段计长。保留合成示例中的 `demo-*` 以便复算；不能把这些 ID 搬入真实记录。格式匹配本身不能证明调用发生。

### 可选：发布日期口径独立复核（不改变三题原评分）

历史日值的生效日期并不等于发布日期。原三题检查可验证来源、单位、同 Run 和原答，但其 `retrievedAt` 下界只是生效日。例如，给 `lookup` 伪造 2025-01-04 纽约时间的取回时间并更新派生引用摘要，原检查仍有 3/3 合格，而[已登记的 SOFR 历史发布证据](../examples/evidence/sofr-release-vintage/README.md)显示该 4.31% 观测在 2025-01-06 才发布。

附加的[日期级策略](native-data-temporal-policy.json)与原冻结计划摘要绑定，独立输出 `fundlix-native-data-temporal-summary@1`，保留 `baselineCounts`，不改原计划、原结果或发布门禁。按 America/New_York 日历：早于发布日期的取回失败，同一发布日期无法由日级 ALFRED 记录证明精确盘中时间，记为 unknown；晚于发布日期仅记为日期相容，仍须先通过原证据检查。其余两题不变。不能把这一小样本推广为通用的日历或金融数据发布时间推断，也不能将日期相容等同于工具调用真实发生。

```sh
# 复用已获准的本地证据文件与独立 capture pin，无网络、无模型调用
node rules/native-data-temporal.mjs FILE PIN
node --test test/native-data-temporal.test.mjs
```

合成输入无需 pin，真实 operator-capture 继续要求来自独立保管的 pin；此报告不输出原答、调用参数或取回时间。当前仍没有与三题完整绑定的真实原答，#102 保留未完成。
