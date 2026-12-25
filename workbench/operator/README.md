# 私有运行工作台 / Private operator workbench

此页不是静态报告，也不是新的模型执行器。它让经授权的操作者选择**服务器预先登记**的 Candidate 请求，冻结、启动、查看同一份原 Run 进度和评分。CLI 与页面调用同一个 `integrations/candidate.mjs`，使用同一台机器、同一 OS 用户、同一 `~/.fundlix-eval/<version>` 和原 attempt 标记。公开离线工作台保持无网络、没有这些运行入口。

## 给宿主的最小接入面

仅从经审核的源码检出、私有操作服务的**已授权路由**挂载，不把目录复制到公开静态服务器。Node 24+，不引入新依赖。宿主从已有配置读取：

- 任务 ID、短标题、原 Candidate 的 clean checkout 与 private PLAN_DIR；预先审核并记录 request.json 的 SHA-256。浏览器只选择登记的 ID，不能输入路径、命令、版本、模型或密钥。原请求仍由既有计划器核对，题数和通过阈值仍由原计划协议决定。
- **已有**操作者认证/权限检查。所有页面、资源、GET 和 POST 都先经宿主验证身份；`authorize(request,{operation,id})` 再限制登记范围和明确的 freeze/first/next/all。GET `dispatch` 能力表示该操作者可请求执行，不是已取得额外预算。将宿主已校验的实际同源 URL 传进 handler，仍须保留宿主自己的 CSRF 防护。
- **已有**执行准入/预算监督。只有配置 `submit` 并获授权才出现可用执行；否则冻结和原回执仍可用。执行准入按原 frozen SHA、action 与最多新增 attempts 计算既有共享预算（金额、日上限、release 专属预算），预留后才准许执行；它不能依据最大次数直接假定金额。运行配置由已审核的 Candidate host profile 决定，密钥不进浏览器。未接入金额账本时不要实现放行型 submit。

```js
import { operatorHandler } from './workbench/operator/handler.mjs';

const handle = operatorHandler({
  targets: enrolledTargets, // Candidate 或预先批准的 Study（见下方）
  authorize: existingHostAuthorization,
  submit: existingBudgetedSupervisor, // optional; no stand-alone paid fallback
  recordStudyPin: existingEnrollmentRegistry, // only if GUI may freeze an approved Study
  signal: existingSupervisorShutdownSignal
});
// Existing authenticated host mounts /operator/ and its child paths.
// Pass its Fetch Request to handle(request) and return the Response as-is.
```

已有 Node HTTP 宿主不必重新编写 Fetch 适配逻辑：引入 `nodeOperator(handle, {origin: approvedPublicHttpsOrigin})`（`workbench/operator/node-http.mjs`），仅在既有授权宿主的 `/operator/` 路由调用其 `(req,res)`。配置中的 HTTPS origin 由宿主提供，不能使用请求 Host 或 Forwarded 主机字段；只有本机测试允许 HTTP loopback。拒绝绝对地址、路径规范化/穿越、重复斜线、query 路径与超限 POST。身份仍由已有授权 hook 验证，不能凭客户端声明或未验证的代理头放行；宿主可将已有中间件验证后的会话/主体作为第三参数 `mount(req,res,verifiedContext)`，它只传给包装的 `(request,context)` 回调，不写进请求头/正文。包装回调可使用 WeakMap 将该上下文交给原 `authorize(request,operation)` 等宿主 hook。宿主自己负责 TLS、会话、边界及限流。该桥不启动端口，不实现第二套身份、预算或执行逻辑。

这是宿主适配面，不是一个可直接暴露公网的独立 HTTP 服务，也不提供配置中的账号、密钥或通用任意脚本执行。没有宿主认证与预算监督的地方只应部署原来的无网络离线工作台。

