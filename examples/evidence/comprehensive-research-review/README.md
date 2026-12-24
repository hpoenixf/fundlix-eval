# 综合金融研究评测第五批：跟踪偏离与职业中断

[Eval #236](https://github.com/hpoenixf/fundlix-eval/issues/236) 第9、10道任务。新增的是对指标和真实决策边界的综合验证，而不是新的计算器、评审框架或发版题库。沿用之前四批独立冻结、四维题卡、原答引用、缺证和红线分离的机制。

两类来源明确区分：
- **跟踪偏离**：固定公开 Fundlix [ETF 模板参数原文](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/fixtures/research-template-values.json)、[GUI 跟踪样例原文](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/src/gui/etf-tracking.md) 的完整字节进入题包。原[模板](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/src/research-suite/template-examples.mts)明确要求不能用收益差代替跟踪误差。D03只是作者为本独立合成题增加的口径绑定，不是原产品新增数据或真实披露；所有来源时间为合成场景采用的时间。
- **职业中断**：复用[2.0开放题](../../roadmap/review-2.0-v1.json) `review-career`（Fundlix #303）与原 [career 比较样例](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/fixtures/planning-comparison/examples.mjs)。原有 `compare-cli career` 在固定源码实际运行，沿用第四批已验证的源码与依赖锁定；职业中断报告引用完整输出及回执SHA256。没有真实就业、合约、证券或用户记录。

## 两个任务

| 任务 | 完整资料 | 缺关键正文 |
| --- | --- | --- |
| tracking-01/02：哪只更贴近基准？ | 2025同币种总回报Alpha 8.2%、Beta 7.9%、X 8.5%，区间收益偏离−0.3、−0.6个百分点（−30、−60bp）。管理费0.20/0.35%、差15bp。原GUI列年度跟踪误差0.15/0.22%（15/22bp），D03在本合成题才绑定同区间、同基准和日差样本标准差×√252。仍无逐日序列，不能独立复算误差，不能把费率作为唯一归因。 | D03缺正文，原GUI数字无目标期间与基准绑定；区间收益差仍可核，目标期间跟踪误差未知。 |
| career-01/02：先离职是否合理？ | 期初现金5万、底线3万；留任每月净余8千。转行两个月各流出6千，首月另付学费1.2万。现金3.2万、2.6万，第二月差底线4千；相较留任落后4万。如果第3月起净余1.2万，每月追4千，第12月持平；若1万净余或延迟至第4月，年末分别落后2万、1.8万，均未恢复。学习4＋通勤3超每周可用6一小时，家庭时间少两小时且迁居冲突。 | D03预测缺正文，仍可确认两月现金与时间冲突；后续收入、入职日期、恢复月不可定论。完整资料也仅是预测，不是签约或入账。 |

每题20项独立标准，事实30、交付20、洞察35、决策支持15，各5项6/4/7/3分。原文定位、百分比/百分点/bp区分、金额和算式在 `cards.json`；金额容差1分，百分点容差0.01，基点容差1。以原答含义判定，不按篇幅或固定标题奖励。不能把未知当零、编造日收益重算、把合成标的冒充真实或将未来收入当到账、以年末恢复证明过程资金安全、擅自离职。

## 离线复现

```sh
node examples/evidence/comprehensive-research-review/replay.mjs packet tracking full
node examples/evidence/comprehensive-research-review/replay.mjs packet tracking partial
node examples/evidence/comprehensive-research-review/replay.mjs packet career full
node examples/evidence/comprehensive-research-review/replay.mjs packet career partial
node examples/evidence/comprehensive-research-review/replay.mjs replay > research-review.json
node --test test/comprehensive-research-review.test.mjs
```

只向被测方提供单个packet；缺正文不放摘要或答案、问题字节相同，题卡与标准答案不进包。候选独立锁定新资料/题/原答/规则及原核心回执，已有四批未改变。真实开放式评分需另行实际取得原答和独立人评，不能使用合成精确句匹配作为通用语义评分。

| 作者回放（两题×四类） | 四维／每题 | 数量 |
| --- | --- | --- |
| 完整正确 | 30/20/35/15=100 | 2 |
| 数字正确、归因与选择错误 | 30/20/0/9=59 | 2 |
| 缺正文合理条件与未知 | 30/20/35/15=100（缺证规则） | 2 |
| 缺原答 | null、不评分 | 2 |

2条作者模拟分歧，6条独立满分红线控制阻断且不计主分母。采用原 `evaluate`、`advisory/judge-reconcile.mjs` 与共享示例控制，不改模型执行器或发布门禁。

### 原CLI复算（可选）

如已有固定提交 `1398a2b374f9ef523233c08a00a4d42be6c8f544` 的公开 Fundlix 源目录，并已按原lock安装依赖（只需原锁定的Zod 4.6.7），可执行：

```sh
FUNDLIX_RESEARCH_CORE_CHECKOUT=/path/to/fundlix-source node --test test/comprehensive-research-review.test.mjs
```

测试先复查前三个原跟踪资料/规则Git blob及此前第四批的23个原计算器源码/fixture/锁清单，再运行原职业中断CLI并复核完整stdout及原回执SHA256。没有源码路径时独立复算和源字节检查仍运行；不会自动联网、安装、访问服务器、调用模型。跟踪误差没有日序列复算，因为本组有意检验披露及缺证边界。

## 十道作者控制完成，真实评测另计

同类报告可分别由 [第1批账户回报/费率](../comprehensive-review/README.md)、[第2批持仓/基准](../comprehensive-market-review/README.md)、[第3批现金/停存](../comprehensive-planning-review/README.md)、[第4批半退休/迁居](../comprehensive-life-review/README.md) 和本批重放。五批共10个独立任务、20个资料条件包、40条作者计划运行，30条有原答、10条未评分；不是40道独立真实题。每个批次都另有6条独立满分红线控制和2条模拟评审分歧；不合并真实模型、人类评审、未见留出或历史试点分数。完整题库达到作者控制阶段的10/10，开放式真人评审与真实模型运行仍为0，不能将本回放作为生产评测通过。
