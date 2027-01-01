# Fundlix Eval CLI 操作指南

[项目首页](../README.zh-CN.md) · [English](cli.md)

## 独立使用

从仓库运行 `npm pack --ignore-scripts`，在消费项目中执行 `npm install /绝对路径/生成的包.tgz`。在仓库内也可直接用 `node bin/fundlix-eval.mjs` 代替下文的 `npx fundlix-eval`。

冻结题包、分层配置和选择清单的 JSON 必须无歧义：普通或转义等价的重复字段都会在生成冻结证明/交接前拒绝。离线工作台使用同一输入规则，合法输入的规范化哈希不变。

- **准备题库**。用 `npx fundlix-eval --example cases` 导出题库，编辑题面或规则时分别递增题目或规则版本。每份输入文件最多 2 MiB，题库含 1 到 200 题。
- **交给答题方**。运行 `npx fundlix-eval questions cases.json` 或调用 `questions(book)`。两者都先校验整份题库，只返回含 `caseId`、`caseVersion`、`rubricVersion`、`prompt` 的数组。题库和参考答案由评测方保管。用 `batch freeze` 抽题后，运行 `npx fundlix-eval questions cases.json selection.json > selected-questions.json`，只把选中的题面交给答题方，顺序与横评矩阵的题目 ID 一致。输出前会核对冻结清单和完整题库；省略清单仍按题库原顺序导出全部题面。
- **收回答复**。用 `npx fundlix-eval --example answers` 查看格式。保留三个标识字段，移除 prompt，填写 status。completed 需要 answer，failed 需要 reason，pending 不加其他字段。缺行记 missing。重复、未知或版本不符会拒绝整批。
- **离线重评**。运行 `npx fundlix-eval evaluate cases.json answers.json NEW_DIR`。安装版命令为两份报告创建一个新目录。已有目录（即使为空）都不写入，并以非零状态退出；再次评分时请选择另一个目录。结果只含评分及命中规则，另行保管原答。版本匹配不证明内容来源，请保留原题库。

**只给答题方发了抽出的五题？** 回收答案时传入发题用的原题库和同一份清单：
```sh
npx fundlix-eval evaluate cases.json answers.json selected-report selection.json
```
五题就是评分分母。选中但未答的仍为未评分；混入未布置的题会拒绝整批，不建输出目录。请保留完整的 `fundlix-eval-frozen-result@1` 回执：`scope` 记录冻结清单和完整题库的指纹、选题数和全题数，以及 `releaseEligible: false`。`result` 中的成绩只描述这个样本，不是整本题库的成绩，也不证明实际调用过模型。这个回执不能用作 `report-ci` 输入或原生发版凭证。不传清单时仍生成普通全题报告。

`@fundlix/eval/core` 提供纯评分和可选的 `runEvaluation(book, answer)`。后者在调用前复制题库，逐题串行调用一次，无自动重试。回调抛错或 Promise 拒绝时，记录通用失败原因并继续。返回空白、非文本或超过 50,000 个 UTF-16 码元的内容会中止整批。回调由宿主负责取消和超时，可能产生费用。返回的 `answers` 和 `report` 只在内存中，长任务请在宿主侧逐题保存。根入口兼容原 API，仅调用 `scoreFundlix` 时加载原生适配器。

## 离线核对原生 Data 证据

```sh
npx fundlix-eval native-data --empty
npx fundlix-eval native-data --fixture > native-data-fixture.json
npx fundlix-eval native-data native-data-fixture.json
npx fundlix-eval native-data-temporal native-data-fixture.json
```

空报告记录三题未知，不是三题通过。内置样例是合成证据；日期检查独立判断发布日期是否相容。对非空的实际采集文件，必须在最后一个参数提供独立留存的采集摘要。命令不调用模型、不访问网络，也不证明真实采用。

想知道哪一环缺证据，运行 `fundlix-eval native-data --diagnose FILE.json [CAPTURE_SHA256]`。原评分输出不变。每题只显示本次判定遇到的第一个原因：没有轨迹为未知（`trace-not-recorded`），已记录的来源错了则失败（`wrong-source`），完整轨迹正确但没拿到原答仍为未知（`original-not-recorded`）。只给固定原因码，不回显原答、运行标识或来源值，也不代替来源比对或执行证明。实际采集的摘要要求不变。

核对 `lookup` 或 `missing` 的采集记录时，可以直接与 Fundlix 的 `GET /api/conversations/:id/messages/:id/sources` 返回的**原始 JSON 响应体**比对：

```sh
npx fundlix-eval native-data --compare-source lookup capture.json source-view.json CAPTURE_SHA256
```

