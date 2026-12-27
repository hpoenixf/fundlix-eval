# 同题配对统计

只读取仓库内已经公开的试验数据，重新按题号和冻结计划核对，不发起推理或产生发布决定。需要 Node 22 及以上版本。

```sh
node --test test/paired-description.test.mjs
out=$(mktemp -d)
for study in models terra phase1 astra-stopped; do
  node analysis/paired.mjs "$study" > "$out/$study.json"
done
node -e 'for(const p of require(process.argv[1]).pairs) console.log(p.left,p.right,p.overall.rightMinusLeft,p.holmOverall)' "$out/models.json"
```

## 读结果

正数表示右侧通过率更高。每组计划 30 题。遇到未评分题，主通过率仍以全部计划为分母，另列只看两边都有评分的差值。下表均为百分点。

| 左侧 → 右侧 | 双方有分 | 左胜 / 右胜 | 计划差 | 完整配对差 | 缺失结果所允许的差值 | 双侧精确 p |
|---|---:|---:|---:|---:|---:|---:|
| Luna → Terra | 30 | 2 / 14 | +40.0 | +40.0 | +40.0 | 0.00418 |
| Luna → Astra | 30 | 2 / 15 | +43.3 | +43.3 | +43.3 | 0.00235 |
| Terra → Astra | 30 | 0 / 1 | +3.3 | +3.3 | +3.3 | 1 |
| Terra 直接 → 双 Agent | 28 | 1 / 2 | +3.3 | +3.6 | −3.3 至 +10.0 | 1 |
| 早期试验直接 → 双 Agent | 25 | 2 / 4 | +6.7 | +8.0 | +6.7 至 +23.3 | 0.6875 |
| Astra 中止批次直接 → 双 Agent | 8 | 0 / 0 | −3.3 | 0.0 | −73.3 至 +70.0 | 无可检验分歧 |

Terra 与 Astra 只有一道题严格判定不同。Terra 单双 Agent 的缺失结果足以改变排序。中止批次只覆盖部分查表题。各行采用不同预先登记的试验条件，不能跨行合并为统一排行榜。费用未知时保持 null。时间分位数采用最近秩法，包含测到耗时的失败尝试。

## 方法和限制

- 设右侧通过数减左侧通过数为 D，左右未评分数分别为 L、R，计划数为 N。主差值为 D/N。把每个未知结果分别按通过或失败取极端情况，差值下界为 (D−L)/N，上界为 (D+R)/N。此区间只描述缺失影响，与抽样置信区间分开。两边有分的子集可能偏向简单题。
- 只看双方有评分且一胜一负的题。以胜负机会相等为零假设，取二项分布较小尾概率的两倍，最大为 1。rightShareExact95 为分歧中右胜比例的 Clopper–Pearson 双侧 95% 区间，不等于总体通过率差的区间。没有分歧时比例、区间和检验均记 null。
- 模型试验的三个总体配对作为同一家族用 Holm 法校正，按表格顺序为 0.00836、0.00705 和 1。各题型仅供探索，未作多重校正。题目为手工设计的小样本，同一模板的题可能相关，独立性假设未验证。结果不支持外推，也不能证明模型等效。
- 本工具只处理已发布的 30 题数据。它检查来源类型、题序、控制项和计划摘要，无法用公开摘要独立验证服务器调用或原答。unverifiedControls 提示存在未记录或不可见的设置。未设定风险阈值、否决规则或样本量要求。

[三模型](../pilot/results/MODELS.md) · [默认设置下的工作流](../pilot/results/ARCHITECTURE.md) · [早期配对](../pilot/results/README.md)

## 离线查看逐题横评

```sh
out=$(mktemp -d)
node analysis/view.mjs > "$out/comparison.html"
node --test test/comparison-view.test.mjs
printf '%s\n' "$out/comparison.html"
```

在浏览器中打开生成的单文件报告。可切换独立试验，筛选题型、分歧、未评分、未通过和弃权。顶部保留整批分母，逐题表显示当前筛选范围。页面只嵌入公开数据的判定、耗时、匿名题号和核验摘要，不读取本地采集目录。原答、人工评语和 Judge 记录都不进入页面。

### 部署到自己的 Web 服务器

现有比较页面是独立静态 GUI，不依赖 npm 安装、Node 服务、数据服务或模型密钥。公开仓库已有的 Package 工作流在 main 或 tag 的 push 中保留对应提交的 `eval-web-<commit SHA>` 产物（七天）。它只包含 `index.html` 和 `SHA256SUMS`。任意已核准的源提交也可用同样的构建命令复现：

```sh
mkdir eval-web
node analysis/view.mjs > eval-web/index.html
(cd eval-web && sha256sum index.html > SHA256SUMS)
```

