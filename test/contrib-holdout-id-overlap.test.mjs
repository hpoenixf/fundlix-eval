import assert from 'node:assert/strict';
import test from 'node:test';
import { holdoutIdOverlap } from '../examples/contrib/holdout-id-overlap.mjs';

const dev = { schema: 'case-id-list@1', split: 'dev', caseIds: ['Z', 'A', 'B'] };
const holdout = { schema: 'case-id-list@1', split: 'holdout', caseIds: ['a', 'C'] };

test('disjoint IDs stay distinct even when they differ only in case', () => {
  assert.deepEqual(holdoutIdOverlap(dev, holdout), {
    devCount: 3, holdoutCount: 2, collisionCount: 0, collisions: [],
  });
});

test('reports a copied ID once and returns only counts and matching IDs', () => {
  const copied = { ...holdout, caseIds: ['C', 'Z'], get cases() { assert.fail('read corpus'); } };
  assert.deepEqual(holdoutIdOverlap(dev, copied), {
    devCount: 3, holdoutCount: 2, collisionCount: 1, collisions: ['Z'],
  });
});

test('sorts collisions independently of input order', () => {
  const result = holdoutIdOverlap(dev, { ...holdout, caseIds: ['Z', 'B', 'A'] });
  assert.deepEqual(result.collisions, ['A', 'B', 'Z']);
  assert.deepEqual(dev.caseIds, ['Z', 'A', 'B']);
});

test('rejects duplicates within either split even when the lists are disjoint', () => {
  assert.throws(() => holdoutIdOverlap({ ...dev, caseIds: ['A', 'A'] }, holdout), /Duplicate/);
  assert.throws(() => holdoutIdOverlap(dev, { ...holdout, caseIds: ['C', 'C'] }), /Duplicate/);
});

test('refuses unknown versions, swapped labels and malformed IDs', () => {
  assert.throws(() => holdoutIdOverlap({ ...dev, schema: 'case-id-list@2' }, holdout), TypeError);
  assert.throws(() => holdoutIdOverlap(dev, { ...holdout, schema: 'case-id-list@2' }), TypeError);
  assert.throws(() => holdoutIdOverlap(holdout, dev), TypeError);
  for (const caseIds of [null, 'A', [' '], [42]]) {
    assert.throws(() => holdoutIdOverlap(dev, { ...holdout, caseIds }), TypeError);
  }
});
