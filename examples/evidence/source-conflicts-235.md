# 五组金融研究冲突资料：Eval #235

[任务 #235](https://github.com/hpoenixf/fundlix-eval/issues/235) 的五组均为本仓原创合成资料（MIT）；每组有独立来源原文、公开时间、版本、哈希、无答案题包、支持证据与反例。没有真实用户或金融机构数据，不绑定 Agent/检索器，不纳入 #125 的15题或发版题池。

| 独立来源家族 | 真实用户问题 | 可复现条件数 | 生成完整资料的命令（仓库根目录，输出目录不能已存在） |
| --- | --- | ---: | --- |
| [费率公告](fund-fee-disclosure/README.md) | 我的A类降费了吗？ | 5 | `node examples/evidence/fund-fee-disclosure/prepare.mjs fee-02 ./fee-input` |
| [分红与复权](fund-dividend-returns/README.md) | 基金回报和账户回报为什么不一样？ | 4 | `node examples/evidence/fund-dividend-returns/prepare.mjs dist-02 ./dist-input` |
| [持仓重合](fund-holdings-overlap/README.md) | 两基金重合多少？未列的证券是否已经卖了？ | 4 | `node examples/evidence/fund-holdings-overlap/prepare.mjs hold-02 ./hold-input` |
| [基准变更](fund-benchmark-change/README.md) | 这只基金跑赢基准了吗？ | 4 | `node examples/evidence/fund-benchmark-change/prepare.mjs bench-02 ./bench-input` |
| [家庭锁定资产用途](household-locked-purpose/README.md) | 养老账户差额来自哪里？待付账单后现金够吗？ | 4 | `node examples/evidence/household-locked-purpose/prepare.mjs cash-02 ./cash-input` |

**五个独立合成来源家族，21个条件控制，不是21个独立市场样本。** 每家族只变一个条件来检验应变化、不变化或应保留未知：更正公开前后、缺新版正文、改标题不改内容（费率另有实际生效日测试）。原始输入清单保留披露日期、版本和字节摘要；故意留存后发文件检验可知时点，缺正文不泄漏正文或摘要。只提供各生成目录给被测者，答案、规则、评审 README 不在目录中。

同一仓库内的本地 `source-packet.mjs` 复用原 Eval questions 投影；现有评分器负责作者自编正、等义和错误回归检查，不额外构造执行器或新评分产品。逐组从原始行计算、核对资料包、跑CLI与未评分控制：

```sh
node --test test/fund-fee-disclosure.test.mjs test/fund-dividend-returns.test.mjs test/fund-holdings-overlap.test.mjs test/fund-benchmark-change.test.mjs test/household-locked-purpose.test.mjs
```

各组 README 有独立解答、具体出处、复算方法；评审时区分未取得文件、取错版本或范围、引用之后的错误推断、可接受合理未知、缺答未评分。不同措辞或标题不应影响开放式评审。

这份离线基线不证明真实模型检索/回答能力、不证明已完成独立读者复核或综合研究任务。真实原答、盲读、分歧、四维决策支持和相应产品工作由 #236、#923 等独立持久记录；不得把合成回放计入已有真实成绩。
