// Maintainer-owned GitHub metadata adapter. Never imports or runs a contributor's code.
import { readFile, appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const validLogin = s => typeof s === 'string' && /^[a-z\d][a-z\d-]{0,38}$/i.test(s);
const same = (a,b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
const isClaim = body => ['claim', '/claim', '/assign'].includes(body);
const day = 86400000;
const closedLabels = ['blocked','security','duplicate','invalid','wontfix','do not claim'];
function intended(e) {
  return e?.action === 'created' && !e.issue?.pull_request && isClaim(e.comment?.body) &&
    e.comment.user?.type === 'User' && e.sender?.type === 'User' && same(e.sender.login,e.comment.user.login) &&
    validLogin(e.sender.login) && Number.isSafeInteger(e.issue?.number) && e.issue.number > 0 &&
    Number.isSafeInteger(e.comment.id) && e.comment.id > 0;
}
export async function intake(e, {repo, api}) {
  if (!intended(e) || e.repository?.full_name !== repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return 'ignored';
  const id=e.issue.number, who=e.sender.login, root='/repos/'+repo, p=root+'/issues/'+id;
  const mark='<!-- fundlix-eval:claim:'+e.comment.id+' -->';
  async function check(own=false) {
    const issue=await api(p);
    if (!Array.isArray(issue?.labels) || !Array.isArray(issue?.assignees) ||
        issue.state !== 'open' || issue.locked !== false || issue.pull_request) return 'not-open';
    const labs=new Set(issue.labels.map(t=>t.name?.toLowerCase()));
    if (!labs.has('good first issue') || closedLabels.some(l=>labs.has(l))) return 'not-starter';
    const isMine=issue.assignees.length===1 && same(issue.assignees[0].login,who);
    if (own ? !isMine : issue.assignees.length && !isMine) return 'assignment-conflict';
    const history=await api(p+'/comments?per_page=100');
    if (!Array.isArray(history) || !history.every(c=>typeof c.body==='string' && c.user?.login)) return 'incomplete';
    if (isMine && history.some(c=>c.user.login==='github-actions[bot]' && c.body.includes(mark))) return 'already-confirmed';
    if (!history.some(c=>c.id===e.comment.id && isClaim(c.body) && c.user.type==='User' && same(c.user.login,who))) return 'request-no-longer-present';
    // Requests are not reservations. The serialized job consults current assignees.
    // Prior human coordination may contain a reservation or an open question.
    if (history.some(c=>c.id!==e.comment.id && c.user.type==='User' && !isClaim(c.body))) return 'coordination-needs-review';
    if (!own && isMine) return 'assignment-needs-review';
    const [assigns,pulls,events]=await Promise.all([
      api(root+'/issues?state=open&assignee='+encodeURIComponent(who)+'&per_page=100'),
      api(root+'/pulls?state=open&per_page=100'),
      api(p+'/timeline?per_page=100')
    ]);
    if (![assigns,pulls,events].every(Array.isArray)) return 'incomplete';
    if (assigns.some(x=>!x.pull_request && x.number!==id && (!Array.isArray(x.labels) || x.labels.some(l=>l.name==='good first issue')))) return 'other-active-starter';
    const ref=new RegExp('(?:#|/issues/)'+id+'(?![0-9])','i');
    if (pulls.some(x=>typeof x.title!=='string' || !x.user?.login || same(x.user.login,who) || ref.test(x.title+' '+(x.body??''))) ||
      events.some(x=>x.event==='connected' || (x.event==='cross-referenced' && x.source?.issue?.pull_request && x.source.issue.state!=='closed'))) return 'linked-work';
    const created=Date.parse(issue.created_at), requested=Date.parse(e.comment.created_at);
    if (!Number.isFinite(created) || !Number.isFinite(requested) || requested<created) return 'unknown-dates';
    if (requested-created<2*day) {
      const r=await api('/search/issues?q='+encodeURIComponent('repo:'+repo+' is:pr is:merged author:'+who)+'&per_page=1');
      if (r?.incomplete_results!==false || r.total_count!==0 || !Array.isArray(r.items) || r.items.length!==0) return 'newcomer-priority';
    }
    return 'eligible';
  }
  let state=await check();
  if (state!=='eligible') return state;
  await api(p+'/assignees',{assignees:[who]});
  state=await check(true);
  if (state!=='eligible') return 'assignment-needs-review';
  await api(p+'/comments',{body:'You can start. Please use the acceptance examples in this issue and link your PR. Thanks for contributing!\n\n可以开始了。请按题内的正反例自测，在 PR 里关联此题。谢谢！\n\n'+mark});
  return 'confirmed';
}

async function main() {
  const {GITHUB_EVENT_PATH:path,GITHUB_REPOSITORY:repo,GITHUB_TOKEN:token,GITHUB_STEP_SUMMARY:summary}=process.env;
  const event=JSON.parse(await readFile(path,'utf8'));
  const api=async (route,body) => {
    const res=await fetch('https://api.github.com'+route,{method:body?'POST':'GET',redirect:'error',
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
    if (!res.ok) throw new Error('Claim API HTTP '+res.status);
    if (/rel="next"/.test(res.headers.get('link')??'')) return null;
    return res.json();
  };
  const result=await intake(event,{repo,api});
  await appendFile(summary,'Claim decision: '+result+'\n');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) await main();
