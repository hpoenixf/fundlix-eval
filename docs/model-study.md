# 用 Fundlix CLI 逐题采集和评分

[已有横评数据](../pilot/results/MODELS.md)可以直接离线查看。以下为复现实验的源码命令，适用于 Node 24 及以上和 Git。无需 npm 全局安装。只使用公开虚构题，采集目录会含原答和本地项目数据，请置于仓库外并限制访问。

## 先冻结

从 Eval 仓库根目录执行。示例明确选择 Terra 和 Luna，每款各 30 题。只测一款时可去掉另一款。仅当命令行显式包含 astra 时才准备该型号。不要把已授权的凭据提供给未经审阅的代码。

```sh
umask 077
work=$(mktemp -d)
repo="$work/fundlix"
state="$work/study"
commit=f6f07c0ade981c93786b214d6100e4269978ffd7
git clone https://github.com/hpoenixf/fundlix.git "$repo"
git -C "$repo" checkout --detach "$commit"
(cd "$repo" && npm ci --ignore-scripts --no-audit --no-fund)
node integrations/study.mjs preview "$state" "$repo" "$commit" terra luna
node integrations/study.mjs freeze "$state" "$repo" "$commit" terra luna > "$work/lock.json"
pin=$(node -p 'require(process.argv[1]).studySha256' "$work/lock.json")
node integrations/study.mjs status "$state" "$pin"
printf 'work=%s\n' "$work"
```

保留工作目录与单独的 lock.json。每次 freeze 创建独立试验，不能覆盖原目录。它在无模型凭据的子进程中初始化 Project，绑定同一 Fundlix 提交、实际项目默认值、模型列表、题面、资料、判据、Run 和顺序。两模型逐题交换顺序，三模型轮换六种排列。服务端默认推理策略可能不同。没有额外设置推理档位、输出上限或执行时限。

## 真实采集会产生费用

下列命令仅在已有授权、已安全配置 ETF_OPENAI_API_KEY 的操作者环境执行。不要把密钥写入参数、题目或仓库。--live 表示同意向已选模型提交这些虚构题，并承担费用。只有 work 子进程接收该环境变量。项目初始化、提交、读回、统计和恢复都不需要把密钥传给 Fundlix。

```sh
node integrations/study.mjs first "$state" "$pin" "$repo" --live
node integrations/study.mjs status "$state" "$pin"
```

first 为每个已选模型执行第 1 题。先核对输出。需要逐份推进时使用 next，批量完成其余位置时使用 rest。rest 只要求首题已占位，不依赖得分。已占位的 Run 不再发送。每份原答立即通过原生报告适配器校验并评分，逐题事件写到标准错误，汇总 JSON 写到标准输出。

```sh
node integrations/study.mjs next "$state" "$pin" "$repo" --live
node integrations/study.mjs rest "$state" "$pin" "$repo" --live
```

## 中断与核验

关闭原操作者后再恢复。同一目录使用一个操作者；CLI 和私有 GUI 共享状态目录旁的独占写者标记，查看不占写锁。正常退出及 SIGINT/SIGTERM 释放写锁，并停止本地主进程正在等待的 native 子进程；远端发送与计费仍可能未知，只能恢复原 Run。若整个进程被强制停止而遗留标记，宿主监督器必须确认原写者及后代均已停止后，只解除空写者标记，保留全部原始文件。已占位但未确认提交的条目保留，不自动重试。若进程在写完占位文件后、保存清单前退出，该题计入 pending，其他题照常可查。若已有提交或执行记录却缺清单，按证据不一致处理。写入中断可能留下 .writing- 临时目录，其中也可能包含敏感内容。work 开始前已有记号，之后即使执行结果未知也只允许读取同一 Run 的 report。recover 不会运行 work，恢复得到的原答没有可信的完整延迟，保留 null。对仍在执行的 Run 可以稍后再次只读恢复。遇到型号、Run 或原答校验冲突，先检查原始证据，不替换或删除标记。无法确认的费用保留未知。

```sh
node integrations/study.mjs recover "$state" "$pin" "$repo"
node integrations/study.mjs status "$state" "$pin"
node integrations/study.mjs report "$state" "$pin" terra > "$work/terra.json"
node integrations/study.mjs pair "$state" "$pin" terra luna > "$work/pair.json"
node --test test/study.test.mjs
```