`submit(admission, execute)` 接收原 view、id、action、maxAttempts、frozenSha256 及已认证 Request；宿主先用既有服务做准入，然后由其监督器调用一次 `execute()` 取得 Promise。准入成功且已调用后返回 `true`，不用等任务完成；拒绝时不调用并返回 false。不得延后调用已返回的回调或重复调用。宿主监督持续持有该 Promise，断线不自动重跑，失败/关停保留原 attempt。页面的 POST 对已接纳运行返回 202，GET 仅核对原账本；原始报告私留，JSON 导出仅包含原 Run ID、状态、评分和证据摘要。


### 同一个 Owner 工作台，不需要另一套静态部署

已授权 `/operator/` 运行页内提供「本机离线评分」，进入同源 `/operator/offline/`。这个页面通过同一 host auth 和 read scope 获取现有公开 workbench 的允许清单内固定资产；同一资产生成逻辑也出原公开静态制品。两个页面相互导航，不把不同页面的 DOM、网络权限或原始账本混成一套。无额外端口、站点、账户或部署命令。

离线页面的 HTTP CSP 保持 `connect-src 'none'`，本地题包与原回答只在设备浏览器读取，选题、冻结、逐题评分、横评和导出继续使用原 CLI 对应 core。只允许精确八项公开资产的 GET；不会读私有 Study 或原答文件，不开放目录和路径，不接受 POST，不携带私有执行入口。已登记 Study/Review 继续通过现有 `/operator/api/targets` 读取和经授权准备，是否能执行真实模型仍严格由既有宿主授权与预算决定；零模型宿主不会因此获得 submit、原答或 Key。

真实私有宿主只需要按原已审精确源码接入 `/operator/` 和子路径，不应该再部署第二份静态站点来获得上述完整离线流程。公开无登录静态用法仍然可选且不包含私有运行界面。若 host 尚未接通，本源码不能冒充上线或生产评测。原 owner-mount 测试覆盖两页的真实 loopback HTTP 认证、原静态制品字节一致性及离线 CSP；原浏览器/CLI core 与私有 Review 原阶段验收继续分别保留。

## 操作步骤与检查

1. 选择服务器登记的任务，预检冻结。不调用模型。核对返回的题数和 frozen SHA。
2. 明确确认后，选择首题/一题/冻结范围之一。在原计划约束下走同一个 Candidate 的 first/next/all；“推进”不等于为不确定结果重发。
3. 查看 confirmed/retrieved/pass 与每一题。已取回答案用相同 native adapter、评分器校验，显示得分及原答/报告哈希。缺失、执行未知与无效证据不进入通过数；刷新与查看历史原目录只读。
4. 导出私有摘要 JSON，原回答案、配置、报告仍保存在原 operator 目录。用同一 OS 用户的 `fundlix-eval candidate inspect CHECKOUT PLAN_DIR` 取得同一视图。
5. 同一 version 的 CLI 和 GUI 写操作复用一个原目录旁的临时单写者标记；inspect 可并行只读。正常退出及 SIGTERM/SIGINT 均释放。若整个进程被强制停止而标记残留，只能由宿主监督器确认原写者及子进程已完全退出后，解除这个空目录标记，保留全部 Run/attempt/capture/score；绝不能删掉原 Run 或以新身份重发未知槽。

`node --test test/operator-workbench.test.mjs test/candidate.test.mjs` 使用没有联网能力的本地 mock native planner/CLI。通过真实 loopback HTTP、实际浏览器事件模块（确定性 DOM 适配器）完成 freeze → first → grade → next 中断；逐字段比对 CLI 与 GUI。同一 Run ID 重连和三次刷新无新增提交；直接 CLI 并行写被拒、未知证据不计入通过。这个测试不声称真实模型已调用，不算真实服务器验收。

当前范围是既有 Candidate 计划。[公开离线工作台](../README.md) 已支持自定义冻结题包、绑定记录与单因素横向对照。在线自定义题包/Agent 横评调度、独立预算与认证接入、完整授权原答阅读/配对历史仍须沿用已有 core、agents/observe 及同一宿主账本继续建设。不要用本页代替服务器的正式能力验证，或因 UI 准备好便改变 release gate。

## 多模型 Study：同一原账本的完整入口

