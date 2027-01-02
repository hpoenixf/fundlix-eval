# Fundlix Eval · 浏览器测评工作台

不装模型、不输密钥。用浏览器冻结一道或一组题，评分已保存的回答，查看每道题为何通过、失分、触发红线或未评分。与报告阅读器不同，这里能产生新的**离线评分回执**。这不是线上模型执行入口，也不是发布验收。

## 启动 / serve

在源码仓库根目录运行；输出目录必须不存在。Node.js 22+，无需安装依赖。Python 命令仅作本地静态文件预览，可换成自己的 HTTPS 静态服务。

```sh
node workbench/build.mjs eval-workbench
python3 -m http.server 8080 --bind 127.0.0.1 --directory eval-workbench
```

浏览器打开 `http://127.0.0.1:8080/`。服务器部署只需构建出的静态目录，不要公开仓库、私有题包、原始回答或结果目录。WebCrypto 需要 HTTPS 或 loopback；服务须用 JavaScript MIME 类型返回 `.mjs`。没有公网来源、外链依赖、后端写入或模型请求。

公开工作台的文件以同一提交的 [public-assets.v1.json](public-assets.v1.json) 为准。每行给出来源和输出名。`workbench/` 与 `src/` 下的文件复制到输出目录顶层，`generated/` 标出构建时生成的文件。新增、删除或重命名普通资源时，只改清单和实际引用。构建拒绝重名、越级路径、未实现的生成项和缺失的入口。清单本身不进入网站或 npm 包。

独立验收方先从成功的 Package 运行定位提交，再读取同一提交的清单。按文件名逐项比较制品、校验和与实际内容，不能只看文件总数或制品内的自述。回滚使用旧制品对应提交的声明。

公开仓库已有 Package 工作流在 main/tag 的 push 中保留与源提交对应的 `eval-workbench-<commit SHA>` 产物（七天）。产物只含上述工作台允许清单内静态资产、原公开历史比较页 `comparison.html` 及 `SHA256SUMS`。部署者核准官方仓库、提交、成功的 CI/制品与外层下载摘要，在同一个静态站点独立版本目录内校验允许清单内全部资产及历史比较页的摘要和字节，再原子切换目录。验收需核实际 HTTPS 页面及每份资源的正确 MIME/正文 SHA，浏览器离线评分流程与 CLI 保持一致。保留上一已验收版本供精确回滚。仅有制品、npm 发布或本地成功不代表自己的服务器已部署。 构建完整公开制品用 `node workbench/artifact.mjs NEW_DIRECTORY`：复用宿主的静态资产允许清单，加入历史比较页，拒绝额外文件、缺失文件和非普通文件后写入 SHA256SUMS。PR 与 main/tag 使用同一个组装入口；仅正式推送留存制品。

## English first run

The source-built workbench includes a small English guided entry at `first-use.en.html`. After starting the local static preview above, open `http://127.0.0.1:8080/first-use.en.html`. This is the six-case synthetic starter, not a fully translated operator console. It does not accept private files, execute a model, or send data. The full Chinese workbench remains at `/`.

1. Select **Freeze six questions**. Keep all six questions, the fixed `trial-1` seed and the original frozen scope.
2. Select **Score saved answers**. Inspect one pass, one fail, one red-line block and three unscored questions. Expand the failed, pending and missing rows; all six remain planned.
3. Download `selection.json`, `result.json` or `result.md`. The casebook, selection, scoring engine and receipt format are shared with the Chinese workbench. A rule pass is not a model-quality judgment or release qualification.

To compare exact receipt bytes with the CLI, run these commands in a new consumer directory (Node.js 22+; the first npm download requires internet):

```sh
npm install --save-exact --ignore-scripts @fundlix/eval@0.9.0
cli=./node_modules/.bin/fundlix-eval
"$cli" --example cases > cases.json
"$cli" --example answers > answers.json
node -e 'const b=require("./cases.json"); console.log(JSON.stringify({schema:"fundlix-eval-strata@1",strata:[{id:"workbench",count:b.cases.length,candidates:b.cases.map(c=>c.id)}]}))' > strata.json
"$cli" batch freeze cases.json strata.json trial-1 > selection.json
"$cli" evaluate cases.json answers.json reports selection.json
```

With the source preview, use the matching source checkout's `node bin/fundlix-eval.mjs` instead of the published CLI when scoring contracts or examples change. Compare the downloaded selection and receipts to those produced by the matching CLI. The public route may be linked from the English product page only after the official main/tag Package artifact has been verified and published through fundlix-site's independent source lock.

## 第一轮可以这样做

