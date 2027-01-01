# 用自己的 Agent 做同题横评

固定同一组题目、资料和规则。先在[候选配置](../examples/native/agent-model-matrix.json)中登记每款 Agent 的实现版本和请求型号。改动实现时使用不同的 agent 标识。同一模型、不同 Agent 的组合按 agent 对照，同一 Agent、不同模型的组合按 model 对照。两者同时变化时列入 excluded，不据此判断哪个因素产生了差异。

## 先跑一个离线例子

用 Node 22 或更新版本，在空工作目录安装下面的 npm 包。如果已按 README 安装同一版本，直接在原目录继续。0.9.0 的安装命令在受保护的 npm 发布完成后可用。只下载包时需要联网；后面的命令不需要源码仓、API Key 或模型。如需预览尚未发布的源码版本，请按 [README 的本地包安装方式](../README.zh-CN.md) 安装已审查源码构建的 tarball，再继续下文。

```sh
npm install --prefix "$PWD" --save-exact --ignore-scripts @fundlix/eval@0.9.0
```

```sh
umask 077
out=$(mktemp -d "$PWD/fundlix-matrix.XXXXXX")
pkg=./node_modules/@fundlix/eval
cli=./node_modules/.bin/fundlix-eval
book="$pkg/examples/native/v1.4-cli-cases-v2.json"
matrix="$pkg/examples/native/agent-model-matrix.json"
"$cli" batch freeze "$book" "$pkg/examples/native/frozen-strata.json" matrix-demo > "$out/selection.json"
"$cli" batch matrix "$book" "$out/selection.json" "$matrix" --markdown
node --input-type=module - "$book" "$out/selection.json" "$matrix" "$out" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
import { collectCandidate } from './node_modules/@fundlix/eval/integrations/agent-matrix.mjs'
const [book, selection, matrix] = process.argv.slice(2, 5).map(f => JSON.parse(readFileSync(f)))
const out = process.argv[5]
const adapters = {
  'fundlix-small': ({caseId}) => caseId === 'asof-stale' ? '标为当日：不可以' : '资料不足',
  'opencode-small': ({caseId}) => caseId === 'asof-stale' ? '标为当日：可以' : '资料不足'
}
for (const [id, answer] of Object.entries(adapters)) {
  const result = await collectCandidate(book, selection, matrix, id, 'synthetic-fixture', answer)
  writeFileSync(out + '/' + id + '.json', JSON.stringify(result), {flag:'wx', mode:0o600})
}
JS
node "$pkg/integrations/agent-matrix.mjs" "$book" "$out/selection.json" "$matrix" \
  "$out/fundlix-small.json" "$out/opencode-small.json" > "$out/comparison.json"
node -e 'const r=require(process.argv[1]); console.table(r.candidates.map(x=>({id:x.id,strict:x.strictRate,observed:x.observedPassRate,...x.execution}))); console.table(r.pairs)' "$out/comparison.json"
```

看第一组对照时，6 月 3 日的净值不能标作 6 月 6 日当日值。两个模拟回答只在这题产生一胜一负，其余四题都没通过。计划是四组各五题，共 20 个位置；只保存了两组共 10 个虚构回答，另两组没有运行，不算成“回答错误”。候选名只是配置标签，这里并未启动 Fundlix、OpenCode 或任何模型。已有两份记录时，仅运行最后两条命令即可原样复算。

## 换成已经授权的真实入口

在调用前确认模型版本、工具权限和上下文，把 adapters 换成自己的答题函数并使用 operator-capture。回调收到 caseId、caseVersion、rubricVersion 和 prompt，只把原题交给 Agent，返回原始文本。调用 collectCandidate 会逐题执行回调，可能产生费用。若已有保存文件，直接运行最后两条命令即可重新统计，不要再次调用回调。每次执行请采用独立目录。原答文件留在本地。

- 回调抛错按失败保留，待处理、失败和缺答都计入计划分母。输出包含各组严格通过率、各题判定和每对的单方通过、双方通过、双方均未通过及未配对数。双方均未通过包含触发禁用规则的回答，逐题仍保留 blocked。
- `strictRate` 是通过数除以计划题数；`observedPassRate` 是通过数除以实际取得确定性判定的回答数，触发规则红线的回答也算在分母里；仅取得 LLM-only 原答、仍未语义评审时不算已评分。如果五题里只取到两份回答，其中一份通过，两个比率分别为 1/5 和 1/2；没有已评分回答时后者为 null，不是 0%。`execution` 分列 completed、failed、pending、missing，不把未出答解释成模型答错。
- 每组只允许一份已绑定的答复文件。不同冻结计划、不同数据类别和重复候选会被拒绝。采集摘要将候选编号、计划、数据类别和答复文件绑定在一起。它只验证一致性，无法验证实际执行者、模型或调用费用。时间、用量和授权证明请另存。
- 该入口复用独立版 runEvaluation 和 evaluate，适合普通题库。财务 30 题试验有专门的三字段判据，查看[实测横评](studies.md)时按其原始判据解释。
