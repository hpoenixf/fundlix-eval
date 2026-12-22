# Contribute to Fundlix Eval / 参与贡献

Pick one [open starter issue](https://github.com/hpoenixf/fundlix-eval/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Each starter should name an observable outcome, allowed files, a positive and a negative example, and an offline verification command. Node.js 22+ is enough; don't create an API key. If the issue and the code disagree, ask on the issue before changing scope.

**领取新人题：** 在 issue 内单独发一条 `/claim`，等负责人或机器人指派并回复“可以开始”再写。一人同时一张，发布后头 48 小时优先本仓尚未合入过 PR 的人。已有人认领或关联草稿 PR 就换一道。普通非新人题可直接提 PR。

- A claim is a request, not a reservation. The first 48 hours of a starter are for people with no merged PR here. After that returning contributors can claim, subject to the same collision checks.
- The bot handles an exact, new `/claim` from a GitHub user (including an AI-assisted contributor using their own account). It checks the live assignees, earlier comments, other starter assignments and linked or competing PRs. Drafts count. It confirms only after reading back the assignment. Edited commands, GitHub App bot accounts or uncertain histories need a maintainer. Silence is not approval; mention a maintainer on the original thread if you get no answer.
- Need to step away? Say so on the issue. A maintainer releases the assignment; there is no automatic expiry. Direct PRs are welcome on ordinary non-starter issues. Do not claim a second task under another identity.
- Use **Refs #N** for partial work and **Closes #N** only when the acceptance examples pass and the PR delivers the whole issue. Link roadmap parents with Refs. No second ticket number is needed.
- AI-assisted and human-written PRs use the same evidence. Report Node version, exact local command, expected vs actual output, number passed/failed/skipped, and anything not tested. Never post keys, real captures, raw answers or private client data. Use fictional fixtures; no networking, billing or grading retries.
- Run `npm test` after the focused test. Preserve existing frozen tasks, snapshots and source types; do not alter a rubric to make the demonstration pass.

## Open your PR from a fork / 从自己的 fork 提 PR

1. For a starter issue, wait for the claim confirmation above. Then [fork Fundlix Eval](https://github.com/hpoenixf/fundlix-eval/fork) to your own account. If you already have a fork, sync it instead of creating another. / 新手题先等认领确认，再 [Fork 本仓库](https://github.com/hpoenixf/fundlix-eval/fork) 到自己的账号；已有 fork 就同步，不需要重复创建。
2. Create a branch in your fork, make the change, and run the issue's offline checks. / 在自己的 fork 里开分支，完成修改和题内的离线自测。
3. [Open a PR across forks](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request-from-a-fork): set the base to `hpoenixf/fundlix-eval:main` and the compare branch to the branch in your fork. Link the issue and paste your test result. / PR 的 base 选上游 `hpoenixf/fundlix-eval:main`，compare 选你 fork 里的分支，并关联 Issue、贴上自测结果。

External code contributions normally use a fork and do not need write access to this repository. Forking is not necessary to report an issue or review a PR. After a merge, keeping the fork is up to you. / 外部代码贡献默认走 fork，无需原仓写权限。反馈 Issue 或参与评审不必 fork；合并后是否保留 fork 自行决定。

### When GitHub is waiting for a maintainer / CI 显示待批准时

A fork PR can show **Awaiting approval** before GitHub has run Package CI. This is not a test failure. Leave the PR open and keep your local test result, Node version, and the workflow link (if shown) in that PR. You do not need to recreate the PR, ask for write access, or push a change just to restart CI.

如果 fork PR 显示 **Awaiting approval**，先留在原 PR，附上自测结果、Node 版本和可见的工作流链接。待批准不是测试失败，不必重开 PR、申请写权限或空提交催跑。

Maintainers: use [GitHub’s standard fork workflow approval](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks) only after reviewing the current diff and confirming the exact commit/run. Read back the check on that commit. An approval is not a successful test, and a result for an earlier commit does not validate a later one. Merge is a separate decision. / 维护者核对当前改动、提交和运行记录后按 GitHub 官方入口处理。放行不等于通过；旧提交结果不能验证新提交；是否合并另行判断。

**Maintainers:** only label bounded, keyless, independently testable tasks `good first issue`. Review ambiguous claims manually, never reassign someone's work silently. The claim job runs only trusted default-branch code, uses narrowly scoped issue metadata permissions and never approves CI, merges a PR or deploys anything. Simulate locally with `node --test test/starter-claim.test.mjs`. A local pass is not proof of a live GitHub assignment.
