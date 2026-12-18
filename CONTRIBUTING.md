# Contribute to Fundlix Eval / 参与贡献

Pick one [open starter issue](https://github.com/hpoenixf/fundlix-eval/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Each starter should name an observable outcome, allowed files, a positive and a negative example, and an offline verification command. Node.js 22+ is enough; don't create an API key. If the issue and the code disagree, ask on the issue before changing scope.

**领取新人题：** 在 issue 内单独发一条 `/claim`，等负责人或机器人指派并回复“可以开始”再写。一人同时一张，发布后头 48 小时优先本仓尚未合入过 PR 的人。已有人认领或关联草稿 PR 就换一道。普通非新人题可直接提 PR。

- A claim is a request, not a reservation. The first 48 hours of a starter are for people with no merged PR here. After that returning contributors can claim, subject to the same collision checks.
- The bot handles an exact, new `/claim` from a GitHub user (including an AI-assisted contributor using their own account). It checks the live assignees, earlier comments, other starter assignments and linked or competing PRs. Drafts count. It confirms only after reading back the assignment. Edited commands, GitHub App bot accounts or uncertain histories need a maintainer. Silence is not approval; mention a maintainer on the original thread if you get no answer.
- Need to step away? Say so on the issue. A maintainer releases the assignment; there is no automatic expiry. Direct PRs are welcome on ordinary non-starter issues. Do not claim a second task under another identity.
- Use **Refs #N** for partial work and **Closes #N** only when the acceptance examples pass and the PR delivers the whole issue. Link roadmap parents with Refs. No second ticket number is needed.
- AI-assisted and human-written PRs use the same evidence. Report Node version, exact local command, expected vs actual output, number passed/failed/skipped, and anything not tested. Never post keys, real captures, raw answers or private client data. Use fictional fixtures; no networking, billing or grading retries.
- Run `npm test` after the focused test. Preserve existing frozen tasks, snapshots and source types; do not alter a rubric to make the demonstration pass.

**Maintainers:** only label bounded, keyless, independently testable tasks `good first issue`. Review ambiguous claims manually, never reassign someone's work silently. The claim job runs only trusted default-branch code, uses narrowly scoped issue metadata permissions and never approves CI, merges a PR or deploys anything. Simulate locally with `node --test test/starter-claim.test.mjs`. A local pass is not proof of a live GitHub assignment.
