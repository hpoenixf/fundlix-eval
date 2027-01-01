# Fundlix Eval

[English](README.md) · [开发者文档](https://fundlix.net/zh-CN/developers/eval/) · [CLI 操作指南](docs/cli.zh-CN.md) · [参与贡献](https://github.com/hpoenixf/fundlix-eval/blob/main/CONTRIBUTING.md) · [路线图](https://github.com/hpoenixf/fundlix-eval/issues/14)

**评分规则改了，要把整套题再问一遍吗？**

用 Fundlix Eval 给保存的原始回答重新打分，就能逐题检查哪些答对了、哪些触发了红线。**无需再调用模型。**

适合研发各类 Agent 的团队：冻结题包和评分规则，在自己的系统采集原答，再独立评分、横评和回归验证。确定性评分不依赖 Fundlix 主程序、模型密钥或账号；失败、缺失和未评分都保留，不从分母悄悄剔除。

[直接打开浏览器测评工作台](https://fundlix.net/eval/workbench/) 在本机对照两组已保存的合成答案，也可使用[已发布的 npm 0.9.0 安装包](https://www.npmjs.com/package/@fundlix/eval/v/0.9.0)。

## 先离线跑一次

**已有新旧版本或两种工具策略的原答？不用再调用模型，先按同一冻结口径比较。**

- **浏览器，大约一分钟：** [打开工作台](https://fundlix.net/eval/workbench/)，选「美国 CPI · 同一数字的不同口径」，保留全部四题，点「预检并冻结题目」。保持方案来源为「公开 CPI 预制对照答案」，点「生成对照计划」→「对照评分」。同一冻结题集得到 **4/4 对 0/4**；右边是四道红线，不是四道缺答。展开「逐题判定」，导出对照报告 JSON，即可回查题号和计划摘要。
- **看看缺答如何计数：** 不改变冻结题集，切到「两个自定义方案」，重新生成计划，不导入原答，再评分。两组各有四道计划题，共八个未评分结果、四个未配对。这不会运行模型或上传回答。

**用终端体验也可以（正式 npm 0.9.0，仅首次下载）：** 准备 Node.js 22+，在空目录运行：

```sh
npm install --save-exact --ignore-scripts @fundlix/eval@0.9.0
node node_modules/@fundlix/eval/examples/evidence/paired-calibration/packet.mjs demo > comparison.json
```

这组独立的三题合成例冻结两组（只给问题／配套证据），正确数为 0/3 对 2/3；第一组有一条失败和一条缺失，只有一对完整可比。即使引用核对通过，答案也可能错误。下文的离线配对校准可以用保存的 JSON 重放。规则通过只表示满足冻结规则，不证明每项事实都正确。浏览器与终端示例均不衡量真实模型表现、不证明因果提升或发布资格。

如果想体验四态单次评分，在空目录运行下面的命令。首次从 npm 下载需要联网。评分在本地完成，无需密钥、模型、账号或 Fundlix 主程序。

0.9.0 已正式发布到 npm；如需试用尚未发布的源码修改，请按下文说明制作经审查的本地安装包。

```sh
npx --yes --ignore-scripts @fundlix/eval@0.9.0
```

实际评分节选（合成题）：

```text
Cases: 6 · Pass: 1 · Fail: 1 · Blocked: 1 · Unscored: 3
```

这 6 道题里，1 道通过，1 道没通过，1 道遇到阻碍，另外 3 道尚未评分。读结果时，别把后四道都算成答错。

[Fundlix 2.0 题库](docs/roadmap-2.0.md)含 64 道可自动判分题和 8 道开放复核题。安装后可从 `node_modules/@fundlix/eval/examples/roadmap/` 离线导出全量问题，或按 3 + 3 + 4 冻结十题。

[离线复现四种评测错误](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/teaching-risk-cases.zh-CN.md)

[工作台源码及本地部署指南](https://github.com/hpoenixf/fundlix-eval/blob/main/workbench/README.md) · 冻结题目，在本机给已保存的回答打分，导出与 CLI 相同的回执。公开工作台是离线评分器，不是在线 Agent 执行服务。

<details>
<summary>安装到项目并逐题查看／离线安装包</summary>

不需要克隆仓库。使用源码预览时，在已审查的检出目录运行 `npm pack --ignore-scripts`，然后在消费目录安装生成的 tarball，后续命令不变。

```sh
npm install --save-exact --ignore-scripts @fundlix/eval@0.9.0
cli=./node_modules/.bin/fundlix-eval
```

想逐题查看分数和原因，接着在同一目录运行：

```sh
"$cli" --example cases > cases.json
"$cli" --example answers > answers.json
"$cli" questions cases.json > questions.json
"$cli" evaluate cases.json answers.json reports
```

六道合成题中，1 道通过，1 道答错，1 道触发红线，另有失败、待处理、缺失各 1 道。打开 `reports/result.md` 查看原因。换成自己的题库后，重新导出 `questions.json`，只把这份文件交给答题方。按样例保存原答和版本号，再用新目录评分。

已发布的 0.8.0 安装包在原生 macOS ARM64（Node 26.11.1、npm 11.20.0、全新缓存）完成离线抽验：CLI、根 SDK 与 core SDK 的六题结果完全一致；已有输出目录未被覆盖；无原件的三项原生 Data 观测仍为未知。这不是全平台或真实 Agent 资格证明。已发布的 0.8.0 tarball 不含 `receipt` 命令和 `@fundlix/eval/receipt` 导出。0.9.0 安装包新增两者，用于[离线合成签名回执核验](custody/release-receipt.md)，不证明真实发版资格。完整范围与限制见 [0.9.0 版本说明](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/releases/0.9.0.md)。

已有研究原答，可以从 [Fundlix](https://github.com/hpoenixf/fundlix/blob/main/README.zh-CN.md) 导出后再评，不必重发问题；想取带来源和日期的数据，用 [Fundlix Data](https://github.com/hpoenixf/fundlix-data/blob/main/README.zh-CN.md)；要核对研发工单有没有验收文件，用 [Agent 工程工具箱](https://github.com/hpoenixf/agent-engineering-suite/blob/main/README.zh-CN.md)。以上离线样例只需 Eval。

</details>

## 接入自己的 Agent

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { runEvaluation, toMarkdown } from '@fundlix/eval/core';

const book = JSON.parse(readFileSync('cases.json', 'utf8'));
const { answers, report } = await runEvaluation(book, ({ caseId }) =>
  caseId === 'seed-bank' ? 'Shortage: 12 tokens' : 'Unknown'
);
writeFileSync('saved.json', JSON.stringify(answers), { flag: 'wx', mode: 0o600 });
console.log(toMarkdown(report));
```

把示例函数换成 `({ prompt }) => myAgent(prompt)`，返回文本或 Promise。宿主管理凭据、超时和费用。已有答复时直接用 `evaluate(book, answers)`，无需再次调用 Agent。[接口和失败处理](docs/cli.zh-CN.md) · [金融试评](pilot/README.md) · [模型与架构对照](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/studies.md)

**命令跑成功了，答案就对了吗？** [用 OpenCode 和 Aider 做个实验](https://github.com/hpoenixf/fundlix-eval/blob/main/examples/independent-agents/README.zh-CN.md)：让两个程序分别报出一只虚构基金更正后的净值。报对、报错时命令都正常结束，Eval 只给报对的那条打分。[四条结果在这里](https://github.com/hpoenixf/fundlix-eval/blob/main/examples/independent-agents/OBSERVED.md)。运行的是真实 CLI，答复由本机测试服务提供，不是模型实答，也不能据此说上游项目采用了 Eval。

**可选 Fundlix 集成。** 在刚才安装 npm 包的项目目录里执行：

```sh
cli=./node_modules/.bin/fundlix-eval
"$cli" demo
"$cli" batch demo demo-cli-batch
```

第一条命令为一份合成原生报告评分（1/1），第二条在 `demo-cli-batch/` 下保存十道合成题的结果，`provider.realRequests` 为 0。这两条命令不用克隆 Fundlix，也不调用模型。[原生报告指南](docs/cli.zh-CN.md#直接评测-fundlix-cli-运行结果)。

<details>
<summary>可选研究样例与 Agent 横评适配器</summary>

### 试一下离线配对校准

用上方“安装到项目”中的本地包。首屏的 npx 演示不会把包留在当前项目。装好后，这个示例不联网、不调用模型。

```sh
example=node_modules/@fundlix/eval/examples/evidence/paired-calibration/packet.mjs
node "$example" packet > frozen.json
node --input-type=module -e 'import { demoObservations } from "./node_modules/@fundlix/eval/examples/evidence/paired-calibration/packet.mjs"; console.log(JSON.stringify(demoObservations()))' > saved.json
node "$example" score saved.json > replayed-comparison.json
```

以上先导出公开合成观测，再用评分命令重读 `saved.json`，校验其题包摘要与 `frozen.json` 所导出的计划一致。打开 `replayed-comparison.json` 查看各组计数及逐题提示词摘要；它复现前面演示的结果，不覆盖原报告。原始观测仍在 `saved.json`。这个演示用合成回执比较三题（美国 CPI-U、伯克希尔年报、SOFR 发布时间）：一组只给问题，另一组给同一问题和固定证据。六个计划结果都保留，其中一条失败、一条缺失。安装完成后不联网、不调用模型，不衡量检索效果或模型准确率。[怎么看结果（当前源码指南）](https://github.com/hpoenixf/fundlix-eval/tree/main/examples/evidence/paired-calibration)。

### 离线评测记忆与配对耗时

`"$cli" memory demo` 用十个虚构案例区分记忆召回和正确使用；`"$cli" memory example > memory-pair.json` 与 `"$cli" memory compare memory-pair.json` 可重复评分。`"$cli" pilot demo` 仅对双方完成且有实测耗时的题目计算配对差值，保留未完成和缺测数量。两个演示均不调用模型。

## 同一模型换不同 Agent

运行 `npx fundlix-eval agents doctor` 查看支持的供应商、协议和 Key 变量名。检查不会发出模型请求。
需要验证本地转发时，先用 `npx fundlix-eval agents enable` 下载并校验 Magpie，再用
`npx fundlix-eval agents check` 跑模拟回执。实际采集需另行确认，详见[横评指南](docs/cli.zh-CN.md#按需启用-agent-横评)。

</details>

## 一次真实评测怎么做

| 步骤 | 现在能做什么 |
| --- | --- |
| **1. 执行真实 Agent。** 先定题和评分规则，保存原答、Run ID。 | 在自己的系统运行，保存版本和原答。使用 Fundlix 时还可校验原生报告和提交清单。 |
| **2. 确定性核验 + 外部模型评判。** 精确的条件用规则查；涉及语义和证据时，再看模型怎么判。 | 规则评分器不调用模型。0.9.0 安装包还支持[独立语义评审流程](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/advisory-judge-pilot.md)，按题配置、失败独立复核、共用原普通测评预算。免 Key 预览：`"$cli" judge workflow PRIVATE_DIR`；实际调用复用既有宿主授权，不另建服务。 |
| **3. 人工复核。** 独立看同一份原答和证据；如有分歧，保留模型和人工各自的判定与理由。 | [盲审表单和校准报告](https://github.com/hpoenixf/fundlix-eval/blob/main/calibration/README.md)保留分歧，标记顺序变化导致的不稳定判定。公开样例使用模拟票，尚待真人独立验证。 |
| **4. 把错例留作回归。** 同份原答可以按新版规则重评分，也可以用同一组冻结题比较新旧 Agent。 | 查看[冻结的 30 题](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/README.md)和[已发布的单、双 Agent 实测](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/results/README.md)。重评分与新采集分开记录。 |

**保留证据。** 先绑定原题和规则，再执行。待处理、失败、缺失都留在分母，未计分写 `null`，不是零分。低分不自动重试，不覆盖历史快照，合成样例和真实回读不混算。红线独立于分数。摘要只校验字节一致，不能证明付费调用或供应商身份；是否通过看 `result.json` 的裁决，不看命令是否正常退出。

## 规划多 Agent、多模型横评

先冻结一份题组，再写一份[实验矩阵配置](examples/native/agent-model-matrix.json)。每个候选填一个唯一编号、Agent 标识及带提供方前缀的模型标识；所有候选共用原 `selection.json`。

```sh
cli=./node_modules/.bin/fundlix-eval
fixtures=./node_modules/@fundlix/eval/examples/native
"$cli" batch freeze "$fixtures/v1.4-cli-cases-v2.json" "$fixtures/frozen-strata.json" matrix-demo > selection.json
"$cli" batch matrix "$fixtures/v1.4-cli-cases-v2.json" selection.json "$fixtures/agent-model-matrix.json" --markdown
```

去掉 `--markdown` 可查看 JSON，包括题组指纹和每个候选的 `runPrefix`。将各自的前缀和同一份 `selection.json` 交给 `prepare-frozen`，每个候选准备一次。示例用 2 个 Agent、2 个模型测同样的 5 道题，共计划 20 份原答；4 组只改变一个因素，另外 2 组同时换了 Agent 和模型，不用来归因。每份原答保存一次，就可用于多组对照。

这是**实验计划，不是真实运行**。命令不会发题、切模型、读取凭据，也不证明运行条件实际没有变化。拿结果做判断前，请核对实际模型、提示词、工具权限和资料时点，再对题组与评分口径一致的原答用 `pair`。

[从已安装的 npm 包采集并横评，不必克隆仓库](https://github.com/hpoenixf/fundlix-eval/blob/main/docs/agent-matrix.md)

## 文档和贡献

- [CLI 操作指南](docs/cli.zh-CN.md)：准备批次、导入原答、配对评分，以及如何不重发题地重评。
- [贡献规则](https://github.com/hpoenixf/fundlix-eval/blob/main/CONTRIBUTING.md)：用 `/claim` 认领，等确认再开始；欢迎 AI 辅助，提 PR 时附上本地测试证据。
- [新人任务板](https://github.com/hpoenixf/fundlix-eval/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)：30 个名额，9 个简单或文档任务、12 个中等任务、9 个功能任务。它们不是 [#4](https://github.com/hpoenixf/fundlix-eval/issues/4) 的 30 道评测题。


**Fork PR 显示待批准？** **Awaiting approval** 是 GitHub 在等有权限的维护者[放行这次 CI](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks)，不代表你的测试失败。保留原 PR，附上本地命令、Node 版本、结果和可见的工作流链接，不必重开 PR 或空提交催跑。只看当前提交的检查结果；放行不等于通过或合并。

## 一次历史横评能说明什么？

在 30 道人工构造的金融题中，两组均请求 gpt-6-luna，Fundlix 严格通过 15/30，OpenCode 通过 19/30；两组各取回 30 份原答。这只是历史描述性比较，不是排行榜或优劣结论：两组并非交替运行，默认提示词与计时边界不同，且 OpenCode 有一题缺少供应商返回型号和耗时记录。双方实付费用均未知。[原始观测与限制](https://github.com/hpoenixf/fundlix-eval/blob/main/pilot/results/AGENTS-COMPARISON.md)。

## 常见问题

**演示需要 Key 或调用模型吗？** 不需要。真实 Agent 和外部评判器从各自获授权的入口运行；这里的证据工具读取已保存的产物。

**演示跑过说明什么？** 说明这份样例能被读入并按规则获分。它不证明真实模型准确率，也不构成投资建议。

**可以公开报告吗？** 可以分享合成样例或经授权、脱敏的汇总。真实原答、私有资料和凭据不要提交到 GitHub。

[MIT 许可证](LICENSE)

### 可选的候选版本真测

安装 npm 包后，使用 Node 24 或更高版本，按[候选版本操作指南](docs/candidate.md)冻结题组（旧示例十题；新计划按 10/20/30 题及冻结通过率），先跑一题，再逐题取回同一 Run 的原答并评分。已有示例批次可用 `npx fundlix-eval candidate status "$repo" --example` 查看。只有 `first`、`next`、`all` 会请求模型。发布门禁默认关闭。当前源码（尚未进入正式 npm 0.9.0）支持旧 Agent checkout 退出后的只读回顾，可按[历史归档只读指南](docs/candidate.md#retire-the-checkout-keep-the-original-private-archive)使用原私有目录、请求原件和独立登记的三个摘要核对；无需 Git 或 Agent，不能触发执行或取得发布资格。
