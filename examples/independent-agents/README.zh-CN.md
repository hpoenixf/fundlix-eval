# 用两个独立开源 Agent 接入 Eval

实际运行 OpenCode，再从 Aider 和 Pi 任选一个。分别从原生 JSON 事件或非交互输出里取原答，交给 npm 安装版 Eval 0.7.5。两个 CLI 都从本机测试服务收到合成答复；即使命令正常退出，报错净值仍会被 Eval 拦下。这个实验验证的是接入和评分，不是模型质量、上游采用或新的付费实测。

[空目录复跑、固定版本、证据边界和排错](README.md#from-an-empty-workspace) · [只用 npm 安装客户端的 Pi 路线](README.md#npm-only-alternative-to-installing-aider)

如果 PyPI 无法连接，不用反复重装 Aider；可使用 Pi 1.11.0。正式复跑命令加 `--preflight` 可先查两个客户端的确切版本和已安装的 Eval，不启动合成答题服务，不要求模型 Key。

即使一个 CLI 缺失、超时或没拿到原答，复跑也会按计划输出四行 JSON 回执，保留已经完成的结果。
失败行给固定的 `failureCode`，未知次数和未评分点数保留 `null`，不把原始终端输出写进回执。
每行 `scorerVersion` 来自这次实际打分的 npm 包；未评分则为 `null`，不能拿安装清单或预检的版本来补。
失败时命令整体非零退出；反例按预期被 Eval 判为 `fail` 并不算复跑失败。

## 免 Key、只用 npm 装客户端的路径

在本示例目录内执行。需要支持 OpenCode 标准二进制的 Linux x86-64（glibc）、Node 24 和 Python 3，不必装全局 CLI 或 uv：

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm install --prefix .replay-work/npm-pair --ignore-scripts --no-audit --no-fund --save-exact opencode-linux-x64@1.19.6 @earendil-works/pi-coding-agent@1.11.0
npm run --silent replay:pi -- --preflight
npm run --silent replay:pi
```

前两步装官方包。预检看到 `ready: true` 后再执行最后一步。JSON 保留四行结果：两个程序即使都正常退出，报错净值仍各有一行不通过。在需要 baseline 二进制的旧 CPU 或自选安装路径上，继续用 `replay.py` 显式指定客户端。[实跑记录](OBSERVED.md#opencode-and-pi-with-published-eval-075) 把首次安装、缓存复用和复跑耗时分开记录。

## 装两个 CLI 之前，先检查回执

在 Eval 仓库根目录运行。需要 Linux 或 macOS、Node.js 22+、Python 3，并允许本机回环连接：

```sh
node --test test/independent-agents-replay.test.mjs
```

不用安装依赖，也不用模型密钥。预期 **6 项通过、0 项跳过**：四行齐全、原答缺失与超时、第二个 CLI 缺失、预检成功、预检分别报出版本或依赖错误，以及 Pi 终态和工具事件约束。这里用替身程序和仓库内的评分器，只验证回执处理。要验证真实 OpenCode、所选的第二个客户端和 npm 上的评分器，请走[固定版本安装与复跑](README.md#from-an-empty-workspace)。

## 怎样留下有用的复跑结果

记下仓库提交、系统和工具版本、跑的是哪条路径，以及有无依赖缓存。原生 CLI 路线把安装准备时间与执行时间分开记，保留四行结果，包括失败或未评分的行。如果没装成功，记下最先失败的步骤即可。愿意分享时只贴脱敏摘要，不贴终端原文、凭据或私人路径。维护者换个干净目录再跑，仍然是维护者复跑，不是独立读者复验或上游采用。
