import test from 'node:test';
import assert from 'node:assert/strict';
import { intake } from '../scripts/community/claim.mjs';

const who='new-contributor', repo='demo/public-eval';
const comment={id:501,body:'/claim',user:{login:who,type:'User'},created_at:'2026-06-01T04:00:00Z'};
function mock() {
  const issue={number:42,state:'open',locked:false,labels:[{name:'good first issue'}],assignees:[],created_at:'2026-06-01T00:00:00Z'};
  const f={issue,history:[structuredClone(comment)],assigned:[],prs:[],timeline:[],merged:{incomplete_results:false,total_count:0,items:[]},writes:[],requests:[],repo};
  f.event={action:'created',issue:{number:42},repository:{full_name:repo},comment:structuredClone(comment),sender:structuredClone(comment.user)};
  f.api=async (route,body)=>{
    f.requests.push(route);
    if (body) {
      f.writes.push({route,body});
      if(route.endsWith('/assignees')) issue.assignees=[{login:f.readback??who}];
      else if(route.endsWith('/comments')) f.history.push({id:502,body:body.body,user:{type:'Bot',login:'github-actions[bot]'}});
      else assert.fail('unexpected write');
      return {};
    }
    if(route.includes('/comments?')) return f.history;
    if(route.includes('assignee=')) return f.assigned;
    if(route.includes('/pulls?')) return f.prs;
    if(route.includes('/timeline?')) return f.timeline;
    if(route.startsWith('/search/issues?')) return f.merged;
    assert.equal(route,'/repos/demo/public-eval/issues/42');
    return issue;
  };
  return f;
}
test('first-time contributor is assigned before one public reply; redelivery is idempotent',async()=>{
  const f=mock();
  assert.equal(await intake(f.event,f),'confirmed');
  assert.deepEqual(f.writes.map(x=>x.route),['/repos/demo/public-eval/issues/42/assignees','/repos/demo/public-eval/issues/42/comments']);
  assert.deepEqual(f.writes[0].body,{assignees:[who]});
  assert.match(f.writes[1].body.body,/You can start/);
  assert.equal(await intake(f.event,f),'already-confirmed');
  assert.equal(f.writes.length,2);
});
test('only an exact new issue claim from the authenticated speaker is actionable',async()=>{
  for(const mutate of [f=>f.event.action='edited',f=>f.event.issue.pull_request={},f=>f.event.comment.body='/claim please',f=>f.event.sender.login='different',f=>f.event.sender.type='Bot',f=>f.event.repository.full_name='other/repo']){
    const f=mock(); mutate(f); await intake(f.event,f); assert.equal(f.requests.length,0);
  }
});
test('competing claims, previous discussions, assignments and draft PRs are held',async()=>{
  for(const [mutate,expected] of [
    [f=>f.history.push({...comment,id:700,body:'Working on it'}),'coordination-needs-review'],
    [f=>f.assigned.push({number:50,labels:[{name:'good first issue'}]}),'other-active-starter'],
    [f=>f.issue.assignees=[{login:'other'}],'assignment-conflict'],
    [f=>f.prs.push({title:'Closes #42',body:'',draft:true,user:{login:'someone'}}),'linked-work'],
    [f=>f.timeline.push({event:'cross-referenced',source:{issue:{state:'open',pull_request:{}}}}),'linked-work'],
    [f=>f.issue.labels.push({name:'blocked'}),'not-starter'],
    [f=>f.issue.locked=true,'not-open'],
  ]) {
    const f=mock(); mutate(f); assert.equal(await intake(f.event,f),expected); assert.equal(f.writes.length,0);
  }
});
test('unclear history and partial results cannot grant priority',async()=>{
  for(const mutate of [f=>f.history=null,f=>f.prs=null,f=>f.merged={incomplete_results:true,total_count:0,items:[]},f=>f.merged=null,f=>f.issue.created_at='unknown']){
    const f=mock(); mutate(f); assert.notEqual(await intake(f.event,f),'confirmed'); assert.equal(f.writes.length,0);
  }
});
test('48 hours reserves newcomers, then allows an otherwise collision-free returning contributor',async()=>{
  const f=mock();f.merged={incomplete_results:false,total_count:1,items:[{}]};
  assert.equal(await intake(f.event,f),'newcomer-priority'); assert.equal(f.writes.length,0);
  f.event.comment.created_at='2026-06-03T00:00:00Z';
  assert.equal(await intake(f.event,f),'confirmed');
});
test('missing or edited original claim, and a stale replay, never get a grant',async()=>{
  const f=mock();f.history[0].body='withdrawn';
  assert.equal(await intake(f.event,f),'request-no-longer-present');assert.equal(f.writes.length,0);
});
test('bad assignment readback cannot produce a welcome message',async()=>{
  const f=mock();f.readback='somebody-else';
  assert.equal(await intake(f.event,f),'assignment-needs-review');assert.equal(f.writes.length,1);
});

test('supported commands ignore stale requests but never take an assigned starter',async()=>{
  for(const cmd of ['claim','/claim','/assign']){
    const f=mock();f.event.comment.body=f.history[0].body=cmd;
    f.history.unshift({...comment,id:400,body:'claim',user:{login:'prior',type:'User'}});
    assert.equal(await intake(f.event,f),'confirmed');
    const rival={...comment,id:900,body:'claim',user:{login:'rival',type:'User'}};
    f.history.push(rival);
    assert.equal(await intake({...f.event,comment:rival,sender:rival.user},f),'assignment-conflict');
    assert.equal(f.writes.length,2);
  }
  const f=mock();f.issue.labels=[];assert.equal(await intake(f.event,f),'not-starter');assert.equal(f.writes.length,0);
});
