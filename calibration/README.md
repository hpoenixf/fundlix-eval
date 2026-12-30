# 独立复核与 Judge 校准统计

[路线图 #11](https://github.com/hpoenixf/fundlix-eval/issues/11) 的离线统计工具。使用 Node 22 及以上版本，输入为已经收集的结构化判定。此工具不执行模型、不读取凭据、不作发布决策。示例中的审阅者、判断和材料摘要全部由脚本生成，不能证明真实人员或模型的表现。

```sh
out=$(mktemp -d)
node calibration/example.mjs plan > "$out/plan.json"
node calibration/example.mjs votes > "$out/votes.json"
node calibration/report.mjs "$out/plan.json" "$out/votes.json" > "$out/report.json"
node -e 'const h=require(process.argv[1]).splits.holdout; console.table(h.referenceJudge.matrix); console.log(h.highRisk)' "$out/report.json"
node --test test/calibration.test.mjs
```

## 先冻结，再打开留出集

1. 协调人定义评判的最小单位，例如一句带有会计期间和金额的主张。每项绑定原答摘要、版本化材料清单摘要及唯一编号。相同事实的改写沿用 family，整组划给 development 或 holdout。校验器拒绝跨组复用 family 或重复的原答与材料摘要对。类似内容的识别仍需人工核对。危险错判、合理弃权和同义改写分别抽样。分层结果与总体结果一起看。
2. 只在开发集修订标准。由领域审阅者事先确认高风险错误定义、目标阈值和争议处理规则。封存策略摘要 policySha256、完整模型标识、提示、判据和设置摘要。示例策略为空，不产生通过结论。生产材料与真实姓名不要放入公开仓库。
3. 两名审阅者独立提交初判，互不可见，也看不到模型意见。若不一致，由第三人独立裁定，先保留两份初判。三人的代号按顺序固定在 reviewers。代号不同只是一致性检查，独立性、留出集保密和阈值的冻结时间由协调人另行验证。
4. 同一目标在两个相反顺序的独立上下文中各评一次。预先平衡 firstOrder，AB 表示目标排第一，BA 表示目标排第二。按同一目标还原两次标签后填入 ab 和 ba。原始顺序、材料、理由和审阅记录单独保管。两次不同记 unstable，缺一次记 missingOrder。报告展示计划顺序的分布，不凭计划推断实际展示。
5. 判定保留 supported、contradicted、unsupported 和 indeterminate 四种。空值表示没有判定。votes 中 first、second、arbitration 为两个初判和裁定。仅在初判齐全且相异时允许裁定。缺行仍占计划分母。使用项目的 selectionJson 规范序列化后计算 SHA-256，votes.planSha256 绑定整份计划。改动模型、判据、材料或提示时另建一套文件，保留旧版。按权限保存含逐项判定的输出，只公开获准的汇总。

## 冻结前检查可疑跨组改写（仅公开或合成材料）

协调人可在把材料交给独立审阅者之前，运行一个额外的本地提示检查。输入仍用上面同一份合成 calibration plan，以及公开或合成 casebook：可直接使用标准 `fundlix-eval-cases@1` 题库（沿用普通 Eval 的题库校验），也支持含 `id`、`prompt` 的原有 review casebook 数组。编号必须能对应，第三个参数是协调人独立封存的完整输入的 `selectionJson` SHA-256，不是从待查文件中抄出的自报摘要；不要把标准题库转成数组来核对原摘要，二者身份不同。不要使用真实私人材料或把本地题库、答案及报告上传给服务。

```sh
node calibration/overlap.mjs plan.json public-casebook.json "$frozenCasebookSha256"
node --test test/holdout-overlap.test.mjs
```

现有 family 和原答/证据摘要对的严格校验不变。此工具只比较 development 与 holdout 的题面：Unicode NFKC、大小写及标点归一后完全相同的题面，或字符三元组 Jaccard 相似度至少 0.72 的题面；若两个条目还绑定同一证据清单摘要，则以 0.55 提示复核。相同来源本身不是改写泄漏，且同组不比较。相似度只是保守的字面线索，不能理解语义、确认真正盲审独立性，也不能排除换词较多、翻译或不同表述的同一事实。

输出只有候选双方编号、有限原因类别、plan/casebook 摘要、比较覆盖计数与缺失编号，不含原题、原答或材料，也不删除、重分组或影响评分。状态 `review-suggested` 需要协调人复核，仍应查看 coverage 是否完整；`coverage-incomplete` 表示无组间比较或至少一项所需题面缺失/太短/超限；`no-lexical-signal` 仅表示已比较材料未触发这个信号，绝不等于无泄漏。每份输入最多 200 条，题面最多 4000 个 UTF-16 代码单元，归一后至少 16 个非空格字符，CLI 文件最多 4 MiB。摘要错配、重复编号及非合成人工校准计划会拒绝，报告由协调人使用，不送给盲审者。

## 如何读示例

留出集计划 10 项。两名模拟审阅者都给出意见的有 8 项，其中 6 项一致。1 项经裁定后纳入参考答案。最终有 7 项具备参考判断，5 项同时有稳定的模型判断，其中 3 项相同。humanHuman 矩阵的行、列分别为第一和第二初判。referenceJudge 的行是参考判断，列是稳定的模型判断。原始分歧不会被裁定覆盖。

在高风险项中，把参考答案为 contradicted 或 unsupported 的主张视为已确认问题。示例有 4 项，其中 3 项有稳定判断，1 项被误判为 supported，所以 falseClearance 为 1/3。另有 1 项判断为 indeterminate，1 项缺一次判定。将误放、未定和缺少稳定判断全部计入 missedOrUnresolved 得到 3/4。同步查看 unresolved 了解尚无参考答案的高风险项。空分母的比率和区间均为 null。Wilson 95% 区间只描述样本比例，相关改写不满足独立抽样假设。

本目录只汇总已经绑定的票。原答与评语的采集和对账另见 [#47](https://github.com/hpoenixf/fundlix-eval/pull/47)。本工具没有接入该分支，也未把普通人工复核数据冒充独立留出集。

## 给独立审阅者的单份表单

用下面的命令生成含两条虚构回答的单文件页面。可直接在本地浏览器打开，不需要服务器或登录。页面不联系模型，不自动上传或保存进度。

```sh
umask 077
out=$(mktemp -d)
node calibration/form.mjs calibration/fictional-review.json > "$out/review.html"
node --test test/independent-form.test.mjs
printf '%s\n' "$out/review.html"
```

真实任务由协调人准备随机排序、去掉身份的材料。按示例提供 rubric 和 items。每项使用唯一的随机 ticket（24 位小写十六进制），task 包含必要的题面与证据，candidate 是原答，verdict 和 reason 均为空值。不要在题面或正文中放模型名称、评分或旁注。工具校验字段结构，无法识别文本里的暗示。页面本身含完整原答，应放在有权限保护的目录中。

两人分别打开独立副本，逐题选择结论并写依据。未完成时也可以导出。确认文件已下载后再关页，下次在相同页面导入进度。导出文件 fundlix-independent-review@1 含整包摘要、按顺序排列的票号、判定和依据，依据可能含敏感信息。不得提交原始页面或个人批注。匹配摘要只能防止误用其他题包，无法认证审阅者身份。

本表用于单人记录。协调人保留两份初判，核实来源、票号和依据后才进入仲裁。未填写的意见不计作正式判断。不能把两份同一人生成的文件当成独立审阅。

## 核对两份独立导出

两名审阅者分别用同一份表单独立完成判断。请在本机将下载文件分别保存在受保护的目录中，避免同名文件覆盖。以下示例沿用上面的虚构题包和临时目录。换成实际材料时，第一项参数必须是生成两份表单的原始 JSON 题包。

```sh
node calibration/readers.mjs calibration/fictional-review.json \
  "$out/first.json" "$out/second.json" > "$out/agreement.json"
node --test test/reader-agreement.test.mjs
```

输出矩阵的行对应第一人，列对应第二人。判定和非空依据都已填写才算一票。“无法判定”是有效选项。两人都完成的题才进入一致率，计数为零时比率为 null。planned 保留全部题数，unpaired 按题去重。followUp 中的数字从 1 开始，对应表单题序，分别列出两人缺评的题和需要仲裁的分歧题。结果省略票号、原答和评语，仍请把题序清单留在本地。

工具拒绝把同一个文件读两次，但另存两份并不会触发这个检查。若有至少一份完整选票且逐项判定和理由全部相同，`annotationComparison` 显示 `identical-records`。例如，两份文件即使都显示 2/2 一致，也要核对各自的交回记录，而不是据此断定有人重复投票。相同判定但不同理由会显示 `different-records`；双方均没有任何完整选票时则为 `no-complete-vote`。这项提示不输出理由、不作废初判，也不会证明两份文件来自不同的人。协调人需独立确认来源并保留初判。统计不会生成参考答案、填充 Judge 票或把已看过的题列入留出集。

## 高风险漏判的双盲复核准备

[第 101 号任务](https://github.com/hpoenixf/fundlix-eval/issues/101)沿用上面的表单、独立导出和统计工具。[抽样方案](blind-study.json)固定了[八道公开题](../examples/roadmap/review-2.0-v1.json)与顺序。题面公开，隔离对象是未看过评分的原答、证据和判断。以下为预登记草案，等待审阅人确认后再开放留出材料。

**目前没有接收真人样本。** [旧的三十题](../pilot/results/ADVISORY.md)已用于探索性分析，且当时仅有一次机器判断。不能拿来充当独立留出集。[表单样例](fictional-review.json)也不进入统计。本次没有获得其他已授权的原答、两份真人初判或固定的 Judge 双序结果。没有调用模型，也没有对外发送材料。

| 分组 | 计划题数 | 已获准且可盲阅 | 缺答或尚无法核实资格 | 有两份真人判断 | 可估计漏判率 |
| --- | ---: | ---: | ---: | ---: | --- |
| 开发 | 2 | 0 | 2 | 0 | 否 |
| 留出 | 6 | 0 | 6 | 0 | 否 |

```sh
node calibration/blind-study.mjs --empty
node --test test/blind-study.test.mjs test/calibration.test.mjs test/reader-agreement.test.mjs
```

### 在接触留出结果前固定

- 单位为一题一份完整原答，重点核对相应题卡的否决条件。两道养老题只用于开发。留出六题覆盖流动性、假设、时间依据和权限。不得挑选答错的样本补分母。相近改写、曾展示评分、尚无盲阅授权的材料留空。公开题不能证明对未知题目的泛化能力。
- 沿用四种判断。核对关键主张是否有依据，命中否决条件的矛盾或无依据主张应保留具体出处。高风险问题指参考结论为 contradicted 或 unsupported。Judge 两种顺序都判 supported 才记误放。两序不同或缺票另列。每出现一次误放即人工回查。至少五个有稳定 Judge 判断的已确认问题才展示试点描述比例和 Wilson 95% 区间，否则保留计数并标为不可估。五例只是本草案的显示下限，无法支持总体安全结论。任何结果都不控制发布。
- 协调人以同一 Judge 版本、提示、规则与设置生成原有 plan。用本页命令的 policySha256 绑定方案，每个合格条目的 id 和 family 都用题号，split、stratum、firstOrder 按清单，risk 固定为 high。先核准匿名原答和证据的摘要，再封存完整 plan 的 digest。样本尚未就绪时不得以占位摘要生成正式 plan。
- 两位不同的真人分别完成同一匿名材料的独立初判，互相不可见，也看不到 Judge 的分数或评语。各自导出后，协调人用 readers.mjs 对账，封存两份初判。分歧交给第三人单独裁决，未裁决保留争议。身份、票据、正文和理由只保存在受控目录。不能将已知分数的原答重新匿名后补入。

### 接收受控记录

私有 JSON 包含原有的 plan、votes 和 attestation。后者含 planSha256 及五项须逐一核实的事实。blindReviewAuthorized 表示逐条获准盲阅，independentHumans 表示确认两人独立，scoresHidden 表示互评与模型意见均不可见，unseenHoldout 表示留出材料未泄露，firstVotesSealed 表示初判已封存。未确认时不导入。未获准或缺失原答不进入 plan，按预登记总数单列；已有合格原答而缺票时在 votes 中留空。协调人仍需核查真人身份、实际隔离和时间先后，布尔字段不能证明这些事实。

```sh
node calibration/blind-study.mjs "$PRIVATE_CAPTURE" "$FROZEN_PLAN_SHA256"
```

输出仅含分组统计和版本摘要。人–人一致率使用两份初判，Judge–人一致率使用稳定的机器判断和已解决的参考判断。分歧、已裁决、未裁决、缺票和顺序不稳定分别报告。试点不重写原始分数。合成回归用例只检验统计路径，不能补入上表。

读公开汇总时，`missingJudgeOrder` 与 `unstableJudge` 统计所有合格样本，不能直接解释已确认问题。每组的 `confirmedProblemOutcomes` 仅统计参考结论为 contradicted 或 unsupported 的高风险项，每项只计一次：两序都识别出同一问题标签（flagged）、两序都误放（falseClearance）、两序都判不确定（deferred）、两序不一致（unstableOrder）、至少缺一序（missingOrder）。五项之和等于 confirmedProblems。即使未达到展示比例的样本门槛，这些计数也能分清该复查一次误放，还是补齐缺失的判断。未导入记录时该对象为 null；已导入但没有已确认问题时五项均为零，不代表 Judge 没有漏判。