1. 选「六道入门题」并冻结。第一次保留全部六题；要抽样就改题数、种子或导入已有 strata.json。修改范围必须重新冻结。已有 CLI 冻结清单时，在「使用 CLI 已有的冻结清单或分层计划」选择原 selection.json，并选同一份题包。页面验证种子、题序、规则与题本指纹，输入漂移会拒绝读入，不会另起一轮。查看题目并下载 selection.json，收原答时不要把带评分标准的完整题包交给被测方。
2. 用内置的混合答案评分。预期 **1 通过、1 未通过、1 红线、3 未评分**。展开逐题判定，再下载 JSON 或 Markdown。
3. 选「美国 CPI」；对同一冻结范围分别回放按资料作答的样本及混淆口径的反例。源资料是真实历史材料，两组回答是**预制对照**，不是新调用模型。
4. 可导入本机已有的 cases.json 和 answers.json。答案只应含选中题目，按 caseVersion、rubricVersion 对齐；不匹配的输入会被拒绝，不会“修正”版本或补发请求。文件上限与 CLI 普通 JSON 输入相同（2 MiB）。本机历史只存时间与四种判定计数，不存原答。完整回执需主动下载；含私有题目或失败原因的导出只供操作者保管。

## 同一题包的横向比较

冻结同一范围后选「两个自定义方案」，为左右声明 Agent 与完整 provider/model ID（例如 `fixture/a-v1`；模型声明不是实际调用证明），或导入已有 CLI matrix.json 的 2–16 个方案。先生成对照计划并下载配置及计划，再导入既有绑定的 capture JSON。没有记录时仍呈现完整计划分母，不创造答案。原记录必须绑定同一冻结清单、方案和原始摘要；混合来源或者改动过的记录会拒绝。

选择「美国 CPI」时可直接回放预制正确/错误口径的两份对照答案：4/4 对 0/4（错误口径触发 4 个红线），只展示标注为合成的样本，不代表两个真实模型表现。每个方案同时显示严格通过率和已完成回答通过率；同题对照区显示左右独胜、共同成功、共同未过、未配对。若 Agent 与模型同时变化，不作单因素归因。报告 JSON 与 `integrations/agent-matrix.mjs` 的同输入 CLI 输出逐字节一致；没有新评分器或模型入口。原答案、模型配置和逐题对照不写入浏览器历史。已保存的 `operator-capture` 表示操作者导入的证据，真实模型身份仍须另行核实。

### 交叉环境实验（可选）

在横向比较区展开「实验复核：版本 × 环境四格」，点「复算文章的合成例」。同题四次在早期资料旧/新均分 75/70、晚期资料 80/90，交互 15 分。也可选本地现有四格实验包（不上传，2 MiB 上限）。报告与 `fundlix-eval batch environment` 字节一致；原答/原评分不写本机历史，缺格不补零、不计算总体交互。三种口径和独立 Runs 的完整格式见 [CLI 文档](../docs/cli.zh-CN.md)。不是实时研究、语义评分或发布验收。
## 核对与边界

`node --test test/workbench.test.mjs` 从构建目录加载实际浏览器模块，再运行真正的 CLI 比对：相同输入得到逐字节相同的冻结清单、result.json 和 result.md。CLI 的 Node SHA-256 和浏览器的 WebCrypto 只负责散列同一组输入；选题、校验、评分和回执没有第二套规则。

没有模型选择或“重发”按钮是刻意的：本页从已保存回答开始，不能证明是谁生成了回答。两端读写的是同一标准文件；这里的冻结清单不是执行 Run ID，浏览器历史也不是 attempt 账本。下一步在现有授权服务内复用 candidate/observe 的同一台单写者、工作目录与原账本：显式启动、显示运行 ID 和逐题状态、未知状态只读回不重发，再接入原生证据、同题配对和历史详情。线上接入前不能将本页记作完成服务器真实评测或生产部署。

私有操作者可在既有授权宿主上接入 [运行工作台](operator/README.md)：同源认证的 `/operator/` 管理已登记原账本，`/operator/offline/` 复用这里的同一允许清单内公开资产，仍只在浏览器本机处理题目和回答（禁止连接、POST及上传）。私有运行接口不进入本静态构建；不必为获得完整离线流程再部署一个站点。未接入现有授权和真实预算监督时只允许已授权冻结与查看，不启用付费执行。

在横向比较区展开「评估复核：抽查已通过的回答」可复算高风险 80 个 PASS 固定种子抽 10、既有独立参考确认误放 1 个的合成例；或导入 `fundlix-eval judge audit-pack` 形成的本地真实摘要包。按层显示抽查、可核实和未决数，样本误差不外推整体；原失败复核、未评分和红线另列。本页不请求模型、不改原判、不写本机历史，同一核心与 CLI 的字节回执一致。详见 [CLI 文档](../docs/cli.zh-CN.md)。