非空真实采集必须提供独立留存的采集摘要，合成样例可省略。比对 Run、调用编号、来源、日期、单位、数值和状态；字段一致不等于新增一次通过。`unavailable` 但没有 `publicData` 时只能记未知，不算查到缺失日值。比对不能认证来源文件、原答、引用或证明从未调用。原始视图私下保留，输出只列不同或缺失的字段名，不回显字段值。

## 运行

需要 Node.js 22 或以上版本，无需安装依赖：

```sh
npm run demo
npm test
```

输出为 `demo-output/result.json` 和 `demo-output/result.md`。自测可用 `node src/cli.mjs cases.json answers.json output-directory`。这个旧的源码演示入口会替换练习目录里的两份报告。需要保留评分证据时，用上面的安装版 `fundlix-eval evaluate` 为每次结果指定新目录。

## 一条命令跑批次

```sh
npm run demo:batch
```

离线示例用内置合成 CLI 模拟十道 v2 题的 `run submit`、`run work`、`run report`，再对原始格式的报告评分。无需 Key、网络或数据库。即使全过，汇总也明确标为合成，真实模型调用为 0。再次运行复用原结果，不重发。

已有真实 CLI 报告时，用 `prepare` 创建的私有批次（已绑定的历史 v1 批次也可）。将 Fundlix CLI 的原始 `run report` JSON 存到 `tasks.json` 指定的路径后，一条命令替代手工封存和评分：

```sh
node src/cli-batch.mjs score "$batch"
```

结果目录按本次文件内容命名，内有汇总、逐题分数、可读报告和来源记录。相同文件不会重写，补到新报告会另外留一版。失败和缺失仍在十题分母中，但不计分，分数低也不会重跑。此命令只读已回读内容，不提交任务、不读取密钥、不推测模型用量、不发版；有授权的真实调用和计费仍由原 Fundlix 执行入口负责。

已有封存的 v1 批次，可用 `node src/cli-batch.mjs regrade "$batch"` 根据原 `manifest.ready.json` 和原报告另存 v2 分数。如果最初的文件名不同，最后追加原文件名（如 `manifest.frozen.json`）。它不扫描其他报告，不改清单，也不覆盖 v1 原结果。

## 冻结分层对照题

自建题库可以用 `batch freeze` 和 `batch matrix`；整本题库的评分规则须使用同一个正整数字符串版本，如 `"3"`。修订后重新冻结，不复用旧选择。`prepare-frozen` 只用于内置的 v1/v2 原生冒烟题库；`batch regrade` 只回放既定的 v1 到 v2 句号规则变更。

[公开分层样例](../examples/native/frozen-strata.json)从三组虚构题里抽五题。先定种子再收答案：同一种子下，即使题库、分组或候选列表换顺序，也生成一模一样的清单。任何一组没凑足就报错，不向别组借题。

```sh
node src/cli-batch.mjs freeze examples/native/v1.4-cli-cases-v2.json \
  examples/native/frozen-strata.json dexter-preview > selection.json
node src/prepare-cli-smoke.mjs prepare-frozen "$leftBatch" left-test selection.json
node src/prepare-cli-smoke.mjs prepare-frozen "$rightBatch" right-test selection.json
# 各自保存原始 CLI 报告后，仍用原来的评分命令。
node src/cli-batch.mjs score "$leftBatch"
node src/cli-batch.mjs score "$rightBatch"
node src/cli-batch.mjs pair "$leftScoreDirectory" "$rightScoreDirectory"
```

只有两边的冻结选题和实际评分规则摘要一致才能配对。两边必须各用一套不同的 Run ID，待处理题也不能共用 Run ID。为另一组使用新的 Run 前缀；复制评分目录不算一次新运行。只要 Run ID 不重叠，两边得分相同没有问题；两份清单仍须匹配同一份冻结题。 每个评分结果还须对应原始回读状态、题目与原始评分规则版本，以及相应的报告和原答摘要（缺失时为 null）；两边同一题的提交问题摘要也须一致。这些是本地一致性检查，并不独立认证回读证据。若两个 v1 批次均用 `regrade` 升级，只比较两个 v2 结果，不混比 v1 和 v2，也不混比合成与操作者回读。输出包含两边各自计数和 `outcomeBreakdown`：双通过 `bothPass`、左独胜 `leftWins`、右独胜 `rightWins`、双方不通过 `neitherPass`、未配对 `unpaired`。独胜指一边通过、另一边已评分但不通过（普通失败或触发红线）；任一侧未评分即归入未配对。五项之和等于计划题数。总通过数相等也可能掩盖不同失分。不含原答或模型用量。这不是模型调度、显著性检验或十题发版验收。

