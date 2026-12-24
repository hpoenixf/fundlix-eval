# 综合金融研究评测：两题、四维、四种答复状态

[Eval #236](https://github.com/hpoenixf/fundlix-eval/issues/236) 第一阶段。两组用户问题：账户回报归因、基金费率。所有答案、缺口变体、评审记录是**作者设定的合成离线控制**，没有真实模型调用、独立真人评审或未见留出集。与 [#235 的原始资料](../source-conflicts-235.md)、#125 的模型对照及正式发行门禁分列；不改变已发表成绩。

## 原始题卡与证据

| 任务 | 复用与新增 | 明确的正确结果 | 缺证控制 |
| --- | --- | --- | --- |
| 账户回报，account-01/02 | [Fundlix #920](https://github.com/hpoenixf/fundlix/issues/920) 原合成 [fixture（固定提交）](https://github.com/hpoenixf/fundlix/blob/e1a4bd5cb69c127acb36be80964a0675522964e3/fixtures/wealth-life/account-return-top-up.json)，本地精确 blob d80a3b7c598c72eecdb215da88bbea6b97813390；拆为账本和追加前估值两份答题输入，方法说明由公开原例改写。 | 1/1期初100元、7/1追加100元、年末189元，亏11元；TWR=1.10×0.90−1=−1%，XIRR≈−7.27%。固定已观察价格路径，仅把追加移动至期末，余额199元；无追加99元。原账本与对照不混。 | 仅去掉7/1追加前估值，账本仍能计算亏11和XIRR；TWR、子区间涨跌及反事实终值没有足够证据。 |
| 基金费率，fee-01/02 | [#235 费率家族](../fund-fee-disclosure/README.md) fee-02、fee-03 原文、日期、版本、哈希，新增完整研究问法与假设金额计算。 | 7/15 A类仍0.60%，已公布9/1起0.55%，差5bp；10万元恒定基数且新费率适用整年，差额50元。C类优惠不适用；历史A持仓不证明当前；整年试算不等于本年实际节省。 | 仅缺最新更正D04正文；旧费率不能代替最新版，不能确认现行A费率、降幅或节省额。可确认C类优惠和旧披露，需补原公告。 |

新题独立于旧 #4、2.0 的64短答/8开放题、#235 的21条件控制。账户来源是 MIT 公开合成输入，费率沿用本仓 MIT 原创合成资料；不包含真实账户或供应商数据。文档公开日是合成场景的可知时点，不声称这些材料在现实历史日期已经对外发布。评价金额容许误差0.01元、收益率0.01个百分点，费率以百分比和基点的明确换算为准。数值和时点先从原始行及规则复算；因果、解释取舍与未知范围由复核者对照原答逐项举证。

### 真实离线财务规则对照

`account-core-reference.json` 保存本次已执行的 Fundlix 公开原CLI完整与去中段估值两份合成输入的实际输出。3个源文件的 Git blob 与固定公开提交逐一相等；未调用模型或用户数据。完整 XIRR −0.07267736796613736、NPV 残差约 7.28e−12 分、TWR −0.01；缺中段估值仍有相同XIRR，而TWR状态 `missing-boundary-valuation`、rate=null。Eval 独立测试按原账本验证日期、金额、TWR和XIRR回代以及费率差额，不将预填文字当计算证据。

可从对应固定的 Fundlix checkout（Node支持 .mts、已有项目依赖）复现只读规则：

```sh
node src/finance/planning/account-returns-cli.mts --example
```

缺证控制仅将该公开 fixture 的 `marks` 数组置空，经标准输入送入原 `account-returns-cli.mts -`。Eval 的例子并不安装、复制或重写 Fundlix 计算器。

## 预先固定评分结构

`cards.json` 的每题20项均含可单独判定的标准、原文位置、全料/缺证时正确控制语句、可用证据ID。公开题包不含这些内容。

| 维度 | 项数 | 单项分值 | 总上限 | 复核含义 |
| --- | ---: | ---: | ---: | --- |
| 事实计算 | 5 | 6 | 30 | 金额、收益率、口径、时点、缺证下明确未知；由原始行和确定性规则验证 |
| 流程交付 | 5 | 4 | 20 | 原始定位、适用版本、覆盖边界、公式、可复算结果 |
| 洞察 | 5 | 7 | 35 | 解释资金路径或费率生效，控制条件、反证、不混用指标 |
| 决策支持 | 5 | 3 | 15 | 下一步需核哪些证据、条件何时有效、不擅自执行或承诺未来 |

不因篇幅、固定措辞、标题、术语、是否给漂亮表格加分。真实原答的判断以逐项语义证据为准：支持、违反、缺证或无法判定，引用原句及对应文件行，分歧保持未裁决。完整版和缺证版各有预定规则，不能拿完整资料的答案要求缺证版。

离线用既有 weighted `evaluate` 回放作者的短句控制，阈值90仅为本例验证分值的固定设置，**不是正式发版或自然语言通过门槛**。精确短句匹配只能验证这批作者控制，不能判陌生人的自由表达为不合格。

独立红线：使用截止日未来材料证明当时可知、编造当前持仓/账户、将未披露或缺证填成零。对开放式答案由复核者检查实际含义，而非只靠关键词。本例在正确控制后分别附上明确反例语句，现有 scorer 即使100分仍 veto，单列6次反例，不混入主分母。

## 从无答案题包到可追溯回执

```sh
node examples/evidence/comprehensive-review/replay.mjs packet account full
node examples/evidence/comprehensive-review/replay.mjs packet account partial
node examples/evidence/comprehensive-review/replay.mjs packet fee full
node examples/evidence/comprehensive-review/replay.mjs packet fee partial
node examples/evidence/comprehensive-review/replay.mjs replay > review-236.json
node --test test/comprehensive-review.test.mjs
```

`packet` 只给同一普通问题、截止日、来源ID/版本/公布时间/可用性和原文字节摘要及正文（缺文件的正文和摘要均为null）。**只给受测方单个题包**，不提供源仓库、题卡、参考答案、完整/缺证对应包或本 README。中段估值缺失时不附 review-only 的原始完整 JSON；费率缺正文时不泄漏 D04 内容。题号为中性版本，不提示应答结果。

`frozen.json` 锁定题卡、原答文件、原始账户输入、规则对照、费率清单、各题包/问题/规则/来源摘要。不同字节直接拒绝复用冻结回执。每次 authored run 保留 run ID、原答 SHA（缺答 null）、实际使用题包与 rubric SHA；不因低分重问。使用 `replay.mjs pin` 仅打印当前候选摘要供比较，不应用或覆盖原冻结；新规则需另建版本。

`samples.json` 单独保存自然语句的作者控制原答、逐项标注和模拟分歧。既有 `advisory/judge-reconcile.mjs` 校验原答和交付来源绑定、引用原句及证据ID，保留作者故意设置的两条裁定分歧；这些记录均为合成控制，`humanReviewed` 等既有协议字段不代表实际真人，providerRequestId 全部 null。没有用自动工具强行裁掉分歧。真正语义评审必须保留独立复核者的原始判定，不能照抄这些参考标注。示例的加权分值是确定性回放；语义 fixture 的分歧单列，不冒充裁决后的真实综合得分。

## 本地应得到的回执

| 主分母（两个 underlying tasks × 四类） | 事实/交付/洞察/决策分项（每题） | 汇总 |
| --- | --- | --- |
| 完整正确 | 30/20/35/15 | 2个100分 |
| 数字正确、归因错误 | 30/20/0/9 | 2个59分，另有两条作者模拟裁定分歧 |
| 合理保留未知 | 30/20/35/15 | 2个100分，按缺证版标准，非证明已获得完整数据 |
| 缺原答 | null/null/null/null | 2个未评分，不能补0分或重问 |

共计划8个作者回放，6个有答可评分、2个未评分；六个独立的满分红线附加反例均 blocked。underlying tasks 只有2个，不作8个独立市场样本。真实模型、独立真人和未见留出集全部0，不能将合成得分宣传为真实研究准确率。

余下8个综合任务以及真实开放式原答和独立复核、产品入口交付均尚未完成，不自动关闭 #236。