部署者应从已核准的仓库、提交和成功的 Package 运行取得产物，核对下载归档及其中的 HTML 摘要；不要仅相信产物名称或归档内自报的摘要。将核准 HTML 安装到现有静态站点的独立版本目录，切换已授权的站点路径；核对实际 HTTP 200、HTML Content-Type 及响应正文 SHA-256 与原产物一致。保留上一份已验收的 HTML，回滚时恢复该版本并重新核验实际响应。首次站点配置按现有主机授权办理。仅有构建产物不能证明服务器已更新。

不要把整个源码目录、`analysis/local-view.mjs` 生成的本地报告、盲审表单或采集目录作为公开站点根目录。本 GUI 展示既有公开历史实验，可在浏览器切换、筛选和打印，不发起新评测，不接收原答，不声称最新模型表现。它与 npm CLI 的独立发布及评测流程互不影响。

## 用合成数据演练可选决策（[#12](https://github.com/hpoenixf/fundlix-eval/issues/12)）

```sh
out=$(mktemp -d)
for scenario in gain regression missing tie; do
  for side in single multi; do
    node analysis/decision-example.mjs "$scenario" "$side" > "$out/$side.json"
  done
  node analysis/decision.mjs "$out/single.json" "$out/multi.json" > "$out/$scenario.json"
  node -e 'const r=require(process.argv[1]); console.log(r.decision, r.reasons)' "$out/$scenario.json"
done
node --test test/decision.test.mjs
```

| 演练 | 结果 | 依据 |
|---|---|---|
| gain | PASS | 30 对全由候选胜出，两项置信下界均达标 |
| regression | BLOCK | 总通过数从 10 增至 20，但 gap 组从 10 降至 0 |
| missing | INCONCLUSIVE | 有 3 对未配齐，超过上限 |
| tie | INCONCLUSIVE | 全部打平，仍不足以证明总体提升和高风险非劣 |

示例生成器通过原有评分器构造两份报告。决策命令只读两份 fundlix-pilot-report@1，按冻结顺序从逐题记录重算统计，忽略输入汇总。只接受指定的 synthetic-fixture 计划和合成来源声明。摘要可用于复核输入，无法认证记录真实性或证明策略冻结时间。文件不可读或 JSON 无效时退出码为 2。正常退出只表示生成报告，请读取 decision 和 reasons。演练不授权发布，也不改变 CI、历史评分、其他规则的否决权或实际运行设置。

### 事先固定的演练规则

[策略源码](decision.mjs)固定基线、候选、题集、主指标和判定顺序，报告保留策略及两份输入的摘要。阈值仅用于演练。正式研究需在采集前另行登记策略和版本。总体用全部 30 题，高风险组选取要求正确弃答的 10 道 gap 题。每题取候选严格通过指示值减去基线值。

1. 报告不兼容、逐题证据无效、超过一对未配齐或高风险完整配对不足 9 对时，返回 INCONCLUSIVE。
2. 对缺失项遍历可能结果的上下界见 rightMinusLeft.bounds。即使按最有利补全，总体仍退步或高风险仍下降超过 5 个百分点，就触发固定题集否决 BLOCK。
3. simultaneous95 将上述区间两端各拓宽 `sqrt(2 log(4/0.05) / n)`，截在 [-1,1]。假设各题独立，按题内配对差的取值范围应用 Hoeffding 界，再对总体和高风险两项做 Bonferroni 校正。只有总体下界大于 0 且高风险下界至少为 −0.05 时才给 PASS，其余为 INCONCLUSIVE。两组重叠不要求组间独立。人工构造的极端样例只验证计算。若多题共享同一事件产生相关性，需要按独立事件重新设计抽样和区间。

精确 McNemar 检验和分歧对胜率仅作描述。耗时和费用按各自已观测数量解释，缺失费用保留 null。

### 下一轮如何估算样本量

假设独立、无缺失，预先给定预期配对差 d、分歧概率 q 和判定下界 m。单题差的方差为 q − d²。结合上述半径和单侧 Cantelli 界，为每项留 10% 未达标概率，取严格大于下式的最小整数作为保守规划值（d > m，|d| ≤ q ≤ 1）。

```text
((sqrt(2 log(80)) + 3 sqrt(q − d²)) / (d − m))²
```

总体假设 d=0.10、q=0.30、m=0，需 2094 对。高风险假设 d=0、q=0.10、m=−0.05，需 6113 对高风险样本。两项同时满足才有至少 80% 的联合把握。保持三组等额时总共至少 18339 对。这是保守示例，当前程序只支持冻结的 30 题。将来重复测量需单独批准预算、事先固定 k 次，按同题全部通过计算 pass^k，禁止按结果重试。

## 核对实际记录的提交顺序

[跨供应商对照](../docs/model-study.md)和[记忆开关对照](../memory/README.md)都预先安排了提交顺序。以下命令另读独立的提交日志，不使用原答的返回顺序。只核对本地文件，不发出请求，也不修改分数。