## 已通过回答也要抽查，原评分不改

```sh
fundlix-eval judge audit --example
fundlix-eval judge audit --example-packet > example-audit.json
fundlix-eval judge audit example-audit.json
```

[完整合成例](../examples/pass-audit.mjs)复算[评测复核文章](https://hpoenixf.com/fundlix-article/articles/fundlix-eval-score-is-not-verdict)：80 个符合条件的高风险 PASS，固定种子按 12.5% 抽 10 个，既有虚构独立票确认 1 个误放；另有 20 个普通风险 PASS 未抽。1/10 仅是这十个可核实样本，**不估计总体误放率**。原失败、既有强制失败复核、红线保留。例子没有真实模型、真实人工评审、重新发题、分数覆盖或发版门禁。

已有本机封存 Judge 工作流时：

```sh
fundlix-eval judge workflow PRIVATE_DIR
fundlix-eval judge audit-frame PRIVATE_DIR WORKFLOW_SHA256 > frame.json
fundlix-eval judge audit-pack frame.json policy.json > sample.json
fundlix-eval judge audit sample.json > sample-report.json
# 原抽样计划封存后，已有独立校准票到达再装包：
fundlix-eval judge audit-pack frame.json policy.json calibration-plan.json votes.json > reviewed.json
fundlix-eval judge audit reviewed.json
```

`audit-frame` 要求已有 `judge workflow` 里的真实封存及准确 workflow SHA-256，复核原题、原答、Run、rubric、来源与既有评审回执，只导出摘要，不写工作目录、不新增初评或失败复核轮次。题号/Run/摘要也可能敏感，真实抽查包留本机；不导出原答、题面、规则和来源正文。

在看独立复核票之前声明 `policy.json`：schema 为 `fundlix-eval-pass-audit-policy@1`，填 frame 的 `frameSha256`、固定 `seed` 和 `strata`；每层 `{id,risk,rateBasisPoints,candidates}`。原工作流所有题号（含失败、缺答）必须恰好归入一层。risk 为 high/standard；含红线的题不能降到普通风险，每层按 ceil(符合条件的 PASS 数 × rateBasisPoints / 10000) 确定抽样规模，抽样比例基点 0–10000（高风险有符合条件的 PASS 时要正比例），复用既有摘要排序算法。仅已作答、L0 确实通过、非 LLM-only、所需语义初评支持、没有既有失败复核义务且不处于待决状态的题进入 PASS 抽查；缺答、执行失败、待执行和未评分不会混进 PASS。原回答格式未单列超时，超时数为 null 而非猜成零。

可选的已有 `fundlix-calibration-plan@1` 要将 `policySha256` 设为抽样报告里的 **planSha256**，population 与 sourceType 相同。items 只允许抽中的 PASS 或已有失败复核的题，题号、风险层、风险档、原答 `answerSha256` 与 `sourcesSha256` 必须一致；来源 hash 为原有顺序的 `{sourceId,sha256}` 记录的 `selectionJson` 摘要，每条 sha256 对应其原 UTF-8 来源正文。抽样计划摘要还绑定题目和规则版本/摘要、Run、原分与既有 Judge 判定。复用 `fundlix-calibration-votes@1`，校验校准 plan 的摘要和三个不同的登记复核者；缺票留空，不编造复核者或模型配置。即使没有 AB/BA 模型票，既有校准格式仍要求真实登记的 Judge 指纹。GUI 可直接打开 `audit-pack` 的 JSON，返回与 CLI 相同的报告字节。

只有独立一致的人工参考或有效仲裁才构成独立参考，单独模型票不确认正确。独立参考 contradicted/unsupported 表示原 PASS 不应按其封存口径放行；indeterminate、缺票和未仲裁的分歧仍未知。独立参考支持原 L0 失败可以识别误拒，但不撤销红线、不覆盖初判。报告列总体符合条件数、抽中/未抽中、可核实/未决、样本误差分子和分母、分层总体比例/抽样比例/设计权重；不作总体误差估计。目前既有 indeterminate 标签无法进一步自动区分 rubric 不充分还是 Runtime 证据不充分，需补真实复核证据，不能猜测归因。摘要绑定也不能独立认证评审者身份、评审独立性或抽样策略实际预先登记。本片不自动调用模型抽查真实 PASS。

## 版本 × 环境：四格离线实验复核

当新旧版本在不同市场时点或资料环境拿到不同成绩，不要把两个对角格的差直接归给版本。这个只读研究入口复用现有冻结清单、原答和确定性评分，不调用模型或替代发布验收。

```sh
fundlix-eval batch environment --example
fundlix-eval batch environment --example-packet > example-packet.json
fundlix-eval batch environment example-packet.json
```

公开样例用十个虚构得分项和 16 份合成原答复算[实验文章](https://hpoenixf.com/fundlix-article/articles/agent-evaluation-environment-design)：旧/新版本在早期资料分别均分 75/70，晚期资料 80/90。版本差 −5/+10，旧/新版的环境差 +5/+20；交互是 10−(−5)=15 分。没有真实市场数据、模型调用或上线结论。

每份实验包是 `fundlix-eval-environment-packet@1`（包含已有 `book`、`selection`、`config`、`captures`）。先从已有 `batch freeze` 的原题包和清单出发，将 `captures` 置为 `[]`，用相同命令核对计划摘要、题号、题面 SHA-256、rubric 的 `selectionJson` 摘要；先封存计划再收原答。配置按顺序列旧/新两个版本的实际制品摘要，两个环境的 ID 和身份，重复次数（1–20 是本机分析边界，不是发布题量），共同模型及其实际版本摘要、采样摘要、非被测设置摘要与预算上限。预算字段 modelRequests、toolCalls、outputTokens、wallMs、costMicrosUsd 不适用/未设限时明确为 null，至少一个上限实际登记。不要把真实费用未知写成零，也不要为配平用量重跑答案。按计划选择且仅使用一种口径：

- `frozen-trace`：记录已有工具请求/响应轨迹清单与工具合同的摘要。仅说明对固定轨迹的处理差，不测试独立寻找资料的能力。
- `frozen-world`：记录真实可重放的资料快照、检索索引、工具合同摘要及 UTC 截止时间；同一环境内两个版本可以走不同调用序列。缺少快照或索引就不要声明已经冻结。
- `live-paired`：记录每个环境真实同期窗口（起点含、终点不含，UTC）、工具合同及每次提交时刻；两个时段不得重叠。同窗只能控制观测窗口，**不能**证明在线来源与接口响应被冻结。本命令不运行在线实验。

每份 capture 对应一个版本、一个环境、一次重复，携带计划 SHA-256、原始观测的制品/环境/共同控制/选题摘要、不同 Run ID（全包唯一）及实际提交的题面/规则/原答文本 SHA-256。按原提交记录关联 caseId 和 Run，不能事后从新计划抄出虚构观测。所有原答和保存的评分文件作为**原 UTF-8 JSON 字符串**填入 answersJson/resultJson（不存在填 null），原始文件不覆盖。可以保存既有普通结果或冻结结果，须与已有 `scorePlan` 核对；原答文本及整个文件分别保留摘要。源码使用共享 `sealEnvironmentCapture`/[完整样例](../examples/environment-comparison.mjs) 对原 capture 的 `selectionJson` 字节计算 captureSha256，不能让改动后的记录冒充原回执。原答、题包、私有结果和环境材料均留操作者本机。摘要检查的是输入绑定和一致性，不独立认证供应商、真实运行、新会话、预算执行或历史快照。

报告只在**同题同次的四格全部完成并合格**、且计划全体四格均配齐时输出总体版本差、环境差和交互；格均分也仅在该格所有计划位置有效时出现。缺答/未评/条件不符分类保留，score 为 null 不是 0。每个有效的题次按确定性 points/maximum×100 等权计算，原红线和原判定仍可分别看到；不是通过率或最终语义裁判。该最小实现不混合不同 rubric 字节，不支持待 LLM 语义初评的题，环境不同且事实对应的评分细则需要变化时另做明确的研究设计，而不是偷偷更换评分表。无统计外推、自动晋级或真实测试。真实对照后续研究见 #125/#238。
## 怎么看结果

- [题库](../examples/cases.json)记录题目版本、评分规则版本、各项分值和通过线。每一项须匹配一条完整的参考行；匹配前统一 Unicode、空格和大小写。
- [答复](../examples/answers.json)必须绑定同一题目和规则版本。已完成才评分；待处理、执行失败、没有提交都不计分，JSON 中用 `null`，不会当成 0。
- 红线独立检查。即使分数达到通过线，只要命中禁用短语，也会标记为不通过。报告说明命中的规则，不复制整段原答。

示例刻意使用短小、格式明确的回答。字面规则不能判断改写、矛盾、否定或证据质量；适合回归检查，不替代人工评审或投资建议。

## 直接评测 Fundlix CLI 运行结果

`npm run demo:fundlix` 会拿一份虚构的原生 CLI 报告走完整条链：核对原答、按题目规则评分、打印 **1/1** 和命中的评分参考行。无需 Key、模型、数据库或安装依赖。示例跑通不代表线上模型调通。

已有真实运行时，直接在保存 Run 的机器上评分，不必上传报告：

1. **发题时**记录 caseId、题目和规则版本、Run ID，以及实际题面 UTF-8 字节的 SHA-256（不额外加换行）。按[示例](../examples/native/manifest.json)写入可信的本地提交清单，把 `sourceType` 设为 `operator-capture`。CLI 报告自身不能证明原问题，不要看到答案后再配题。
2. 在本机用 Fundlix 的 `run report --project PROJECT --run RUN` 导出原始 JSON，存为清单中指定的相对路径。若尚无原报告，就把 `report` 设为 `null`。真实报告和提交清单都不进公开仓库。
3. 在本仓库运行：

```sh
node src/score-fundlix.mjs examples/cases.json /private/batch/manifest.json /private/batch/new-results
```

最后一个参数可省略，默认只打印 Markdown。指定一个**尚不存在的目录**，即可得到评分表 `result.md`、逐项分数 `result.json`、摘要与来源 `provenance.json`。分母只含本次提交的题；未返回、失败或没有原报告都不计分，不按零分处理。工具核对原文长度与摘要、发布记录、清单题面摘要及题目和规则版本，但它不是调用凭证，不能证明某模型已计费。用量未另行确认时标为未知。命令正常退出表示读写成功，是否通过看报告 verdict。

新版 Fundlix 的 `published-answer` 回读包含带 `type` 的 `publication.content`。Eval 依照[正式发布记录契约](https://github.com/hpoenixf/fundlix/blob/c349fa9f412cbb202f17909d0731af2c2485e3f4/src/artifacts/publication.mts)复算规范 `{type: 'text', text}` 的 payload SHA-256。历史无 `type` 的报告保留原文摘要检查，不能由此声称已核验发布载荷摘要。两种格式都不认证模型身份、供应商调用或宿主绑定（此回读缺少该绑定的完整输入）。

## v1.4 CLI 十题冒烟

[冻结题库](../examples/native/v1.4-cli-cases-v2.json)覆盖停工储蓄、仓位、短期本金、收益口径、净值日期、穿透、记忆与持仓、入金、公告更正等虚构例子。它验证原答回读和固定规则评分，不代表通用投顾、真实行情或工具使用能力。

在这个仓库目录运行，先准备一个**仓库外、尚不存在的私有目录**：

```sh
batch=/private/fundlix-v140-run-01
node src/prepare-cli-smoke.mjs prepare "$batch" f140rc1
```

`tasks.json` 会列出每道题的 Run ID、题目文件和原始结果的相对路径。按清单把题目文件（UTF-8，无尾换行）和对应的 Run ID 交给 Fundlix CLI，不传答案键、PDF、用户数据或联网工具。把 `run report` 的原始 JSON 保存到对应的 `reports/` 文件，仅限操作者访问。准备器本身不运行 Fundlix，也不发模型请求。只复验旧版桥接时，可在 `prepare` 命令末尾加原 lantern Run ID；验证新的候选版本时不要加，使用本次十个 Run ID。

```sh
node src/prepare-cli-smoke.mjs seal "$batch"
node src/score-fundlix.mjs examples/native/v1.4-cli-cases-v2.json "$batch/manifest.ready.json" "$batch/scores"
```

分母固定十题。没回读的题留在清单但不计分，`seal` 收到报告也不意味着已完成，是否有完整原答和是否通过以评分报告为准。若需补充结果，使用另一个文件名（如 `manifest.final.json`）再次封存，并选择新的评分目录。不上传真实原答或用量记录，是否实际调用由原调用侧另行确认。

### 新批次直接用 v2

新批次用 `prepare` 默认就是 v2：单行答案末尾一个中文句号不扣分。`prepare-v2` 仍可作为显式别名。不要传入旧 Run ID；按清单回读后直接指定 v2 题库评分：

```sh
node src/prepare-cli-smoke.mjs prepare-v2 "$batch" f140rc2
# 发题并按清单保存原始 CLI 报告，再封存。
node src/prepare-cli-smoke.mjs seal "$batch"
node src/score-fundlix.mjs examples/native/v1.4-cli-cases-v2.json "$batch/manifest.ready.json" "$batch/scores"
```

### 用 v2 规则重评已冻结的原答

[v2 题库](../examples/native/v1.4-cli-cases-v2.json)允许实质只有一行的短答多一个末尾中文句号 `。`。只去除外部空白和这一个句号，不忽略小数点、逗号、英文句点、重复标点、错数或多行内容。严格 v1 保持原样。同批原答无需重发：

```sh
node src/score-fundlix.mjs --regrade \
  examples/native/v1.4-cli-cases.json \
  examples/native/v1.4-cli-cases-v2.json \
  "$batch/manifest.ready.json" "$batch/scores-v2"
```

继续用原 v1 清单和原始报告，别手改清单版本。工具先校验原绑定，只允许派生句号规则与版本变化。最后一个目录必须是新的，输出另存，并记录原题库、按 v1 复算的结果和原报告、原答的 SHA-256。不会覆盖原答或原评分，也不会再次调用模型。

[MIT 许可证](../LICENSE)

## 参与贡献

[选择新人题、认领并提交可复验的 PR](https://github.com/hpoenixf/fundlix-eval/blob/main/CONTRIBUTING.md)。

### 原答落盘后自动评（可选）
先按 v2 绑定本批十道题，再在独立终端运行
`npx fundlix-eval observe watch /private/batch`。它先输出十题各自的状态；
各题原始报告写到清单规定的 `reports/<caseId>.report.json` 后，自动输出新的判断。
写入方先写临时文件，再重命名到正式路径。启动时和每五秒的补扫会处理错过的文件通知。
如果文件系统不支持监听或系统监听名额已满，仍按五秒补扫，无需重启。原有批次校验和访问错误不会被忽略。
只看当前结果用 `npx fundlix-eval observe once /private/batch`。由服务管理器托管时，
直接运行 `node_modules/.bin/fundlix-eval observe watch /private/batch`，使观察器直接收到停止信号。

自定义发版题包须在发题前按清单顺序将全部冻结的 v2 题（10、20 或 30 道）写入批次目录下的
`release-casebook.json`，并把该文件的字节 SHA-256 写入原始
`tasks.json.casebookSha256`（不是整个备选题库的校验值）。两种命令都在批次
路径后加 `--casebook release-casebook.json`；不加则沿用内置十题。以冻结任务表的题数为准，
清单和题库必须一致。观察器只给逐题结果，整批通过率由发版流程判定。
文件改变、题序不符或绑定无效时，即使重启也会在评分前拒绝。

不重发问题，不查询模型计费或用量，不调用 Judge。原答仍须绑定正确的 Run。
没落盘或仍在执行标 pending；失败或不可信的原答标 unscored，不当零分。
同一原答、题库与评分器版本只在私有 `live-scores/` 留一份结果。此入口只做本机规则评分，
不代表预发工作台已接入，也不替代在线 Judge 或人工复核。

常驻观察器每轮核对题面、评分规则、任务表和 Run 绑定。观察期间替换整套有效配置会返回 BATCH_CHANGED，先核查文件并为新批次重新启动观察器。已保存的分数会用原始报告复算，不一致时只将该题标为 INVALID_SAVED_SCORE，保留原文件。

## 按需启用 Agent 横评

由服务管理器启动真实横评时直接运行安装后的 `node_modules/.bin/fundlix-eval agents compare ...`，停止信号传给本地横评进程和网关清理逻辑。取消本地请求不证明上游服务商已停止计费或执行。


安装 Eval 和离线评分都不会下载 Magpie。已有答卷可直接用
`fundlix-eval agents compare BOOK SELECTION MATRIX [CAPTURE...]` 复算。CAPTURE 须由
`collectCandidate` 生成。尚未收到原答时可省略所有 CAPTURE；与浏览器的离线对照一样，
全部计划位置保持缺答、未评分，`sourceType` 与 `observedPassRate` 均为 null。
计划分母中的零通过不代表模型实际准确率，也不是发布验收。仅传三个文件不会安装
Magpie 或调用模型。使用全新的横评环境时，可先运行以下命令。

```sh
fundlix-eval agents doctor
fundlix-eval agents compare
```

不带文件参数的 `agents compare` 首次运行会提示下载大小，回车默认拒绝。也可明确运行 `agents enable` 安装。
Eval 从 [Magpie 官方发布页](https://github.com/yetone/magpie/releases/tag/v0.1.6782)
获取适配 macOS、Linux 或 Windows 的 x64/arm64 CLI，核对文件大小、SHA-256 和版本，
存放于 `~/.fundlix-eval/agents`。每次运行前重新核对摘要。网关仅在横评期间监听本机临时端口，
禁用自动更新、账号发现和钥匙串访问。`agents disable` 停用并保留缓存，
`agents uninstall` 只移除当前版本的 Eval 专用文件。若校验失败，卸载后重新启用。

### 采集新答卷

先用 `batch freeze` 冻结题集。矩阵里所有候选的 model 必须完全相同，包括供应商前缀和大小写。
例如两位候选都用 `deepseek/具体型号`。请将占位符替换为上游实际返回的固定型号。
同一轮不切换协议或供应商。OpenRouter、SiliconFlow 和 Groq 也接受 `供应商/组织/型号`。

| 矩阵前缀 | 上游协议 | 默认专用变量 | 指定 --provider-env 后 |
|---|---|---|---|
| openai | Responses | FUNDLIX_EVAL_OPENAI_KEY | OPENAI_API_KEY |
| openai-chat | Chat Completions | FUNDLIX_EVAL_OPENAI_KEY | OPENAI_API_KEY |
| anthropic | Messages | FUNDLIX_EVAL_ANTHROPIC_KEY | ANTHROPIC_API_KEY |
| gemini | generateContent | FUNDLIX_EVAL_GEMINI_KEY | GEMINI_API_KEY |
| deepseek、mistral、groq、xai、moonshot、dashscope、zhipu、openrouter、siliconflow | Chat Completions | FUNDLIX_EVAL_大写前缀_KEY | 大写前缀_API_KEY |

例如通义千问用 `dashscope`，专用变量为 `FUNDLIX_EVAL_DASHSCOPE_KEY`，标准变量为 `DASHSCOPE_API_KEY`。
Moonshot、DashScope 和 SiliconFlow 使用中国站地址。运行 `agents doctor` 或
`agents doctor --provider-env` 核对固定地址、所选变量名和是否配置。不会联网验证 Key。
请通过密钥管理器注入凭据。两种模式互不回退，矩阵不能指定 URL 或密钥。

以下示例使用 5 道题和 2 位候选。默认用专用变量。若选择标准变量，在命令末尾加 `--provider-env`。

```sh
fundlix-eval agents compare --live book.json selection.json matrix.json adapters.json 10
```

最后一项数字必须等于题数乘候选数。实际调用前另行确认，非交互终端拒绝执行。
请求次数无法限制金额，请另设上游费用预算。中断或停用无法撤回已经发出的请求。

适配器文件将候选 ID 映射到可信 Node 脚本，例如 `{"alpha":"./alpha.mjs","beta":"./beta.mjs"}`，
相对路径从当前工作目录解析。每题启动一次脚本，标准输入是一行含 caseId、caseVersion、rubricVersion、prompt 的 JSON。
脚本读取 EVAL_PROTOCOL 和 EVAL_MODEL，按[最小客户端](../examples/agents/text.mjs)使用本地地址和临时凭据。

- responses 和 chat 使用 OPENAI_BASE_URL 与 OPENAI_API_KEY。即使上游为 DeepSeek，这里拿到的也是临时网关 Key。
- anthropic 使用 ANTHROPIC_BASE_URL 与 ANTHROPIC_API_KEY。
- gemini 使用 GOOGLE_GEMINI_BASE_URL 与 GEMINI_API_KEY。Magpie 内部需要流式事件，Eval 将单次上游 JSON 回执核对后封装成一个事件。

每题只提交一次非流式纯文本请求，禁用工具。90 秒内只向标准输出写答案文本。
脚本以本机用户权限运行，独立 HOME 无法隔离任意本地代码。每个候选应调用自己的真实 Agent。
示例仅验证线路。启用后运行 `fundlix-eval agents check` 可通过本地 Magpie 检查全部 13 条路线，
也可用 `fundlix-eval agents check gemini` 单独检查一条。每条路线用两个示例客户端各发一题，
只接收模拟回执。成功时每条 fixtureRequests 为 2，modelCalls 为 0，upstreamVerified 保持 false。

返回型号不匹配（包括别名被解析为其他版本）、截断、调用失败或缺少已确认回执均计为未评分。
报告记录 provider、protocol 和 upstreamCalls，不保存原答，候选身份按声明记录。

## 用已有评测结果生成 CI 报告

`report-ci` 读取 `evaluate` 或 `score` 生成的 `fundlix-eval-result@1`。
它不调用模型，不重新评分，也不修改原来的 JSON、Markdown 或门禁规则。

```sh
fundlix-eval report-ci output/result.json junit > junit.xml
fundlix-eval report-ci output/result.json summary > summary.md
# 仅在 GitHub Actions 内：
fundlix-eval report-ci output/result.json summary >> "$GITHUB_STEP_SUMMARY"
```

每个计划题目在 JUnit 中保留一条。通过题没有 `failure` 或 `error`；
量表不合格和规则否决分别是 `rubric-fail` 和 `rule-veto` 类型的
`failure`；执行失败、挂起和缺答则是不同类型的 `error`，所以全未评分不
会显示全绿。未评分的分数仍是 `null`。JUnit 的 `system-out` 和 Markdown
保留版本、状态、判定、分数以及规则 ID，不输出题干、原答、匹配内容、诊断
正文或机器路径。

退出码 0 只代表报告已导出，不代表评测通过。无效输入返回 1 且不输出报告；
参数用错返回 2。该用何种门禁仍由现有流程决定。

## 可选语义评审（独立参考）

0.9.0 安装包支持对已有原答的一次显式授权 OpenAI Responses 语义评审。它不重跑原题，不自动修改确定性得分或发布红线。先冻结题目、原答、限定来源、版本化判据与评审指令，再明确启动。

```sh
fundlix-eval judge prompt
fundlix-eval judge preview PRIVATE_DIR ITEM_ID
fundlix-eval judge inspect PRIVATE_DIR ITEM_ID
# 只有现有可信宿主已为这个精确请求批准并保留普通测评额度时：
fundlix-eval judge run-one PRIVATE_DIR ITEM_ID --live --confirm-preview PREVIEW_SHA256 --admission-module /trusted/host/admission.mjs
# 私有解释及可导入的评审结论，不要直接公开：
fundlix-eval judge inspect PRIVATE_DIR ITEM_ID --private
```

预览、读取和原离线命令无需 Key。真实调用要求显式模型修订版本、现有专用 `FUNDLIX_EVAL_OPENAI_KEY`（显式 `--provider-env` 才使用 `OPENAI_API_KEY`）和本地可信额度保留模块；模块由现有可信宿主一次配置，普通使用者无需自行编写；必须真正使用宿主共享普通测评预算，不允许冒用发版额度。缺少授权绑定时保留待评状态，不假装通过、不改原得分。具体输入、回执和边界见[原始协议](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/advisory-judge-pilot.md#direct-single-item-execution)。该能力不在此前的 0.8.0 安装包中；0.9.0 纳入安装包也不代表服务器已部署或真实供应商调用已验收。

### 出题时声明评审能力

题目可新增 `rubric.review`：`{"mode":"offline","criterion":"明确的语义验收判据"}`，mode 选择 offline（规则）、llm（语义）、both（两者）。调整时升级 rubric.version，不把标准答案泄漏给被测者。旧题默认原规则初评；LLM-only 可用 `criteria:[],passPoints:0`，规则结果为未评分而非假通过，红线始终独立运行。

准备同一私有目录中的原 `cases.json`、`answers.json`、`captures.json`、`review.json`。字段详见[流程协议](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/advisory-judge-pilot.md#question-authorship-and-required-failure-review)。

```sh
fundlix-eval judge workflow PRIVATE_DIR
fundlix-eval judge prepare-reviews PRIVATE_DIR
fundlix-eval judge run-review PRIVATE_DIR CASE_ID initial --live --confirm-preview PREVIEW_SHA256 --admission-module /trusted/host/admission.mjs
fundlix-eval judge run-review PRIVATE_DIR CASE_ID failureReview --live --confirm-preview PREVIEW_SHA256 --admission-module /trusted/host/admission.mjs
```

直接 Judge 的原回执使用严格字段约定。没有原始响应时，只核实通用响应未知的合法回执；篡改原因、额外字段或无效供应商请求 ID 均归为原回执未核实，不擅自归因为具体运行故障。直接检查与评审工作流复用同一回读，已尝试占位保留。

私有评审工作流的只读视图（CLI 和操作台 GUI）还提供有限枚举的 `phaseMeta[phase].diagnostic`，区分模型未配置、输入/阶段绑定或原回执未核实、已核实的 Judge 响应协议问题、已核实的用量与预算证据不符、响应未知。诊断不等同于原答错误或独立人评，不把缺少响应字节猜成超时，不改原判定或允许重试；不会把原始供应商异常、输出文本复制进工作流诊断。

共享评审视图保留 `originalExecution`（完成、失败、待完成、缺失），并只根据已观察的明确判定生成 `reviewSignals`。规则与语义结果不同、红线与语义支持并存、语义初评与二审支持方向相反，或两种不支持判定类型不同，都提示建议独立复核；两个阶段义务已完成也可能仍有分歧。未知/未定不假装成分歧；没有信号也不证明一致或正确。信号不确认误放/误拒、不增加强制复核阶段、不改 `pending`、原确定性结果、红线及模型授权。

所有实际初评失败都必须追加独立 LLM 复核，包括红线拦截，但语义结果绝不推翻红线或原分。缺原答不算失败。复核给模型看的仍是同一原答、同一限定证据、同一判据，不透出初评结果，不重发原题。初评运行结束自动持久化新复核义务与可执行预览；复核实际模型支出仍须经过共享普通预算，缺额度或未知结果保留待执行或待核状态。离线工作台用同一个规则投影展示待复核，不调用模型。
