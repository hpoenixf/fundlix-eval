# 用两个独立开源 Agent 接入 Eval

实际运行 OpenCode 和 Aider，分别从 JSON 事件与非交互输出里取原答，再交给 npm 安装版 Eval。两个 CLI 都从本机测试服务收到合成答复；即使命令正常退出，报错净值仍会被 Eval 拦下。这个实验验证的是接入和评分，不是模型质量、上游采用或新的付费实测。

[空目录复跑、版本、证据边界和排错](README.md#from-an-empty-workspace)