```sh
node analysis/order.mjs plan.json captures.json submissions.json
node --test test/routes.test.mjs test/memory-capture.test.mjs
```

前两个参数沿用各自的计划和证据文件。第三个文件可省略。日志格式如下，planSha256 使用计划的 selectionJson 摘要。runIds 只按实际提交的先后记录，包括超时、失败、重复及没有收到原答的提交。不得从计划复制列表补全日志。日志和原答均留在本地。

```json
{
  "schema": "fundlix-submissions@1",
  "planSha256": "<计划摘要>",
  "runIds": ["<第一次提交的 Run ID>", "<第二次提交的 Run ID>"]
}
```

| status | 解释 |
|---|---|
| MATCH | 全部计划位置都有提交和尝试记录，顺序相符。即使全部超时也可能相符。 |
| PARTIAL | 至少两条不同提交的相对顺序相符，但仍有未配置路线、缺失日志或缺失尝试。 |
| UNKNOWN | 没有独立日志或记录不足以判断顺序。 |
| DEVIATION | 出现重复 Run 或先后颠倒。firstDeviation 给出从 1 起算的提交事件序号和已分配题票序号。 |

planned 保留全部 90 或 20 个位置。unavailable 是未分配题票的位置数。missing 是没有尝试记录的位置数，包含 unavailable。withoutCapture 统计有提交日志但没有尝试记录的不同 Run，withoutSubmission 统计反向缺口。repeated 统计多出的提交次数。日志与计划不匹配或含未知 Run 时拒绝核对。核对结果无法认证日志完整性或供应商是否实际执行。

例如：供应商配置与计划不一致，同时第二次提交跑到了第一次前面。严格模型对比应拒绝出分；顺序审计仍可从独立日志报告 `DEVIATION`。若有观测到的控制差异或未知项，`routeControlExceptions` 列出受影响路线及字段名，不含原答；`MATCH` 只表示提交顺序相符，不能证明路线可比、答案正确或实际调用了模型。题票、Run 或日志绑定损坏仍会拒绝审计。

## 首次可见偏差（独立合成研究）

[六阶段合成配对轨迹及单步替换](trace-study/README.md) 复用上述冻结题目和既有评分器。按题/重复定位“首次能看到什么不同”，遇到缺失保持未知；不把这四题的诊断演示混入已发布的模型数据。

## 固定条件的三次稳定性统计（[#238](https://github.com/hpoenixf/fundlix-eval/issues/238) 离线统计片段）

`describeRepeats` 只从已经登记、保存的 [同版本 × 环境对照](../src/environment-comparison.mjs) 中选择**一个**固定 `frozen-world` 格子（三次重复），复用原冻结选择、模型、采样及资料/搜索/工具摘要、唯一 Run ID、原答与保存分数核对。其他版本与环境的结果不进入该格子的分母。没有原记录或不符合登记条件的格内重复保持未知；不从其他格子补齐。不另写评测题、重评分或触发模型。

```sh
node --input-type=module -e 'import { readFileSync } from "node:fs"; import { describeRepeats } from "./analysis/repeat-stats.mjs"; const [file,versionId,environmentId]=process.argv.slice(1); console.log(JSON.stringify(await describeRepeats(JSON.parse(readFileSync(file,"utf8")),{versionId,environmentId}),null,2));' packet.json old early
node --test test/repeat-stats.test.mjs test/environment-comparison.test.mjs
```

`packet.json` 是既有 `fundlix-eval-environment-packet@1` 原记录，不是本例生成的新采集计划；用其实际格子 ID 替换 `old early`。原协议完整核对后才投影，三次皆有合格的确定性判定（包括红线拦截为非通过）才进入完整组：`passAt3` 至少一次通过；`avgAt3` 为通过次数 /（3 × 完整题数）；`passAll3` 三次全部通过；`mixed` 同一题既通过又不通过。完整组为空四项均为 null。`confirmedPassAll3OnPlan` 单列全计划中已确认三次全过的比例，并不是对缺失结果的失败判定。

合成测试四题的通过数为 3/2/1/0，得到 75%/50%/25%/50%；添加第五题两次通过、一次执行失败后仍只有 4 道完整题，四项不变，全计划已确认三过比例为 20%。每次保留原执行状态、原判定、Run ID 和原答/保存结果摘要；底层格式不能证明超时或其他失败原因时，不猜测。仅凭不同 Run ID 无法证明真的开启独立会话，也无法区别复制原答与独立产生相同字节，所以 `independentSessionsVerified` 永远为 false。`operator-capture` 仍是申报的、未经认证的观察；本片段没有三次真实模型或独立评审，不修改发版计划、门槛、评分、开销或现有报告。
