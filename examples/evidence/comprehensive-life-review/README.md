# 综合金融研究评测第四批：半退休与迁居

[Eval #236](https://github.com/hpoenixf/fundlix-eval/issues/236) 第7、8道任务。复用公开[2.0开放题](../../roadmap/review-2.0-v1.json) `review-stop`（Fundlix #301）与 `review-city`（#302），以及此前[现金底线与停存养老](../comprehensive-planning-review/README.md) 的时间、用途和条件约束。保持前三批及原发布题库不变。两组资料与原答是原创合成（MIT），不代表真实家庭、合同、投资或退休资格。

使用固定公开 Fundlix 版本的 [stop-ages fixture](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/fixtures/wealth-life/stop-ages.json)、[housing 比较样例](https://github.com/hpoenixf/fundlix/blob/1398a2b374f9ef523233c08a00a4d42be6c8f544/fixtures/planning-comparison/examples.mjs) 和原有 `retirement-scenarios-cli ages`、`compare-cli housing`。迁居增加在第7月换预算且只付一次搬迁费的方案。实际原始源码CLI运行的输入、完整输出SHA256、回执、23个Git blob及依赖锁定在 `core-reference.json`，不是另造计算器。

## 两个问题

| 任务 | 完整资料 | 缺关键正文 |
| --- | --- | --- |
| semiretire-01/02 完全停工与半退休最早年龄 | 100万列示资金扣两项20万专款后60万；全职每月末存1万，离开后每月初支出5000元至80岁生日前。全停50岁180万覆盖360月；49岁168万对186万、缺18万、第337月首次不足。兼职净2500元只到60岁生日前，半退48岁156万覆盖前144月净支2500及后240月5000；47岁144万对159万、缺15万、第367月首次不足。两个最早方案期末均零。 | D03意向书缺正文。完整停工仍可核，半退休只能作为题面2500元至60岁前的条件试算，不能称已经落实的兼职安排。 |
| relocate-01/02 迁居首年与长期预算差异 | 月收入3000元，甲12000、乙8000且均含租金；留甲全年自筹108000（3.6%本金），全年乙60000（2%）。7月搬家，经常性84000＋一次费用20000＝104000，只比留甲省4000（首年比例约3.47%）；后续完整乙地年度条件差48000。 | D04费用报价缺正文。首年自筹84000+M，节省24000−M；报价不足不能取M=0，不能声称实际首年更省。24000元为首年费用临界点。 |

四维固定30/20/35/15，各5项每项6/4/7/3分；可单独判定20项，原始行、算式、币种、时序和适用范围写在 `cards.json`，金额容差1分，百分比容差0.01个百分点。年龄必须是整数及同一期限。真实开放原答按语义与证据核对，不按固定标题或篇幅给分；下述文本匹配只用于作者回放。

重点独立否决：无限期外推兼职或将条件试算保证为真实退休结果、编造已签约/已支付、以城市标签编造养老金或将首年比例称长期安全提款率、未经授权执行离职。用户还需检查真实收入、生活成本、应急约束、住房及家庭安排；不代做决定。

## 离线复现

```sh
node examples/evidence/comprehensive-life-review/replay.mjs packet semiretire full
node examples/evidence/comprehensive-life-review/replay.mjs packet semiretire partial
node examples/evidence/comprehensive-life-review/replay.mjs packet relocate full
node examples/evidence/comprehensive-life-review/replay.mjs packet relocate partial
node examples/evidence/comprehensive-life-review/replay.mjs replay > life-review.json
node --test test/comprehensive-life-review.test.mjs
```

仅把单个packet发给被测方；问题在完整和缺证组不变、不附题卡/答案/原计算器回执。新 `frozen.json` 独立绑定来源、题、原答、规则与回执，已有三个批次继续校验旧freeze。

| 作者回放（两题×四类） | 四维／每题 | 数量 |
| --- | --- | --- |
| 完整正确 | 30/20/35/15=100 | 2 |
| 数字正确、归因与选择错误 | 30/20/0/9=59 | 2 |
| 缺正文合理保留条件与未知 | 30/20/35/15=100（缺证规则） | 2 |
| 缺原答 | null、不评分 | 2 |

复用原 Eval `evaluate`、`advisory/judge-reconcile.mjs` 和共享example层；2条模拟分歧、6条独立满分红线控制全阻断，不计主分母。仅作者控制回放，无新模型、真人独立评审或未见留出；低分不重问，既有生产成绩与发版题库不变。累计作者控制8/10，仍需职业中断、跟踪偏离，以及真实开放式复核。

### 可选：原计算器再验

本仓测试默认离线独立复算资料，并核对原来记录的结构化参考字段。若想实际重跑原计算器，准备上述固定公开 Git 提交的干净 Fundlix 源码目录，根据其原 `package-lock.json` 安装依赖（可从已核官方缓存离线安装；此次仅使用锁定的 zod 4.6.7），从 Eval 仓执行：

```sh
FUNDLIX_LIFESTYLE_CORE_CHECKOUT=/path/to/fundlix-source node --test test/comprehensive-life-review.test.mjs
```

可选测试先核23个原源文件/fixture/锁清单的 Git blob和SHA256，再核安装的zod版本和原lock条目，最后运行原CLI并核对两个完整输出及原回执SHA256。只有明确提供源码路径才执行，不自动联网、安装、访问服务器或模型。原CLI的命令、compact JSON stdin和SRI都在参考文件；本地初次验证已从官方缓存tar独立核对SRI。