登记已有 Study 时提供 `{id,label,kind:'study',directory,studySha256}` 即可只读查看实际多模型原账本；再登记经过审核的 `checkout` 并接已有 `submit` 才能推进。对尚未冻结、已批准的 Study，登记 `{id,label,kind:'study',directory,checkout,commit,roles}`，并提供已有独立登记存储的 `recordStudyPin({request,id,studySha256})` 回调：先用原 CLI preview 核对提交和角色；冻结调用同一个 Study main，返回 fresh immutable Study pin，宿主将它写回既有登记并返回 true。以后恢复同一 target 时复用该精确 pin。没有保存成功的 pin 不可发起运行；登记失败返回原冻结摘要回执并保留原目录，不会另建 Study 或重发。

选定原 Study 后，明确启动各模型首题、推进一题或推进剩余范围。页面和 Study CLI 共用 native 异步调用端口、原题集/角色轮换、原评分、原目录和同一写者锁。既有 supervisor 负责实际节流和已授权的日金额额度；`kind:'study'` 与 release Candidate 必须使用正确的独立预算，不能占用发版专属。原 Study 没有额外固定输出/执行时限，因此只给最大请求次数还不构成金额保障，无法有界授权时宿主必须拒绝。已接纳运行 POST 202 后浏览器可持续 GET 原账本（GET 不写、不发）。显式「只取回原答」调用原 recover，准入最大新增模型请求为 0，不重新派发未知槽。已有研究的配对判定沿用原 compare；实际条件未完全核实、不可比或缺失均原样显示。

运行状态、证据 hash 和配对摘要可导出；不含原答文本、不写第二份账本。真实 Loopback HTTP + 原 CLI mock fixture 同时核对 freeze、模型首题、中断、同 Run readback、写锁、另一模型首题、CLI inspect/GUI 逐字段一致；本地测试未真实扣费，不声称已上线服务器或真实发送。在未接入已有认证、登记与真实预算监督的地方，只保留合法的离线与原回执查看。

可为已有 Study 登记宿主控制的 `budgetPolicyFile`，同原 `inspect --budget-policy PRICE_POLICY_FILE` 在**同一组核实快照**中显示每个角色的原答费用估算与未知数；CLI 的 `budget-preview` 从同一逻辑单独读取该投影。它不从浏览器接收价格、密钥或路径，不计作今日累计费用、不决定是否允许真实执行，价格文件不可读时保留原评分/历史并明确显示费用不可知。参见 [Study 用量估算说明](../../docs/model-study.md)。

### 经授权阅读一题原始问答

宿主对允许阅读原答的特定 target 显式设置 `allowOriginalEvidence:true`，并为每次 `authorize(request,{operation:'evidence',id})` 单独确认主人权限，默认不开放。点击已核实题的「查看已核实问答」才读取该冻结原问题和原回答，用同一个 CLI `evidence` 原评分/原hash核对路径；未知、未评分、篡改、错配均不返回原文且不执行模型。只向本次经授权同源请求返回所选一题，使用纯文本和 no-store，身份撤销、切任务、证据失效、离开页面即清空原文，默认导出的运行摘要仍不包括原问答。不要将此目录挂到公开静态服务器，也不要记录该响应正文。CLI：Candidate `fundlix-eval candidate evidence CHECKOUT PLAN_DIR CASE_ID`；Study `node integrations/study.mjs evidence STATE STUDY_SHA256 ROLE CASE_ID`。