status、inspect、report 和 pair 仅读取本地文件。submitted 计 CLI 确认提交的任务，不推断远端调用成功或扣费。retrieved 计已核验原答，passed 计严格合格。pending 表示尚无最终评分快照。observedRequests 仅计带已核验同次响应诊断的记录。所有计划题保留在分母。若一组没有可核实的诊断，可能无法进行同条件配对，请分别读取单组报告并保留未知项。

如果中断时已有原始报告但还没有分数，recover 会重新读取同一 Run，按统一序列化后的字节核对报告。遇到 READBACK_CHANGED 立即停止，保留本地文件供核查。若仅有某份报告暂时读不到，recover 会继续处理其他待取回的 Run，最后以 READBACK_UNAVAILABLE 退出（退出码 2）。用 status 查看已保存进度，稍后可再次 recover。已经评分的题不会重新请求报告。

状态目录和独立锁定摘要用于检测本地内容漂移。操作者必须信任所执行的整个 checkout、工作目录、依赖及本机环境。哈希不能证明远端推理发生，也无法抵御能同时重写全部证据及锁定摘要的操作者。采集命令不发布原答、不执行 Judge、不修改十题候选流程或包接口。

## 只读查看已有 Study 的运行进度

`node integrations/study.mjs inspect "$state" "$pin"` 复用原状态、原始报告适配器、原评分及对照规则，在无 Key 时读取同一试验的各款模型数、原 Run ID、逐题状态、判定与证据摘要。没有原始报告的已占位槽保持未知；此命令不恢复、不提交、不运行、不写入任何文件。配对缺乏可比观测时标记不可比较，保留独立每组计数。

[私有工作台](../workbench/operator/README.md) 可由既有宿主登记此目录与锁定摘要，使用同一投影读取。若该宿主具备已授权的预算与监督服务，还可登记模型角色和 checkout，预检、冻结、推进和只取回原答。所有操作仍走同一个 Study main，不增第二个执行器。私有 Study 不进公开比较页；投影不含原答和密钥。

## 把自己的两组分数并排查看

用同一份试验目录和锁定摘要，按希望的显示顺序写两个已冻结的型号。以下命令复用 pair 的只读核验，不启动作答。无需提供 Key。

```sh
umask 077
node analysis/local-view.mjs "$state" "$pin" terra luna > "$work/local.html"
```

命令成功后在浏览器打开 local.html。每组保留 30 个位置。页面显示两组都有分数的题数、分歧、弃权、未评分和已知耗时。缺失项中可能含等待取回的任务，详细提交情况用 status 核对。若两组缺乏可比的观测，沿用 pair 的错误提示。恢复后需重新生成页面。

本地快照只内嵌指定两组的判分字段、公开题目标签和摘要，不含私有原答、Run ID 或路径。逐题表现仍可能敏感，请自行控制文件访问。它与[已公开的横评](studies.md)分开呈现。

## Claude、GPT、DeepSeek 的独立对照计划（#6）

[现有 90 份原答](../pilot/results/MODELS.md)全部来自 OpenAI。固定提交 f6f07c0 的 text-only-comparison@1 使用 openai-direct。该配置接受 gpt-6-luna，直接换成 deepseek-v4.1-flash 会触发 PROJECT_OPENAI_RESPONSES_CONFIG。另一个网关中出现 DeepSeek 也不能证明协议和预算一致。当前没有获批的三方同协议采集记录。以下命令只准备新试验并读取文件，历史 GPT 结果不移入新分母。

先用虚构配置演练三方均未采集的情形。使用 Node 22 或以上，在仓库根目录执行。

```sh
out=$(mktemp -d)
node --input-type=module - "$out" <<'JS'
import { writeFileSync } from 'node:fs';
import { hash } from './pilot/freeze.mjs';
const config = {
  schema: 'fundlix-route-config@1', studyId: 'fiction-01', population: 'synthetic-fixture',
  controls: {
    harnessSha256: hash('fixture'), systemPromptSha256: hash('same instructions'),
    toolsSha256: hash('none'), decodingSha256: hash('same reasoning'),
    limitsSha256: hash('same time and token limits')
  },
  routes: { claude: null, gpt: {provider:'fake', revision:'gpt-test'}, deepseek: null }
};
writeFileSync(process.argv[2] + '/config.json', JSON.stringify(config), {flag:'wx'});
JS
node analysis/routes.mjs freeze "$out/config.json" > "$out/plan.json"
node --input-type=module - "$out" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
import { digest } from './pilot/freeze.mjs';
const dir = process.argv[2];
const plan = JSON.parse(readFileSync(dir + '/plan.json'));
writeFileSync(dir + '/captures.json', JSON.stringify({
  schema: 'fundlix-route-evidence@1', planSha256: digest(plan),
  evidence: {claude:null, gpt:null, deepseek:null}
}), {flag:'wx'});
JS
node analysis/routes.mjs compare "$out/plan.json" "$out/captures.json" > "$out/comparison.json"
node --test test/routes.test.mjs test/model-pilot.test.mjs
```

