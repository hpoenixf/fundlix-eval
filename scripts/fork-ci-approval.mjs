// Evaluates a single reviewed approval. Transport and the durable attempt ledger
// stay outside the contributor checkout. This module does not read any token.
const repo = 'hpoenixf/fundlix-eval';
const allowedPath = '.github/workflows/package.yml';
const confirmedStatuses = new Set(['queued', 'in_progress', 'waiting', 'completed']);

function same(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
}

function validApproval(approval, now) {
  return !(approval?.verifiedOwner !== true || !same(approval.repository, repo) ||
      approval.action !== 'approve-fork-package-ci' ||
      !Number.isSafeInteger(approval.runId) || approval.runId < 1 ||
      !Number.isSafeInteger(approval.prNumber) || approval.prNumber < 1 ||
      !/^[0-9a-f]{40}$/.test(approval.head ?? '') ||
      !Number.isFinite(approval.expiresAt) || !(approval.expiresAt > now) ||
      !Number.isFinite(approval.confirmedAt) || approval.confirmedAt > now ||
      approval.expiresAt - approval.confirmedAt > 24 * 60 * 60 * 1000);
}

export function guard(approval, pr, run, now) {
  if (!validApproval(approval, now)) return 'invalid-approval';

  const links = run?.pull_requests;
  if (!Array.isArray(links)) return 'binding-mismatch';
  const linked = links.length === 1 && links[0]?.number === approval.prNumber;
  // GitHub's official API does not always populate pull_requests for forks.
  // On the empty-list case, require the complete external branch tuple and
  // exact head commit to match a uniquely resolved open PR from trusted readback.
  const sameFork = same(run?.head_repository?.full_name, pr?.head?.repo?.full_name);
  const tuple = sameFork && typeof pr?.head?.ref === 'string' && run.head_branch === pr.head.ref;
  const match = linked || (links.length === 0 && pr?.uniqueHeadOnBase === true && tuple);
  if (!pr || pr.number !== approval.prNumber || pr.state !== 'open' ||
      !same(pr.base?.repo?.full_name, repo) || pr.base?.ref !== 'main' ||
      pr.head?.sha !== approval.head || !run || run.id !== approval.runId ||
      !same(run.repository?.full_name, repo) || run.head_sha !== approval.head ||
      run.path !== allowedPath || run.event !== 'pull_request' ||
      !sameFork || !tuple || same(pr.head?.repo?.full_name, repo) ||
      pr.head?.repo?.fork !== true || !match) return 'binding-mismatch';
  if (run.status !== 'completed' || run.conclusion !== 'action_required') return 'not-awaiting-approval';
  return 'eligible';
}

export async function approveOnce(approval, api, ledger, clock = Date.now) {
  // Only call with an approval read from the verified owner's confirmation,
  // not a PR comment / edited message / environment value supplied by a fork.
  if (!validApproval(approval, clock())) return {state: 'invalid-approval'};
  let current;
  try { current = await api.read(approval); }
  catch { return {state: 'preflight-unavailable'}; }
  let code = guard(approval, current?.pr, current?.run, clock());
  if (code !== 'eligible') return {state: code};
  const key = repo + ':' + approval.runId + ':' + approval.head;
  if (!await ledger.claim(key)) return {state: 'already-attempted'};
  let fresh;
  try { fresh = await api.read(approval); }
  catch { return {state: 'reserved-no-send'}; }
  code = guard(approval, fresh?.pr, fresh?.run, clock());
  if (code !== 'eligible') return {state: code};
  let accepted = false;
  try {
    // The injected trusted adapter must implement only POST .../runs/{id}/approve,
    // using an installation token limited to this repository. No retries.
    accepted = (await api.approveOriginalRun(approval.runId)) === 201;
  } catch { /* read back the same run; never re-send on an unknown outcome */ }
  try {
    const observed = await api.read(approval);
    if (observed.run?.id === approval.runId &&
        observed.run?.head_sha === approval.head && same(observed.run?.repository?.full_name, repo) &&
        observed.run?.path === allowedPath && observed.run?.event === 'pull_request' && confirmedStatuses.has(observed.run.status) &&
        observed.run.conclusion !== 'action_required') {
      return {state: 'observed', status: observed.run.status, conclusion: observed.run.conclusion ?? null};
    }
  } catch { /* official readback unavailable */ }
  return {state: accepted ? 'accepted-pending-readback' : 'unknown-no-retry'};
}
