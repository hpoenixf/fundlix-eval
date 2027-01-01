import assert from 'node:assert/strict';
import test from 'node:test';
import { heldFixtureIds } from '../examples/contrib/fixture-rights-lint.mjs';

const example = Object.freeze({
  id: 'orchard', source: 'authored-synthetic', license: 'MIT', attribution: 'Demo orchard team',
});

test('accepts complete synthetic metadata without changing it', () => {
  assert.deepEqual(heldFixtureIds(Object.freeze([example])), []);
});

test('reports only IDs for missing or unsupported metadata', () => {
  assert.deepEqual(heldFixtureIds([
    example,
    { ...example, id: 'missing', license: undefined },
    { ...example, id: 'external', source: 'unknown-third-party' },
    { ...example, id: 'blank', attribution: '  ' },
    { ...example, id: 'absent', attribution: undefined },
    { ...example, id: 'unsupported', license: 'MIT-Extra-1.0' },
  ]), ['missing', 'external', 'blank', 'absent', 'unsupported']);
});

test('holds a duplicate ID once in first appearance order', () => {
  assert.deepEqual(heldFixtureIds([
    example, { ...example, id: 'brook', source: null }, { ...example },
  ]), ['orchard', 'brook']);
});

test('rejects records that cannot be identified', () => {
  for (const id of [undefined, 3, '  ', ' orchard']) {
    assert.throws(() => heldFixtureIds([{ ...example, id }]), /fixture ID/);
  }
});