30 道题共 90 个位置，六种先后顺序各五次。NO_ROUTE 表示没有登记可用版本，NO_CAPTURE 表示已有题票但没有证据。两者均保留 30 个缺失位置，准确率为 null。即使已经写入了配置摘要，若尝试列表仍是空的，也不算采集：不会生成该路的成绩或涉及它的配对统计。一次超时则算一次尝试，保留实测耗时和已知费用，但不据此给出答题准确率。演练不会发出请求。

正式采集需先取得独立授权。给新试验分配唯一 studyId，使用 operator-capture 和经核实的具体供应商、版本，固定同一 Fundlix 构建、系统提示、工具、推理设置和限额的摘要。按 order 交替采集，按 plans 中各自的 Run 绑定[原始证据](../pilot/README.md)，在 evidence 下分别保存完整的 fundlix-pilot-evidence@1。供应商和版本用登记字符串的原始 UTF-8 摘要。缺失任务不重试。只接受实际观测齐全且与计划一致的对照。设置不同、无法核对或发生回退时保留原始记录，单列不可比原因，不能改写观测来通过校验。顺序、实际预算执行和供应商身份需要另行核实。不要提交原答和私有配置。

保留独立的提交日志后，可用 [analysis/order.mjs](../analysis/README.md#核对实际记录的提交顺序) 核对跨供应商先后顺序、重复提交和缺口。

### 某一路无法比较时

严格的 `compare` 遇到模型或设置不符会停止。保留原文件，使用同一份计划和采集记录运行诊断。

```sh
node analysis/routes.mjs diagnose "$out/plan.json" "$out/captures.json" > "$out/diagnostics.json"
node -e 'const d=require(process.argv[1]); for(const [name,r] of Object.entries(d.reports)) console.log(name,r.status,r.missing,r.mismatched,r.unknown)' "$out/diagnostics.json"
node --test test/routes.test.mjs
```

例如，若 Claude 有一次超时的预算与登记值不同，诊断报告把 Claude 标为 INCOMPARABLE，保留尝试数、超时、缺失、延迟和已观测费用，原答与质量分不进入该路输出。涉及它的两组配对各有 30 个位置无法比较，stats 为 null。GPT 和 DeepSeek 在其余条件相符时仍按原始 30 题配对，不补跑。只有观测缺失时标为 UNVERIFIED。mismatched 和 unknown 可同时有值。没有任何尝试的路线记 NO_CAPTURE，未配置的记 NO_ROUTE。

两种命令都要求计划、题票、Run 和原答摘要一致。记录重复、混入计划外任务、摘要不符或缺少必需字段都会拒绝整批。诊断只解释可比性，不能用于发布审批。

### 记录逐次使用的构建和运行上限

旧版 fundlix-route-evidence@1 在计划里登记了 harnessSha256 和 limitsSha256，未逐次记录。诊断输出在 declaredOnly 中列出这两项。保留旧文件，不能把计划值抄作观测。

新采集可用 fundlix-route-evidence@2。沿用同一份冻结计划和 evidence 对象，在顶层新增 runtime 数组。每个已尝试的 Run 都需要一行，包括失败和超时。未尝试的题不填。按 Run ID 绑定，数组顺序不代表提交顺序。

```json
{
  "runId": "<原始题票中的 Run ID>",
  "harnessSha256": "<实际使用的运行器构建摘要>",
  "limitsSha256": null,
  "unknownReason": "not-recorded"
}
```

按冻结配置相同的序列化方法，分别计算实际运行器版本和生效的预算限制摘要。两项齐全时 unknownReason 为 null，有空值时填 unavailable 或 not-recorded。runtimeUnknownReasons 列出逐次记录的缺失原因，unknownReason 单列原有模型观测的缺失原因。每次配置相符只能证明提交的记录相互一致，实际执行和支付金额仍需独立证据。

### Inspect what differs at each question

```sh
node analysis/routes.mjs differences "$out/plan.json" "$out/captures.json" > "$out/differences.json"
node --test test/route-differences.test.mjs
```

The command works on a source checkout and uses the same validated captures
and pair totals as `diagnose`. It does not run a model or change the grade.
Every pair has 30 positions in frozen order. Each position identifies the case
and group and lists the two execution states and strict verdicts separately
from the value, basis/reasoning, and citation check flags.

`differences.value`, `basis` and `references` are true when flags differ,
false when assessed flags agree (even if both are wrong), and null if either
flag is unassessed or the pair is not comparable. `unpaired` covers missing
or incomplete evidence; `incomparable` marks a mismatched or unverified
route. A route planned but not captured is not the same as a route that
was never configured. Existing denominator and disclosure rules still apply.

The synthetic regression uses two routes with 20/30 each: 10 left wins, 10
right wins and 10 joint passes. For `sales`, both value and citations pass;
only basis differs. The report does not expose the original answer, prompt,
credentials, per-attempt telemetry or local file paths. Equal field flags
do not establish semantic equivalence.

### Read existing usage without dispatching another answer

`node integrations/study.mjs budget-preview STATE STUDY_SHA256 PRICE_POLICY_FILE` prices only independently bound usage in completed original captures. It reads the exact existing Study directory and pin, reuses the same Study reconciliation (including score and usage hash checks), does not write a marker or invoke a provider, and reports a separate unknown count for work without valid token evidence. A missing estimate is `null`, never a zero-price observation. The estimate includes the exact pricing file SHA-256 and each model's reviewed source digest. The observed sum is for this entire frozen study, not today's account bill. It is explicitly **not execution admission**.

The host supplies a versioned JSON tariff and daily policy; no model name, fee, provider credential or account budget is discovered by this command. The schema is `fundlix-eval-ordinary-budget@1` with integer microdollar fields `ordinaryPlanMicrosUsd`, `totalCapMicrosUsd`, `releaseReservedMicrosUsd` and `tariffs`. Each tariff contains an exact model route, a reviewed source digest (`sourceSha256`), `shortMaxInputTokens`, and `short`/`long` pairs of `inputMicrosPerMillion`, `outputMicrosPerMillion`. Rates must conservatively cover the actually authorized service's premiums, use full uncached rate and price all output tokens. Example fixture (not current provider pricing or account settings):

```json
{"schema":"fundlix-eval-ordinary-budget@1","ordinaryPlanMicrosUsd":3000000,"totalCapMicrosUsd":5000000,"releaseReservedMicrosUsd":2000000,"tariffs":[{"model":"fixture/model","sourceSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","shortMaxInputTokens":1000,"short":{"inputMicrosPerMillion":1000000,"outputMicrosPerMillion":2000000},"long":{"inputMicrosPerMillion":2000000,"outputMicrosPerMillion":3000000}}]}
```

An execution supervisor may reuse the deterministic arithmetic in `src/ordinary-budget.mjs` only with independently confirmed current ordinary and release exposure, bounded native wire parameters and an immutable reviewed digest. A maximum question count or average historical spend is not a bound. The historical `text-only-comparison@1` route can omit output limits; it cannot be assumed affordable. Unknown exposure or an unbounded route must not admit paid work; retaining release's reserved allowance is mandatory. The same projection is carried by `inspect STATE STUDY_SHA256 --budget-policy PRICE_POLICY_FILE` and the private GUI, only for an already enrolled host price file. This change does **not** configure those services, grant live execution, add a second ledger, or turn an estimate into billed cost.

`node integrations/study.mjs evidence STATE STUDY_SHA256 ROLE CASE_ID` explicitly reads one verified original question/answer, its original capture digest and deterministic verdict/field-level flags, using the existing immutable slot/score verification. Unknown work, wrong scope, altered score/report or missing original must fail; this is not a retry. Output is private raw text, never a default public export.

### Explicitly bounded preparation for a new Study

New ordinary text-only studies can freeze a single-response profile rather than the historical unbounded profile. An example host-owned profile file:

```json
{"schema":"fundlix-study-single-response@1","maxOutputTokens":1024}
```

```sh
node integrations/study.mjs preview STATE CHECKOUT COMMIT terra luna --request-profile PROFILE_FILE
node integrations/study.mjs freeze STATE CHECKOUT COMMIT terra luna --request-profile PROFILE_FILE
```

The profile limits the **existing native project** to one model request/round per task and its approved output cap (256–32768); the freeze readback must prove these stored limits, and the exact profile participates in the new immutable `fundlix-study@2` identity. Old `@1` studies, default invocation, question ordering and historic scoring remain unchanged. Operator preview/freeze and CLI share the same code and checks. Changing the profile after preview requires a new preview; no implicit replacement.

This is the first bounded preparation seam, not a dollar reservation. The price policy still needs independently qualified input-token bounds, tariffs matching the actual account, shared ordinary and release exposure and a durable reservation in the original run ledger. Without a configured, independently qualified managed host admission, standalone `@2` explicitly refuses `first/next/rest --live` before reserving or dispatching a slot, including from the GUI; no amount is assumed from request count or average past usage. No-key freeze, inspect and ordinary source verification remain available.

### Shared managed ordinary reservation (host composition, not account activation)

The **existing** Study Run is the amount ledger. A managed host uses one dedicated, canonical `studyRoot` for **all** bounded ordinary Studies and its existing durable independent enrollment registry for their directory/pin pairs. The one shared lock is derived from that root, not chosen separately per CLI, browser or target. Missing physical directories or omitted original enrolled directories fail admission; keep original directories and their independent pins across upgrades. No detached spend DB, retry process or new native executor exists.

```js
import {main as study, sharedStudyReservation} from './integrations/study.mjs'
const reserveOrdinarySlot = sharedStudyReservation({
  studyRoot: existingOrdinaryRoot,
  registeredStudies: completeIndependentHostRegistry,
  pricePolicyFile: approvedPricingPolicy,
  dayOffsetMinutes: approvedBudgetCalendarOffset,
  confirmWireBound: qualifyActualPinnedNativeWire,
  verifiedExternalExposure: readIndependentBoundedExposure
})
// The already authorized managed CLI uses the same original function and
// reservation that the protected GUI's host installs:
await study(argv, emitReceipt, {signal, reserveOrdinarySlot})
// Existing ownerProbeOperator / operatorHandler also receives reserveOrdinarySlot,
// as well as its existing authenticated scope and budgeted submit supervisor.
```

The real host must independently prove the actual pinned route/model, maximum input tokens (not an assumed character ratio), configured maximum output tokens, one native request with no retries, applicable account pricing tier/premiums, and original enrollment completeness. `confirmWireBound` returns `{maxInputTokens,maxOutputTokens,maxRequests:1,wireLimitProofSha256}` only from that reviewed evidence. `verifiedExternalExposure({day,policySha256})` must independently return conservative `ordinaryOutsideRegistryMicrosUsd` including all committed external usage, actual committed `releaseExposureMicrosUsd`, the **enforced** future separate lane `releaseHardCapMicrosUsd`, and `sourceSha256`/ `releaseBoundProofSha256`. Unknown external exposure or unknown release hard ceiling is a rejection, not a zero dollar assumption. A present formal release *request count* limit is not proof of its currency ceiling. If outside work is not separately bounded or shares this allocation, do not admit ordinary requests.

Before native submit/work, while holding both the existing per-Study writer and shared root writer, reconcile all original managed slot markers, calculate the conservative amount, and atomically write the original `.reserved` marker with the frozen rate, proven wire limits, conservative exposure, external/registry/policy proof digests, admission figures and reservation time. The original score also binds this reservation and its verified usage. No separate charge marker or duplicate send. Unresolved usage holds its full amount across days, including original cancellation, interruption, readback-only recovery, and a scored answer with no verified usage. Verified original usage uses the frozen conservative tariff; if settlement crosses midnight, count it on both admission and settlement dates. Calendar changes require reconciliation. A native response beyond its claimed bound leaves the original rejection as a budget violation and prevents all new managed work until resolved. The official provider bill is distinct; this is conservative amount-admission accounting. Do not activate a real host without the actual evidence above.

The default standalone CLI command and arbitrary submit callback **still cannot** dispatch new bounded work. Once this managed reservation factory is installed, historical unbounded @1 Studies are read/recovery-only in that host and new unbounded preparation/live work is rejected; the managed host must not supply its actual key to an unconstrained legacy command. Only host-composed shared reservation authority, then the existing original native executor, can do so. The in-repository fixture proves original marker behavior, concurrent shared quota, unknown and settlement cases without any paid work.

The same ordinary host registry also supports explicitly enrolled semantic review workflow roots (`{kind:"review",directory,workflowSha256}`), alongside the existing Study entries. See [the Judge workflow and shared host entry](advisory-judge-pilot.md). Both use the original factory, physical root, shared writer, slot reservation and unknown/usage accounting. A registered phase loss or unverified budget does not become a refund. The development package exposes the single factory as `@fundlix/eval/ordinary`; this does not prove that a real host or paid credential has been enrolled.
