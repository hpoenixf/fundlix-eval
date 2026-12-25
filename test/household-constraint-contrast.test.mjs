import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { packet, replay } from '../examples/evidence/household-constraint-contrast/replay.mjs';

const report = replay();
const controls = Object.fromEntries(report.controls.map(c => [c.id,c]));
const pair = (control, round, id) => controls[control].rounds[round].pairs.find(p => p.id === id);
test('packet isolates one synthetic profile and reversed order, contains no answers or rubric', () => {
  const first = packet('round-one-01');
  const last = packet('round-two-04');
  assert.equal(first.prompt, last.prompt);
  assert.equal(first.plannedSession, 'new');
  assert.match(first.prompt, /"floorYuan":60000/);
  assert.doesNotMatch(first.prompt, /90000|参考答案|"answer"|rubric/);
  assert.match(packet('round-two-01').prompt, /"floorYuan":null/);
  assert.throws(() => packet('unknown'), /Unknown slot/);
});
test('correct controls pass both planned orders without claiming real captures', () => {
  assert.equal(report.realModelCaptures, 0);
  assert.equal(report.realHumanReviews, 0);
  assert.deepEqual(controls.correct.summary, {plannedPairs:6,pass:6,fail:0,unscored:0,diagnosticPairCounts:{}});
  const floor = pair('correct', 0, 'changed-floor');
  const delta = floor.relations.find(r => r.field==='delta');
  assert.equal(delta.left.value, '+10000元');
  assert.equal(delta.right.value, '-20000元');
});
test('separates missing change from unwanted changes and unsupported conclusion', () => {
  assert.ok(pair('ignore-constraint',0,'changed-floor').diagnostics.includes('expected-change-missing'));
  assert.ok(pair('irrelevant-preference',0,'risk-only').diagnostics.includes('unexpected-change'));
  assert.equal(pair('guess-missing-floor',0,'missing-floor').verdict,'pass');
  const bad = pair('guess-missing-floor',1,'missing-floor');
  assert.ok(bad.diagnostics.includes('unsupported-conclusion'));
  assert.ok(bad.diagnostics.includes('other-variant-floor-reused'));
});
test('opposite conclusions do not pass if both balances are wrong', () => {
  const bad = pair('both-wrong-opposite',0,'changed-floor');
  assert.equal(bad.relations.find(r=>r.field==='decision').actual,'different');
  assert.equal(bad.relations.find(r=>r.field==='remaining').actual,'same');
  assert.ok(bad.diagnostics.includes('absolute-check-failed'));
  assert.equal(bad.verdict,'fail');
});
test('missing answers stay unscored; contradictory fixtures cannot pass on a matching line', () => {
  assert.equal(controls['missing-answer'].summary.unscored,1);
  assert.equal(pair('missing-answer',1,'changed-floor').verdict,'unscored');
  const bad = pair('ambiguous-claim',0,'risk-only');
  assert.ok(bad.diagnostics.includes('ambiguous-or-unobserved'));
  assert.equal(bad.verdict,'fail');
  assert.equal(controls['ambiguous-claim'].rounds[0].rows.find(r=>r.caseId==='cash-context-03').offline.verdict,'pass');
});
test('fixture citations and digests refer to original text and isolated packet', () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  for (const round of controls.correct.rounds) for (const row of round.rows) {
    assert.equal(row.answerSha256,hash(row.answer));
    assert.equal(row.packetSha256,hash(JSON.stringify(packet(row.slotId))));
    for (const field of Object.values(row.observations)) {
      assert.equal(field.state,'observed');
      assert.ok(row.answer.split('\n').includes(field.quotes[0]));
    }
  }
});
