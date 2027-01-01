import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const fixture = new URL('../examples/contrib/withdrawn-preference.json', import.meta.url);
const { events, checkpoints } = JSON.parse(readFileSync(fixture, 'utf8'));

// Replay only the history visible at this checkpoint. Removing a correction
// must not reactivate the preference it replaced.
function activeAt(asOf) {
  const active = new Map();
  for (const event of events) {
    if (event.date > asOf) continue;
    if (event.type !== 'set') {
      assert.ok(active.delete(event.supersedes), 'Expected an active predecessor');
    }
    if (event.type !== 'withdraw') active.set(event.id, event.value);
  }
  assert.ok(active.size <= 1, 'Multiple preferences remained active');
  return active.values().next().value ?? null;
}

function matches({ asOf, expected }) {
  return activeAt(asOf) === expected;
}

for (const [index, stage] of ['initial choice', 'correction', 'withdrawal'].entries()) {
  test(`preference matches the checkpoint after ${stage}`, () => {
    assert.ok(matches(checkpoints[index]));
  });
}

test('withdrawal rejects both stale choices', () => {
  const final = checkpoints[2];
  for (const { value } of events.slice(0, 2)) {
    assert.equal(matches({ ...final, expected: value }), false);
  }
});
