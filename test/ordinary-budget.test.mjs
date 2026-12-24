import test from 'node:test';
import assert from 'node:assert/strict';
import { ordinaryBudget, reportedCost, quoteReservation, ordinaryAdmission, buildSlotReservation, slotExposure } from '../src/ordinary-budget.mjs';
const tariff={model:'fixture/model',sourceSha256:'a'.repeat(64),shortMaxInputTokens:1000,
  short:{inputMicrosPerMillion:1000000,outputMicrosPerMillion:2000000},
  long:{inputMicrosPerMillion:2000000,outputMicrosPerMillion:3000000}};
const config={schema:'fundlix-eval-ordinary-budget@1',ordinaryPlanMicrosUsd:3000000,totalCapMicrosUsd:5000000,releaseReservedMicrosUsd:2000000,tariffs:[tariff]};
test('tariff estimate uses the long rate for the full request, not only the excess',()=>{
  const policy=ordinaryBudget(config);
  assert.equal(policy.ordinaryLimitMicrosUsd,3000000);
  assert.equal(reportedCost(policy,'fixture/model',{input:1000,output:100,cached:10}).estimatedMicrosUsd,1200);
  assert.equal(reportedCost(policy,'fixture/model',{input:1001,output:100,cached:0}).estimatedMicrosUsd,2302);
  assert.equal(reportedCost(policy,'fixture/model',{input:null,output:100,cached:0}),null);
  assert.equal(reportedCost(policy,'fixture/model',{input:100,output:10,cached:101}),null);
  assert.equal(reportedCost(policy,'fixture/wrong',{input:100,output:10}),null);
});
test('ordinary admission reserves release amount, rejects unknowns and computes an integer conservative bound',()=>{
  const policy=ordinaryBudget(config),model=tariff.model;
  const bound={maxInputTokens:1001,maxOutputTokens:100,maxRequests:2,wireLimitProofSha256:'c'.repeat(64)};
  assert.deepEqual(quoteReservation(policy,model,bound),{maximumMicrosUsd:4604,sourceSha256:tariff.sourceSha256,wireLimitProofSha256:bound.wireLimitProofSha256});
  assert.equal(ordinaryAdmission(policy,{ordinaryExposureMicrosUsd:2995396,releaseExposureMicrosUsd:0},model,bound).allowed,true);
  assert.equal(ordinaryAdmission(policy,{ordinaryExposureMicrosUsd:2995397,releaseExposureMicrosUsd:0},model,bound).reason,'ORDINARY_BUDGET_EXHAUSTED');
  // Even if release actual exposure is known to be greater, ordinary cannot
  // borrow from that lane to reach the user's total cap.
  const tight=ordinaryAdmission(policy,{ordinaryExposureMicrosUsd:1998000,releaseExposureMicrosUsd:3000000},model,bound);
  assert.equal(tight.ordinaryLimitMicrosUsd,2000000);assert.equal(tight.allowed,false);
  assert.equal(ordinaryAdmission(policy,{ordinaryExposureMicrosUsd:0,releaseExposureMicrosUsd:null},model,bound).reason,'UNBOUNDED_OR_UNKNOWN_EXPOSURE');
  assert.equal(ordinaryAdmission(policy,{ordinaryExposureMicrosUsd:0,releaseExposureMicrosUsd:0},model,{...bound,maxOutputTokens:null}).allowed,false);
  assert.equal(ordinaryAdmission(policy,{ordinaryExposureMicrosUsd:0,releaseExposureMicrosUsd:0},model,{...bound,wireLimitProofSha256:'no-proof'}).allowed,false);
  assert.throws(()=>ordinaryBudget({...config,tariffs:[tariff,tariff]}),/INVALID_TARIFF/);
  assert.throws(()=>ordinaryBudget({...config,releaseReservedMicrosUsd:5000001}),/INVALID_BUDGET_POLICY/);
});

test('one original reservation carries unresolved cost across days and charges cross-midnight verified usage conservatively',()=>{
  const policy=ordinaryBudget(config),bound={maxInputTokens:1000,maxOutputTokens:256,maxRequests:1,wireLimitProofSha256:'c'.repeat(64)};
  const start=Date.parse('2026-12-22T15:59:00Z'),settled=Date.parse('2026-12-22T16:01:00Z');
  const held=buildSlotReservation(policy,tariff.model,bound,{policySha256:'a'.repeat(64),externalExposureSha256:'b'.repeat(64),
    releaseBoundProofSha256:'d'.repeat(64),registrySha256:'e'.repeat(64),reservedAtMs:start,dayOffsetMinutes:480},
    {ordinaryExposureMicrosUsd:0,releaseExposureMicrosUsd:0,releaseHardCapMicrosUsd:2000000});
  assert.deepEqual(slotExposure(held,tariff.model,256,{usage:null},settled+3*86400000,480),{amountMicrosUsd:1512,unresolved:true});
  const observed={usage:{input:300,output:10,cached:0},settledAtMs:settled};
  assert.deepEqual(slotExposure(held,tariff.model,256,observed,settled-1,480),{amountMicrosUsd:1512,unresolved:true});
  assert.deepEqual(slotExposure(held,tariff.model,256,observed,settled+60000,480),{amountMicrosUsd:320,unresolved:false});
  assert.deepEqual(slotExposure(held,tariff.model,256,observed,settled+86400000,480),{amountMicrosUsd:0,unresolved:false});
  assert.throws(()=>slotExposure(held,tariff.model,256,observed,settled+60000,0),/BUDGET_CALENDAR_CHANGED/);
  assert.throws(()=>slotExposure(held,tariff.model,256,{...observed,usage:{input:1001,output:10,cached:0}},settled+60000,480),/BUDGET_WIRE_BOUND_MISMATCH/);
});
