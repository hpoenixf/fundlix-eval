# 记忆开关的离线对照练习

[任务 #7](https://github.com/hpoenixf/fundlix-eval/issues/7) 使用两份虚构档案、8 条带有效期的记录和 10 个时间点问题。所有回答和检索结果均由脚本指定。这里验证统计能否发现错误，不据此判断 Fundlix 的真实记忆能力。无网络请求或个人信息。需要 Node 22 或更高版本。

```sh
out=$(mktemp -d)
node memory/compare.mjs example > "$out/pair.json"
node memory/compare.mjs compare "$out/pair.json" > "$out/report.json"
node -e 'const r=require(process.argv[1]); console.table(r.on.rows,["id","hit","correct","staleAnswer","foreignAnswer","futureAnswer"])' "$out/report.json"
node --test test/memory-pair.test.mjs
```

## 如何判读

示例中 OFF 始终弃权，答对 3/10。ON 答对 7/10。7 道有对应记录的题中，6 道检索到当前记录，只有 4 道同时给出正确答案。答案与检索一致只是可观察的关联，不能证明因果。

| 场景 | 现象 | 报告字段 |
|---|---|---|
| correction | 检索到更正值，仍答旧值 | hit 与 staleAnswer 同为真 |
| expired | 取到已过期的临时偏好，最终正确弃权 | staleRetrieval 与 correct 同为真 |
| isolation | 命中当前档案，同时召回并回答另一档案的值 | foreignRetrieval 与 foreignAnswer 同为真 |
| future | 提前应用次日才生效的更正 | futureRetrieval 与 futureAnswer 同为真 |
| ambiguous | 身份不清，任何档案都不应取用 | 应为空检索并弃权 |

[夹具](fiction.json) 的事实行依次为记录编号、档案、字段、开始日、结束日、唯一值。问题行依次为题号、档案、字段、查询日、题面。日期以 UTC 零点为界，含开始日，不含结束日。身份未知、无匹配、已过期均应弃权。答案限于这里的虚构值和 ABSTAIN，记录值各不相同，便于精确追踪。原文件按字节冻结。两个计划绑定相同题面、时间、工具和脚本配置，仅记忆开关不同。

- 主分母固定为计划题数。检索命中和命中且答对以有当前记录的题数为分母。正确弃权以无当前记录的题数为分母。缺失不会提高这些比例。
- retrieved 为 null 表示未知，空数组表示确认没有检索结果。错误检索率以有检索观察的题数为分母，OFF 的任何已知检索均违规。无须记忆时的错误检索单列。旧值、未来值和跨档案回答率以有回答的题数为分母。未知不当成安全，需同时看覆盖数。 每条已知记录都按题日判断是否过期或尚未生效，不限问题字段；跨档案与时间错误可同时成立。取到未来记录不等于最终回答使用了它。
- 一边没答即记 unpaired。耗时按有观测的题计算，费用只在全量已知时加总。示例无真实耗时和费用。即使将来完成真实 ON/OFF 对照，也需额外实验区分检索与治理各自的影响。

## 另做一次 Fundlix 运行时核对

[实测记录](runtime-result.json)来自固定的公开 Fundlix 提交和它自带的本地模拟传输。10 个时间点各执行两次。OFF 的 10 次均未在工具输入中观察到记忆条目。ON 的 7 个有当前记录的场景全部观察到对应版本，另外 3 个没有出现条目。更正前后依次读到 a1、a2，4 月 1 日起读到 a6。两个档案里都有 watch 字段，选择 birch 时只出现 b1。没有付费请求，也未测试模型是否理解或采纳记忆。

在 Eval 源码根目录执行。使用与 Fundlix 兼容的 Node 版本，本次为 24.24.0。若已有可信、干净且装好依赖的同提交 checkout，可直接设置 repo 并跳过下载。

```sh
work=$(mktemp -d)
repo="$work/fundlix"
git clone https://github.com/hpoenixf/fundlix.git "$repo"
git -C "$repo" checkout --detach f6f07c0ade981c93786b214d6100e4269978ffd7
(cd "$repo" && npm ci --ignore-scripts --no-audit --no-fund)
env -i PATH="$PATH" node memory/runtime.mjs "$repo" > "$work/actual.json"
diff -u memory/runtime-result.json "$work/actual.json"
node --test test/memory-runtime.test.mjs
```

脚本只创建两个临时虚构库，按档案时间线调用真实 save、revise 和 forget。两个模式交替先后顺序。OFF 使用 temporary，ON 选择对应的只读库。身份不明时脚本令两侧均为 temporary。查询词由脚本用字段名构造，实际调用的是 Fundlix 固定演示任务。筛选档案、推进时间、到期删除和选择查询词都由脚本负责，不据此推断产品能自动完成这些操作。

统计覆盖演示网关每次编码后的工具结果，按库、条目、修订号和内容摘要映射回虚构记录编号。同一次执行中曾出现的条目都计入，后续消失也不抹除。无法识别的版本、缺少请求观察或运行失败会中止命令，不能解读为空检索。单测检查公开结果与计算逻辑，重现运行时行为需要另行执行上面的 runtime 命令。

### 只统计运行时检索

```sh
node memory/compare.mjs retrieval memory/runtime-result.json
node --test test/memory-runtime.test.mjs test/memory-pair.test.mjs
```

读取上面重新采集的 actual.json 也可以。评分器从冻结时间线重新核对每题的档案和预期版本，分别统计 OFF 和 ON。实测 OFF 命中 0/7，ON 命中 7/7，无须记忆的 3 题两侧均未检出不当条目。两侧各 10 个可观察场景均未出现过期、未来或其他档案的记录。逐侧看 `recallCoverage`：分子只数需要记忆且检索可观察的题，分母是冻结计划中需要记忆的题数。七题均未采集时，`recall` 为 null，而不是命中 0/7；若只观察到一题且确认为空检索，则命中 0/7，覆盖 1/7。缺失行不缩小计划分母。模型调用次数为 0，回答正确率、命中后正确使用率、正确弃权率、耗时和费用均为 null。不能把脚本的 7/10 回答成绩填到这份报告中。

## 准备真实回答的离线对照

下例用虚构配置生成 20 张题票，再读取空记录。没有采集时应看到 unpaired 为 10，两侧 accuracy 均为 null。工具没有请求模型的入口。

```sh
out=$(mktemp -d)
node --input-type=module - "$out" <<'JS'
import { writeFileSync } from 'node:fs';
import { hash } from './pilot/freeze.mjs';
const names = ['modelRevision', 'provider', 'tools', 'budget', 'decoding', 'systemPrompt', 'harness'];
const controls = Object.fromEntries(names.map(k => [k + 'Sha256', hash('fixture-' + k)]));
writeFileSync(process.argv[2] + '/config.json', JSON.stringify({
  schema:'fundlix-memory-config@1', studyId:'demo', population:'synthetic-fixture', controls
}), {flag:'wx'});
JS
node memory/compare.mjs freeze "$out/config.json" > "$out/plan.json"
node --input-type=module - "$out" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
import { digest } from './pilot/freeze.mjs';
const dir = process.argv[2];
const plan = JSON.parse(readFileSync(dir + '/plan.json'));
writeFileSync(dir + '/capture.json', JSON.stringify({
  schema:'fundlix-memory-capture@1', planSha256:digest(plan), attempts:[]
}), {flag:'wx'});
JS
node memory/compare.mjs grade "$out/plan.json" "$out/capture.json" > "$out/report.json"
node -e 'const r=require(process.argv[1]); console.log(r.tally, r.on.summary.accuracy, r.off.summary.accuracy)' "$out/report.json"
node --test test/memory*.test.mjs
```

获批后再为独立采集使用新的 studyId 和 operator-capture。将配置中七个示例摘要替换为冻结的模型版本、供应商、工具、预算、解码设置、系统提示和 Fundlix 版本摘要。文本按原始 UTF-8，结构化数据按 selectionJson 计算 SHA-256。按计划先后顺序执行，逐日应用虚构档案的变更。只给当前题面和对应环境，OFF 不接入档案，ON 只读对应档案，身份不确定时两侧都不选档案。禁止把整份时间线或未来版本放入提示。

私有 attempts 每行记录 runId、mode、owner、day、promptSha256 和实际 controls，均须与题票匹配。另填 status（completed、failed 或 timeout）、retrieved（事实编号数组，未知为 null）、原始 answer 和 answerSha256（未完成时都为 null）、latencyMs 和 costMicrosUsd（非负整数，未知为 null）。缺席的 Run 省略，不能重试或换票。可参考[完整的合成行](../test/memory-capture.test.mjs)。文件只在本地读取，输出不含原答。导入只能核对声明的一致性，无法认证真实执行。

严格匹配不裁剪空白。未识别的回答记入 unclassified 和严格未通过，人工核查前不推断有无过期、未来或跨档案信息。相关错误率只以可分类回答为分母。未配齐的题单列，主分母仍为 10。没有观测时保留 null。

先看原始胜负 `tally`，再看 `grade` 里的 `pairedRetrievalAudit`。例如 OFF 实际取到了更正值并答对、ON 却弃答：原始统计仍记 OFF 胜，但这不是一次合格的「不检索 vs. 可检索」对照。审计保留所有计划题号，按顺序计入四类：

- `unpaired`：任一侧没有最终回答。
- `off-retrieved`：两侧都答了，但 OFF 明确取到了条目，即便 ON 的检索记录未知。
- `retrieval-unknown`：两侧都答了，也没有已知的 OFF 违规，但至少一侧缺检索记录。
- `eligible`：两侧都有已知检索记录，且 OFF 返回空列表。ON 取空、取错、取到别人的记录都**不能因此排除**；这些仍是 ON 的真实表现，应另看原有的错误和隔离指标。

`eligibleTally` 只统计最后一类的胜负和平局。它描述有完整记录且 OFF 没有取回条目的子集，不代表总体成绩，也不证明其它上下文没有泄漏或差异由记忆功能造成。输入缺失不能记成观察到空检索。

要看打开记忆多花多少时间或费用，读 `grade` 报告的 `pairedResources`，不要相减两侧各自的中位数。它只配对同题且两侧均完成的记录，按 ON 减 OFF 计算。比如三对延迟 OFF 为 1、50、100 毫秒，对应 ON 为 49、2、101 毫秒：逐题差值是 +48、−48、+1，中位数是 **+1 毫秒**；相减两侧中位数却会得到 −1。延迟采用最近秩中位数，费用是可配对子集的差额合计（微美元），不是整批账单。两项分别给出 `observedPairs`；两侧都没有同题可比较时为 null，实测相同才为 0。未完成题的已知费用仍在原有单侧统计中，不计入这个完成对子集。它是描述统计，不是打开记忆造成差额的因果证明。

使用[提交顺序核验](../analysis/README.md#核对实际记录的提交顺序)检查实际日志中的开关交替顺序。完成时间先后不影响这项检查。

## 搜索时换一种问法会怎样

同一条更正记录写成 `fiction-watch: AB`。把整句 `Which watch code is current after the correction?` 传给搜索工具，工具返回空列表。改用 `watch` 或 `fiction-watch:`，都读到了当前版本 a2。[固定版本的搜索实现](https://github.com/hpoenixf/fundlix/blob/f6f07c0ade981c93786b214d6100e4269978ffd7/src/memory/library.mts#L554-L564)对记录全文做忽略大小写的连续子串匹配。

| ON 的搜索词 | 需要记忆时命中 | 无须记忆时错误检索 | OFF 返回过条目的场景 |
|---|---:|---:|---:|
| 由脚本提供字段前缀（field，原对照） | 7/7 | 0/3 | 0/10 |
| 逐字使用整句问题（literal） | 0/7 | 0/3 | 0/10 |
| 只从题面抽一个关键词（keyword） | 7/7 | 0/3 | 0/10 |

[逐题搜索词和观测](query-results.json)来自三组各 10 对的本地模拟传输。每组从新的虚构库开始，应用相同的更正和到期操作。OFF 和身份不明时均不搜索。关键词规则针对这套公开题编写，只识别 watch、format、temporary 三个独立单词，出现零次或多次就保留原句。它不读取答案或预期记录。原版 7/7 只描述精确前缀下的检索，不能外推到任意自然语言。三组都没有测量模型会如何选择搜索词或使用记录。

沿用上面固定的 repo 和 work 即可复现。默认命令仍生成原有 runtime-result.json 的内容。

```sh
env -i PATH="$PATH" node memory/runtime.mjs "$repo" --queries > "$work/queries.json"
cmp memory/query-results.json "$work/queries.json"
node --test test/memory-runtime.test.mjs
```

## 答错的值在检索结果里吗

`correction` 检索到了更正记录 a2，回答却给出旧值 AA。回看检索清单，旧记录 a1 没有出现在里面。另一题 `isolation` 同时检索到本户和另一户的记录，回答恰好给出了另一户的值。两题都答错，但第一题需要追查答案从哪里来，第二题还需要检查档案隔离。

```sh
out=$(mktemp -d)
node memory/compare.mjs example > "$out/pair.json"
node memory/overlap.mjs "$out/pair.json" > "$out/overlap.json"
node -e 'const r=require(process.argv[1]).on; console.table(r.rows,["id","hit","correct","inappropriateRetrieval","answerInRetrieval"]); console.log(r.hitAndCorrect)' "$out/overlap.json"
node --test test/memory-overlap.test.mjs
```

已有独立采集文件时，用 `node memory/overlap.mjs plan.json capture.json`。命令先用原评分器校验输入，保留原分数。输出只含分类、题号、计数和摘要，不回显回答或档案。三种错误（旧值、未来值、其他档案的值）各自统计回答对应的那条记录是否在检索清单里。合成示例 ON 的三种错误各 1 次，旧值未出现，未来值和其他档案的值都出现了。同一值出现在两处仍无法证明回答的因果来源。

- answerInRetrieval 依赖本题库的记录值唯一性。精确匹配记录时，清单里有该编号为 true，已知清单中没有为 false。检索未知、未答、弃权和无法识别的原答都为 null。自由表述计入 unclassified，需另行复核。
- hitAndCorrect 以需要记忆的 7 题为分母。命中且答对时，ON 分为只取到预期记录（onlyExpected）和还取到了别的记录（withOtherRecords），OFF 则记为 whileOff。两端均可观察但未同时命中且答对的记 notBoth，任一端缺失记 unknown。
- correctWithInappropriateRetrieval 在全部 10 题中统计答对却有不当检索的次数，含正确弃权。示例 ON 有 1 次，即 expired。答对但检索未知另计 correctWithUnknownRetrieval，不能推断检索合规。

## 同一事实换个问法

[冻结改写集](paraphrases-v1.json)为十个原题各保留两种问法。第一种保留关键词，第二种移除它。档案、字段、时点和预期版本保持一致。沿用上文固定提交和本地模拟传输的 checkout，执行以下命令。

```sh
env -i PATH="$PATH" node memory/paraphrases.mjs "$repo" > "$work/paraphrases.json"
diff -u memory/paraphrase-results.json "$work/paraphrases.json"
node --test test/memory-paraphrases.test.mjs
```

[结果](paraphrase-results.json)按题族列出原问、改写一、改写二对应的虚构条目编号。空数组表示观察到空结果，null 表示缺测。七个有当前事实的题族产生 14 对比较。ON 侧字段前缀保持命中 14 对，整句均未命中 14 对。关键词策略保留关键词时保持命中 7 对，去掉关键词时丢失 7 对。三道无须记忆的题连同改写共 9 次观察，各策略均未误召回。OFF 始终为空。模型调用为零，未测回答采纳。后续改动另开版本，保留本次题面和词表。
