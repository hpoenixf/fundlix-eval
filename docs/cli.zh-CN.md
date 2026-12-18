# Fundlix Eval CLI 操作指南

[项目首页](../README.zh-CN.md) · [English](cli.md)

## 运行

需要 Node.js 22 或以上版本，无需安装依赖：

```sh
npm run demo
npm test
```

输出为 `demo-output/result.json` 和 `demo-output/result.md`。自测可用 `node src/cli.mjs cases.json answers.json output-directory`。再次运行会替换指定目录中的两份报告。

## 一条命令跑批次

```sh
npm run demo:batch
```

离线示例用内置合成 CLI 模拟十道 v2 题的 `run submit`、`run work`、`run report`，再对原始格式的报告评分。无需 Key、网络或数据库。即使全过，汇总也明确标为合成，真实模型调用为 0。再次运行复用原结果，不重发。

已有真实 CLI 报告时，用 `prepare-v2` 创建的私有批次（既有 v1 批次也可）。将 Fundlix CLI 的原始 `run report` JSON 存到 `tasks.json` 指定的路径后，一条命令替代手工封存和评分：

```sh
node src/cli-batch.mjs score "$batch"
```

结果目录按本次文件内容命名，内有汇总、逐题分数、可读报告和来源记录。相同文件不会重写，补到新报告会另外留一版。失败和缺失仍在十题分母中，但不计分，分数低也不会重跑。此命令只读已回读内容，不提交任务、不读取密钥、不推测模型用量、不发版；有授权的真实调用和计费仍由原 Fundlix 执行入口负责。

已有封存的 v1 批次，可用 `node src/cli-batch.mjs regrade "$batch"` 根据原 `manifest.ready.json` 和原报告另存 v2 分数。如果最初的文件名不同，最后追加原文件名（如 `manifest.frozen.json`）。它不扫描其他报告，不改清单，也不覆盖 v1 原结果。

## 冻结分层对照题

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

只有两边的冻结选题和实际评分规则摘要一致才能配对。两边的 Run ID 可以不同，但各自清单都必须匹配相同的冻结题。若两个 v1 批次均用 `regrade` 升级，只比较两个 v2 结果，不混比 v1 和 v2，也不混比合成与操作者回读。输出有两边各自计数及双方均有分数的题数，不含原答或模型用量。这不是模型调度、显著性检验或十题发版验收。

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

## v1.4 CLI 十题冒烟

[冻结题库](../examples/native/v1.4-cli-cases.json)覆盖停工储蓄、仓位、短期本金、收益口径、净值日期、穿透、记忆与持仓、入金、公告更正等虚构例子。它验证原答回读和固定规则评分，不代表通用投顾、真实行情或工具使用能力。

在这个仓库目录运行，先准备一个**仓库外、尚不存在的私有目录**：

```sh
batch=/private/fundlix-v140-run-01
node src/prepare-cli-smoke.mjs prepare "$batch" f140rc1
```

`tasks.json` 会列出每道题的 Run ID、题目文件和原始结果的相对路径。按清单把题目文件（UTF-8，无尾换行）和对应的 Run ID 交给 Fundlix CLI，不传答案键、PDF、用户数据或联网工具。把 `run report` 的原始 JSON 保存到对应的 `reports/` 文件，仅限操作者访问。准备器本身不运行 Fundlix，也不发模型请求。只复验旧版桥接时，可在 `prepare` 命令末尾加原 lantern Run ID；验证新的候选版本时不要加，使用本次十个 Run ID。

```sh
node src/prepare-cli-smoke.mjs seal "$batch"
node src/score-fundlix.mjs examples/native/v1.4-cli-cases.json "$batch/manifest.ready.json" "$batch/scores"
```

分母固定十题。没回读的题留在清单但不计分，`seal` 收到报告也不意味着已完成，是否有完整原答和是否通过以评分报告为准。若需补充结果，使用另一个文件名（如 `manifest.final.json`）再次封存，并选择新的评分目录。不上传真实原答或用量记录，是否实际调用由原调用侧另行确认。

### 新批次直接用 v2

新跑的批次建议用 `prepare-v2`，不要传旧 Run ID；按清单回读后直接指定 v2 题库评分：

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

[选择新人题、认领并提交可复验的 PR](../CONTRIBUTING.md)。
