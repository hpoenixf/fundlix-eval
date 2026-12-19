# Fundlix Eval

[English](README.md) · [CLI 操作指南](docs/cli.zh-CN.md) · [参与贡献](CONTRIBUTING.md) · [路线图](https://github.com/hpoenixf/fundlix-eval/issues/14)

**金融研究 Agent 给出一个听起来靠谱的答案，怎么查它答对了什么、漏了什么、用了哪份证据？** Fundlix Eval 现在可以按明确规则给 [Fundlix](https://github.com/hpoenixf/fundlix) 的原始 CLI 报告或文本答复评分。下一步，在同一份原答上接入真实模型评判，再请人复核。

## 从 npm 安装

需要 Node.js 22 或以上版本。先离线试跑合成样例，再用自己的题库和答复评分。每次请使用新的输出目录。

```sh
npm install @fundlix/eval
npx fundlix-eval demo
npx fundlix-eval batch demo demo-cli-batch
npx fundlix-eval --help
```

运行 `npx fundlix-eval pilot demo`，离线比较两组虚构答复。各自答对 30 道金融题中的 23 道，错题却不同。[查看试评方法](pilot/README.md)。

```js
import { readFileSync } from 'node:fs';
import { evaluate, toMarkdown } from '@fundlix/eval';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
console.log(toMarkdown(evaluate(read('cases.json'), read('answers.json'))));
```

## 60 秒跑起来

在仓库目录运行。需要 Node.js 22 或以上版本，不用安装依赖：

```sh
npm run demo:fundlix
```

这份报告是虚构样例。以下为实际运行摘录：

```text
Cases: 1 · Pass: 1 · Fail: 0 · Blocked: 0 · Unscored: 0
Execution: **completed** · Verdict: **pass** · Points: 1/1 · Threshold: 1
Source: Synthetic CLI report fixture. No model was called. Usage: unknown.
```

用 `npm run demo:batch` 跑完整的十题合成流程；用 `npm test` 跑测试。已有真实运行报告？按[原生 CLI 报告指南](docs/cli.zh-CN.md#直接评测-fundlix-cli-运行结果)接入。

## 一次真实评测怎么做

| 步骤 | 现在能做什么 |
| --- | --- |
| **1. 执行真实 Agent。** 先定题和评分规则，保存原答、Run ID。 | 在 Fundlix 端实际运行。Eval 已能读取原始 CLI 报告，并校验它和提交清单是否对应。 |
| **2. 确定性核验 + 外部模型评判。** 精确的条件用规则查；涉及语义和证据时，再看模型怎么判。 | 确定性评分已可用；导入真实模型的判定在[评判器校准任务](https://github.com/hpoenixf/fundlix-eval/issues/11)中推进，仓库还未提供在线 Judge。 |
| **3. 人工复核。** 独立看同一份原答和证据；如有分歧，保留模型和人工各自的判定与理由。 | [规划中](https://github.com/hpoenixf/fundlix-eval/issues/11)。高风险和有分歧的题应复审；模型意见不直接决定能不能发版。 |
| **4. 把错例留作回归。** 同份原答可以按新版规则重评分，也可以用同一组冻结题比较新旧 Agent。 | 冻结选题、配对和独立重评已可用；[公开题库](https://github.com/hpoenixf/fundlix-eval/issues/4)与[真实架构对照](https://github.com/hpoenixf/fundlix-eval/issues/5)分别推进。演示分数不当作真实成绩。 |

**保留证据。** 先绑定原题和规则，再执行。待处理、失败、缺失都留在分母，未计分写 `null`，不是零分。低分不自动重试，不覆盖历史快照，合成样例和真实回读不混算。红线独立于分数。摘要只校验字节一致，不能证明付费调用或供应商身份；是否通过看 `result.json` 的裁决，不看命令是否正常退出。

## 文档和贡献

- [CLI 操作指南](docs/cli.zh-CN.md)：准备批次、导入原答、配对评分，以及如何不重发题地重评。
- [贡献规则](CONTRIBUTING.md)：用 `/claim` 认领，等确认再开始；欢迎 AI 辅助，提 PR 时附上本地测试证据。
- [新人任务板](https://github.com/hpoenixf/fundlix-eval/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)：30 个名额，9 个简单或文档任务、12 个中等任务、9 个功能任务。它们不是 [#4](https://github.com/hpoenixf/fundlix-eval/issues/4) 的 30 道评测题。

## 常见问题

**演示需要 Key 或调用模型吗？** 不需要。真实 Agent 和外部评判器从各自获授权的入口运行；这里的证据工具读取已保存的产物。

**演示跑过说明什么？** 说明这份样例能被读入并按规则获分。它不证明真实模型准确率，也不构成投资建议。

**可以公开报告吗？** 可以分享合成样例或经授权、脱敏的汇总。真实原答、私有资料和凭据不要提交到 GitHub。

[MIT 许可证](LICENSE)

### 可选的候选版本真测

安装 npm 包后，使用 Node 24 或更高版本，按[候选版本操作指南](docs/candidate.md)冻结十题，先跑一题，再逐题取回同一 Run 的原答并评分。已有示例批次可用 `npx fundlix-eval candidate status "$repo" --example` 查看。只有 `first`、`next`、`all` 会请求模型。发布门禁默认关闭。