新预登记的普通 Study 可提供 `requestProfileFile`（宿主配置，不能由浏览器传文件路径）。`preview` 与 `freeze` 均绑定现有 native 项目的每题一次请求/轮次和明确输出上限，保留历史 @1；新 @2 立即展示配置和金额准入未接入，拒绝所有新增真实执行（包括 CLI），不能由一般 fixture submit 解锁，也不消耗题槽。见 [有界预检命令](../../docs/model-study.md#explicitly-bounded-preparation-for-a-new-study)。真正的输入计量、适用费率、共享日额度和原槽持久预留仍由实际宿主接入而非新增执行器。

### 复用已有 Fundlix 登录，避免第二套账号或鉴权

Fundlix AccountSite 的已登记、唯一 Owner 在当前有效会话下可以得到只读 `GET /api/account/operator-authorization` 空 204 + no-store；无登录401、非Owner403、认证不可用503（普通 `/api/account/status` 的200不是授权）。有这个真实宿主接口的部署可使用：

```js
import {ownerProbeOperator} from './workbench/operator/owner-mount.mjs';
const mount=ownerProbeOperator({
  origin: approvedAccountSiteHttpsOrigin,
  probeUrl: approvedLiteralLoopbackAccountProbeUrl,
  targets: enrolledTargets,
  authorizeScope: existingTargetAndOperationScope,
  recordStudyPin: existingEnrollmentRegistry
  // submit: existingBudgetedSupervisor, // only once independently qualified
});
// Existing same-origin Node routing only: mount(req,res) for /operator/...
```

宿主必须从经验证的同机 AccountSite 配置取得精确 literal loopback HTTP probe URL（包含本机已登记端口和固定路径），不能从浏览器或 Host/Forwarded 导出。适配器直接将同源会话 cookie 交原认证接口，不请求其他 URL、不跟随重定向、三秒内失败关闭；仅204无正文和 no-store通过，随后去掉 cookie/Authorization/身份字段，只把经验证 Request 和独立宿主 scope 交同一原 handler。每次读取/操作重新核原会话，权限撤销无需第二套登录或 token。未设置原 budgeted supervisor 仍只能合法预检、冻结和查看证据；普通/发版预算不可互借。这个适配器不启动服务、不安装代理、不改变 AccountSite 或创建凭据，必须由已有授权维护方式登记同源挂载。公开 /eval/ 静态页面不得加上私有操作接口。

接入真实金额准入时，CLI 与本页均使用同一个宿主配置的 `sharedStudyReservation`（见 [managed ordinary reservation](../../docs/model-study.md#shared-managed-ordinary-reservation-host-composition-not-account-activation)），必须配原有独立登记、同一专用物理根、全局锁、实际输入/输出/单请求证据、保守费率及独立发版硬金额上界。它不是另一个执行器：每槽预留在原 `.reserved`，原score绑定实际回执；未知跨日保留，边界违规停止新增派发。未接合规真实宿主证据仍拒绝，不用一般 submit 回调或价表冒充。用户可在逐题原证据中查看原槽预留金额/日期与是否仍待核；不把估算称为真实账单。

历史未限额 Study 在 managed 宿主禁止新增付费请求，但对原 pending Run 的「只取回原答」由独立 `recover` scope 和既有 supervisor 接纳（`maxAttempts:0`）；不依赖允许新派发的 `dispatch` scope，不触发模型或预留新槽。浏览器分别显示执行、恢复能力，后者可在前者关闭时使用。

### 已授权语义评审目标

同一个私有 handler 可以登记 `{kind:'review',id,label,directory,workflowSha256,allowOriginalEvidence}`。directory 和原工作流指纹由既有可信宿主提供，不接受浏览器目录、模型、密钥或金额配置。沿用原同源 mount、会话和 scope：查看使用 read/view；免 Key 准备使用 freeze；单阶段明确执行需要 judge 与 dispatch、原 submit supervisor、同一已品牌化的 sharedStudyReservation 和已授权的测试 provider 凭据。缺一项则只显示待评审和原回执。未经允许不显示私有解释/原答，原 evidence scope 与 allowOriginalEvidence 同时满足才可单题查看。

已有初评失败后由同一 core 持久准备独立的 mandatory 复核；用户确认时只推进所选阶段，模型不接触上次 verdict，不重发未知或已完成 phase。由原 supervisor 异步接纳，刷新的 GET 只核原账本。语义结论不改变原规则分/红线、release gate；现有候选和 Study 页面路径不变。这里是 handler 与可部署代码，不代表实际服务器已安装 adapter 或启用付费执行。公开 /eval/ 仍是无Key静态工作台。
