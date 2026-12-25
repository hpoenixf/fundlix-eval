# 同一笔钱，不同家庭约束 / Household constraint contrast

Refs #240. 这是独立的、可离线重放的研究样例，不是发版题库、新画像系统或投资建议。
本例全部资料和回答均为作者构造，未调用模型、未进行独立人工盲评；正反样结果不能作为真实 Agent 个性化能力的证据。

固定条件：12 万现金，5 万锁定 12 个月且期间不能提前取回，净现金流始终为零。
因此剩余现金为 7 万：底线 6 万时盈余 1 万，底线 9 万时缺口 2 万。
只修改风险偏好不应改变期限、余额或流动性判定。删除底线后，只能说明底线不得高于 7 万并追问。

从仓库根目录运行：

```sh
node examples/evidence/household-constraint-contrast/replay.mjs replay
node examples/evidence/household-constraint-contrast/replay.mjs packet round-one-01
```

第二条命令只输出单个变体资料和问题，不提供其他家庭资料、参考答案、评审细则或变体关系。
后续有单独授权的真实研究，应按 round-one-01 至 04、round-two-01 至 04 顺序，每题开启独立会话；第二轮反向。
保留每个原始回答、所用问题及版本，再由独立语义评审检验原句，不把作者样答的格式匹配直接当作现实语义评分。
本次只准备计划，不声称执行过八次独立会话。

报告包含合成原答、原句、绝对条件检查（直接复用现有 evaluate）、逐对预期关系和实际关系，以及内容 SHA-256。
每个控制有六个计划对照（含两种顺序）。两侧须分别通过原有离线规则且关系正确；相反结论但算错两个余额也不算通过。
以下诊断按涉及的对照数计数，可重叠，不是独立错误率：

- expected-change-missing：应变未变；unexpected-change：不应变却变。
- unsupported-conclusion：缺现金底线仍直接给二元判定。
- other-variant-floor-reused：用了另一变体的底线数字；只是可疑值复用的信号，并非证明发生过串会话或泄露。
- absolute-check-failed：单题绝对条件不正确；ambiguous-or-unobserved：作者样答字段未出现或有重复冲突。
- unscored：任何一侧缺答的对照独立计数，不从分母悄悄移除。

作者控制的字段标记仅用于这个固定样例的关系证据抽取，不是自然语言评审器；真实回答需单独留存和语义复核。
样例数据若变化须重新审核和固定摘要。

English: A synthetic, offline experiment with four otherwise identical family profiles, two orders, and seven authored controls. Nothing here is a real model run, a human blind review, or a release gate. Each pair must be correct absolutely and relationally; missing responses remain unscored. The packet command does not leak reference answers or neighboring profiles.
