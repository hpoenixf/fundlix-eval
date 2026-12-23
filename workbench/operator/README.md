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
  targets: enrolledTargets, // Candidate [{id,label,checkout,planDir,requestSha256}] 或 Study [{id,label,kind:'study',directory,studySha256}]
  authorize: existingHostAuthorization,
  submit: existingBudgetedSupervisor, // optional; no stand-alone paid fallback
  signal: existingSupervisorShutdownSignal
});
// Existing authenticated host mounts /operator/ and its child paths.
// Pass its Fetch Request to handle(request) and return the Response as-is.
```

这是宿主适配面，不是一个可直接暴露公网的独立 HTTP 服务，也不提供配置中的账号、密钥或通用任意脚本执行。没有宿主认证与预算监督的地方只应部署原来的无网络离线工作台。

`submit(admission, execute)` 接收原 view、id、action、maxAttempts、frozenSha256 及已认证 Request；宿主先用既有服务做准入，然后由其监督器调用一次 `execute()` 取得 Promise。准入成功且已调用后返回 `true`，不用等任务完成；拒绝时不调用并返回 false。不得延后调用已返回的回调或重复调用。宿主监督持续持有该 Promise，断线不自动重跑，失败/关停保留原 attempt。页面的 POST 对已接纳运行返回 202，GET 仅核对原账本；原始报告私留，JSON 导出仅包含原 Run ID、状态、评分和证据摘要。

## 操作步骤与检查

1. 选择服务器登记的任务，预检冻结。不调用模型。核对返回的题数和 frozen SHA。
2. 明确确认后，选择首题/一题/冻结范围之一。在原计划约束下走同一个 Candidate 的 first/next/all；“推进”不等于为不确定结果重发。
3. 查看 confirmed/retrieved/pass 与每一题。已取回答案用相同 native adapter、评分器校验，显示得分及原答/报告哈希。缺失、执行未知与无效证据不进入通过数；刷新与查看历史原目录只读。
4. 导出私有摘要 JSON，原回答案、配置、报告仍保存在原 operator 目录。用同一 OS 用户的 `fundlix-eval candidate inspect CHECKOUT PLAN_DIR` 取得同一视图。
5. 同一 version 的 CLI 和 GUI 写操作复用一个原目录旁的临时单写者标记；inspect 可并行只读。正常退出及 SIGTERM/SIGINT 均释放。若整个进程被强制停止而标记残留，只能由宿主监督器确认原写者及子进程已完全退出后，解除这个空目录标记，保留全部 Run/attempt/capture/score；绝不能删掉原 Run 或以新身份重发未知槽。

`node --test test/operator-workbench.test.mjs test/candidate.test.mjs` 使用没有联网能力的本地 mock native planner/CLI。通过真实 loopback HTTP、实际浏览器事件模块（确定性 DOM 适配器）完成 freeze → first → grade → next 中断；逐字段比对 CLI 与 GUI。同一 Run ID 重连和三次刷新无新增提交；直接 CLI 并行写被拒、未知证据不计入通过。这个测试不声称真实模型已调用，不算真实服务器验收。

当前范围是既有 Candidate 计划。[公开离线工作台](../README.md) 已支持自定义冻结题包、绑定记录与单因素横向对照。在线自定义题包/Agent 横评调度、独立预算与认证接入、完整授权原答阅读/配对历史仍须沿用已有 core、agents/observe 及同一宿主账本继续建设。不要用本页代替服务器的正式能力验证，或因 UI 准备好便改变 release gate。

## 已有真实多模型 Study

登记 `kind:'study'` 及服务器预先核准的真实目录和 `studySha256`，可直接在同一操作页选择历史/正在运行的 Study，读取多模型按原计划的分母、逐题原 Run ID、评分和同条件配对。GUI 调用的是既有 `integrations/study.mjs inspect` 的只读 core，不接触原回答案，不写新目录或恢复请求。CLI 逐题作答与 recover 仍走既有脚本及已授权监督器；直到宿主有实际可用的 Study 调度和同一金额账本前，不设置另一个 GUI live 运行入口，防止重复计费。公开离线制品不包括此页和数据。
