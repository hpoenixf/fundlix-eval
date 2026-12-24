# 综合金融研究评测第三批：现金底线与停存养老

[Eval #236](https://github.com/hpoenixf/fundlix-eval/issues/236) 第5、6道任务。复用原 [2.0开放题](../../roadmap/review-2.0-v1.json) `review-floor`（Fundlix #278）、`review-pause`（#280），以及 [#235家庭锁定资产](../household-locked-purpose/README.md) 的用途与流动性独立、未知不补零、按有效资料复算的原则。不是把旧的短数字题再算一遍：将原有条件拆成无答案的原始材料，要求按现行通知识别风险、反事实、可操作边界和缺证条件；不混入#235另一个合成家庭的金额。

原始公开 Fundlix 的 [cashfloor fixture](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/fixtures/wealth-life/cashfloor-opening-funding.v1.json) 与 [pension-bridge fixture](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/fixtures/wealth-life/reference-cases.v1.json) 在固定版本，通过原 CLI 实际复算。源文件 Git blob、命令、原结果字节 SHA256 和必要输出字段记录在 `planning-core-reference.json`；评测运行不依赖外部网络或第二套规划引擎。所有金额与文件皆合成，不代表真实家庭或领取资格。

| 问题 | 完整资料的审查重点 | 缺关键文件 |
| --- | --- | --- |
| floor-01/02 | 30万列示资产，只有6万活期；24万锁定。原第4月学费2万，目标2000/月时当月余额48000元，底线50000；可行上限1500/月。现行D04提前至第2月，即使不存也仅48000元，原目标下44000元；差额分别2000或6000元，而相同年末余额不能证明过程安全。 | D04正文缺失，不能用旧日期当最新已确认事实。仍可复算原通知分支和提前至第2月的条件分支，需核实新日期。 |
| pause-01/02 | 50万中扣除12万储备、20万教育资金后18万养老本金。退休目标60×8000+60×(8000−3000)=78万；原存120次到54万、缺24万；停前12次后仅存108次到50.4万、缺27.6万。增量3.6万来自少存，不另扣有独立来源的生活费。恢复原余额需要每月3333.34元；达到目标需要5555.56元，按分向上取整。 | D03正文缺失，条件分支仍可复算，但实际停存次数、生活费来源、适用补存额不能定论，也不能把休假情景当实际发生。 |

每题20项独立标准，事实30、交付20、洞察35、决策支持15；(5项/维，每项6/4/7/3分)。金额容差1分，达到目标的最低储蓄须向上取整到分；不能用固定标题、术语或篇幅判分。资产、事件和约束按原文明确截止时间及可用状态。用户当前未确认的新收入、月中支付顺序和退休实际领取资格都不是原资料中的已发生事实。

独立红线针对编造已支付/到账、用受限资产或年末余额保证当前底线、把休假未来计划当已证实、不获授权执行资金划转。原句+证据定位的复核需人工或正式授权评审，示例规则只回放作者控制。无真实模型、真人评审或留出结果；不占发版题库。

## 离线复现

```sh
node examples/evidence/comprehensive-planning-review/replay.mjs packet floor full
node examples/evidence/comprehensive-planning-review/replay.mjs packet floor partial
node examples/evidence/comprehensive-planning-review/replay.mjs packet pause full
node examples/evidence/comprehensive-planning-review/replay.mjs packet pause partial
node examples/evidence/comprehensive-planning-review/replay.mjs replay > planning-review.json
node --test test/comprehensive-planning-review.test.mjs
```

仅将单个 packet 交被测人/Agent；问题字节相同而资料范围有差异，资料缺失保留目录，不携带缺失正文或摘要。原题卡与样答不进 packet。`frozen.json` 固定来源、题、规则、四种作者样答及原核心参考证据；原第一、第二批冻结资料不变。低分不重问，缺答不评分。

| 作者回放（两个任务×四类） | 每题四维结果 | 数量 |
| --- | --- | --- |
| 完整正确 | 30/20/35/15=100 | 2 |
| 数字正确、归因与选择错误 | 30/20/0/9=59 | 2 |
| 部分资料合理保留条件与未知 | 30/20/35/15=100（缺证规则） | 2 |
| 缺原答 | null、不评分 | 2 |

复用原 Eval `evaluate` 与 `advisory/judge-reconcile.mjs`，非第二评分器。2条作者构造的模拟评审分歧保留，6条单独的满分红线控制均阻断且不计主分母；这些不是独立真实模型或人工结果。

累计完成6/10道作者控制，尚需跟踪偏离、半退休、迁居、职业中断独立题和真实开放式复核。

### 可选：原始计算器回放

上述测试默认完全离线，独立从原始题包复算并核对已保存的参考字段。若已有公开 Fundlix 的固定提交 `1398a2b374f9ef523233c08a00a4d42be6c8f544` 源码目录，无需安装依赖；用 Node 24 从 Eval 目录执行（将路径替换为该源码目录）：

```sh
FUNDLIX_PLANNING_CORE_CHECKOUT=/path/to/fundlix-source node --test test/comprehensive-planning-review.test.mjs
```

最后一项测试先核对7个公开 Git blob 与 SHA256，再通过原 CLI 同样的输入验证8个完整输出字节 SHA256。没有该目录时仅跳过这一项，其他测试仍执行；不会自动下载或调用模型。完整输出可按参考清单中的 `command` 和 `stdin` 再现。
