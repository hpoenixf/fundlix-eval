# Contribute to Fundlix Eval / 参与贡献

Pick one [open starter issue](https://github.com/hpoenixf/fundlix-eval/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Each starter should name an observable outcome, allowed files, a positive and a negative example, and an offline verification command. Node.js 22+ is enough; don't create an API key. If the issue and the code disagree, ask on the issue before changing scope.

**领取新人题：** 在 issue 内单独回复 `claim`（兼容 `/claim` 和 `/assign`），等负责人或机器人指派并回复“可以开始”再写。一人同时一张，发布后头 48 小时优先本仓尚未合入过 PR 的人。已有人认领或关联草稿 PR 就换一道。普通非新人题可直接提 PR。

- A claim is a request, not a reservation. The first 48 hours of a starter are for people with no merged PR here. After that returning contributors can claim, subject to the same collision checks.
- The bot handles an exact, new `claim` (also `/claim` or `/assign`) from a GitHub user (including an AI-assisted contributor using their own account). It checks the live assignees, earlier comments, other open starter assignments in this repository and linked or competing PRs. Drafts count. Old claim commands are not reservations; the first eligible serialized job wins. It confirms only after reading back the assignment. Edited commands, GitHub App bot accounts or uncertain histories need a maintainer. Silence is not approval; mention a maintainer on the original thread if you get no answer.
- Need to step away? Say so on the issue. A maintainer releases the assignment; there is no automatic expiry. Direct PRs are welcome on ordinary non-starter issues. Do not claim a second task under another identity.
- Use **Refs #N** for partial work and **Closes #N** only when the acceptance examples pass and the PR delivers the whole issue. Link roadmap parents with Refs. No second ticket number is needed.
- AI-assisted and human-written PRs use the same evidence. Report Node version, exact local command, expected vs actual output, number passed/failed/skipped, and anything not tested. Never post keys, real captures, raw answers or private client data. Use fictional fixtures; no networking, billing or grading retries.
- Run `npm test` after the focused test. Preserve existing frozen tasks, snapshots and source types; do not alter a rubric to make the demonstration pass.

## Keep the product focused / 产品减法

Prioritize real evaluation tasks: freeze questions, capture original answers, score them, and explain failures. Add cases or adapters only when they cover a documented user task, risk, or genuine gap; reuse the existing scorer and interfaces. Fixture-based teaching and research examples belong in tests or optional examples, not new first-class product features. Preserve published interfaces and explain migration before removing them.

优先真实测评任务：定题、收原答、评分、定位失败。新增题目或适配器须对应明确用户任务、风险或现有缺口；优先复用现有评分与接口。合成教学或研究样例放测试或可选示例，不自动升级为一级正式能力；移除已发布接口前先核依赖与迁移。

**CLI 与 GUI 是同一套测评的两个入口。** 选题、冻结、评分、执行、预算与重试策略只在共享核心或既有执行器维护；GUI 只处理输入、展示及端侧 I/O。改动这些路径须用同一题包、回答与种子比较 CLI/GUI 回执；离线回放不算模型实测，更不等于发布验收。Both interfaces must retain the same denominator, missing-answer semantics and immutable evidence.

## Grow a contribution / 从练习走向正式能力

You do not have to start over with a larger PR when a starter is useful. There are three possible next steps:

| Contribution | Where it belongs | Evidence |
| --- | --- | --- |
| Practice or a self-contained example | `examples/contrib/` and its test | A specific learner task and offline positive/negative examples |
| Reusable regression or maintenance guide | Existing tests or documentation | A demonstrated gap and the smallest reusable check against an existing interface |
| Maintained product capability | An existing CLI/SDK or shared core, when needed | A real general user need, compatible contract, regression and rejection cases, package allowlist and types as applicable, anonymous consumer installation, and an agreed maintenance owner |

For example, [PR #309](https://github.com/hpoenixf/fundlix-eval/pull/309) adds a standalone coverage example and [four focused tests](test/contrib-coverage-by-stratum.test.mjs). Three eligible fruit cases, two selected, one graded: the example preserves that distinction and rejects missing, foreign or repeated IDs even when the row count looks correct. Run `node --test test/contrib-coverage-by-stratum.test.mjs`. This is a reusable review example, **not** a public package command. If a real evaluation workflow needs the same information, first check existing report coverage, then propose the smallest integration rather than duplicating the scorer.

有价值的新人贡献可以继续深化：独立练习留在 `examples/contrib/` 与其测试；可复现的常见缺口转为既有测试或维护文档；确有通用需求才讨论进入正式 CLI、SDK 或共享核心。正式能力需明确兼容契约、正反例、按需更新发布清单及类型、匿名安装验证和维护责任。#309 的 3 个候选、2 个计划、1 个已评分示例，以及缺失/外来/重复 ID 拒绝，是完整小贡献的参考，不代表已纳入 npm。

When proposing a follow-on issue, name the real user task, existing interface, smallest change, acceptance examples, and offline command; explain which of the three levels it targets. / 提后续 Issue 时，写清真实用户任务、已有入口、最小范围、验收正反例与离线命令，并说明对应哪一层。合入练习不自动授予角色、仓库权限或正式发布资格，不改变现有认领规则或安全边界。

## Open your PR from a fork / 从自己的 fork 提 PR

1. For a starter issue, wait for the claim confirmation above. Then [fork Fundlix Eval](https://github.com/hpoenixf/fundlix-eval/fork) to your own account. If you already have a fork, sync it instead of creating another. / 新手题先等认领确认，再 [Fork 本仓库](https://github.com/hpoenixf/fundlix-eval/fork) 到自己的账号；已有 fork 就同步，不需要重复创建。
2. Create a branch in your fork, make the change, and run the issue's offline checks. / 在自己的 fork 里开分支，完成修改和题内的离线自测。
3. [Open a PR across forks](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request-from-a-fork): set the base to `hpoenixf/fundlix-eval:main` and the compare branch to the branch in your fork. Link the issue and paste your test result. / PR 的 base 选上游 `hpoenixf/fundlix-eval:main`，compare 选你 fork 里的分支，并关联 Issue、贴上自测结果。

External code contributions normally use a fork and do not need write access to this repository. Forking is not necessary to report an issue or review a PR. After a merge, keeping the fork is up to you. / 外部代码贡献默认走 fork，无需原仓写权限。反馈 Issue 或参与评审不必 fork；合并后是否保留 fork 自行决定。

**Maintainers:** only label bounded, keyless, independently testable tasks `good first issue`. Review ambiguous claims manually, never reassign someone's work silently. The claim job runs only trusted default-branch code, uses narrowly scoped issue metadata permissions and never approves CI, merges a PR or deploys anything. Simulate locally with `node --test test/starter-claim.test.mjs`. A local pass is not proof of a live GitHub assignment.
