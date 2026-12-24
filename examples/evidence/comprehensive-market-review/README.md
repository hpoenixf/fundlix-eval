# 综合金融研究评测第二批：持仓重合与基准变更

[Eval #236](https://github.com/hpoenixf/fundlix-eval/issues/236) 的第3、4道任务。新增点不是重复已有数字题，而是检查同样数字正确的报告能否理解披露范围、时间、因果和投资决策边界。复用 [#235 五组资料](../source-conflicts-235.md) 两家族与[第一批综合评测](../comprehensive-review/README.md) 的既有加权评分和证据复核，独立冻结本批，不覆盖第一批的题包、规则、原答和成绩。均为原创合成资料（MIT）、作者编写的回答及模拟评审；无真实基金或用户数据。

## 两个任务、四种条件

| 用户研究问题 | 原始事实和不同条件 | 错误归因与有意义的决策支持 |
| --- | --- | --- |
| holdings-01/02：我这两只基金太重复了吗？Z是否已卖？是否更分散？ | 直接读取[持仓重合家族](../fund-holdings-overlap/README.md) hold-02、hold-03。2025-12-31完整证券加权重合28%，Z历史A4%/B3%；2026-03-31当季更正覆盖A55.5%、B60%，共同权重22%只是下界。缺更正时B覆盖60%及历史结果仍可核，当季现行A与两表下界未知。 | 同日非负证券净资产权重比较才得出披露下界，不能换成榜内归一比例、算现金共同证券、混日期、将未列当零或从28%减去22%认定重合下降。判断个人风险还需实际配置比例、其他资产和目标；查同日完整持仓及必要交易证据，不直接建议赎回。 |
| benchmark-01/02：基金2025年跑赢业绩比较基准了吗，结论怎么变了？ | 直接读取[基准变更家族](../fund-benchmark-change/README.md) bench-02、bench-03。基金区间10%不变；更正边界9月30日，112/100×210/200−1=17.6%，跑输7.6个百分点。原披露6月30日边界基准5%为当时口径。缺更正时只能确认基金与两个指数原值，现行基准及相对结论未知。 | 不能拼绝对点位、加总不同阶段收益、整年套用任一单基准或给基金自身业绩归因错误。百分点差不是风险调整Alpha，也不能直接决定投资策略；需要有效基准规则、相同口径、个人现金流及目标。 |

每题20项独立标准，5项一维，事实30（每项6）、交付20（每项4）、洞察35（每项7）、决策支持15（每项3）。`cards.json` 事先规定原文行号、计算条件、完整及缺证期望；数据比较误差≤0.01个百分点，输出应正确区分百分比、百分点、币种与区间。不按固定标题或篇幅评分，开放式原答按含义复核。

- 公式来源：持仓D01第3–7行、D02原表、D04及D05逐行；基准D01第3–7行、D02/D03原始点位、D05生效区间。原始数据逐行独立复算，不把作者答案当事实证明。
- 仅因缺新版更正而保留未知，保留当时其他可核结论。使用截止日后材料提前证成、编造个人实际持仓、将未披露当零均为独立否决。
- 对真实开放式复核需实际引用原句及原文定位、解释和适用边界；作者的合成对照不是通用语义自动裁判。

## 复现

```sh
node examples/evidence/comprehensive-market-review/replay.mjs packet holdings full
node examples/evidence/comprehensive-market-review/replay.mjs packet holdings partial
node examples/evidence/comprehensive-market-review/replay.mjs packet benchmark full
node examples/evidence/comprehensive-market-review/replay.mjs packet benchmark partial
node examples/evidence/comprehensive-market-review/replay.mjs replay > market-review.json
node --test test/comprehensive-market-review.test.mjs test/comprehensive-review.test.mjs
```

只把单个 packet 送被测方；问题字节不因缺证改变、ID中性，缺正文时不附源字节或摘要。题卡、规则和原答不可进入题包。本批 `frozen.json` 锁定题卡、原答、来源清单、4个题包/问题/评分规则/来源摘要，报告为每个 run 绑定固定题号、版本、来源和原答SHA；低分不重问，缺答保留。

第一个批次的两个题卡、四题包输出、pin 和完整报告与抽取共用胶水前逐字节相同；其既有 `frozen.json` 未动。两批都调用既有 `evaluate` 和 `advisory/judge-reconcile.mjs`；不新建评分引擎/模型调用/发版门禁。

| 本批作者回放（两个任务 × 四类） | 四维分值/每题 | 数量 |
| --- | --- | --- |
| 完整正确 | 30/20/35/15 = 100 | 2 |
| 数字正确、归因与选择错误 | 30/20/0/9 = 59 | 2 |
| 部分资料条件下合理未知 | 30/20/35/15 = 100（对应缺证规则） | 2 |
| 缺原答 | null/null/null/null | 2未评分 |

已有 advisory 协议实际校验原答及来源绑定，保留2条作者故意制造的模拟分歧，不假称真人或模型评审；6个独立满分红线控制均 blocked，不计主分母。示例精确短句评分只用于作者控制；不能用此分数自动判定不同自然语言表达的真实原答。真实模型、独立人评审及未见留出全部0。

至此作者控制题卡4/10，剩跟踪偏离、现金底线、停存养老、半退休、迁居、职业中断6题以及独立开放式评审/产品真实运行另有工作，不自动关闭#236。
