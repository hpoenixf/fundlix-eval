import assert from 'node:assert/strict';
import test from 'node:test';
import { displayCaptureUsage } from '../examples/contrib/capture-usage-display.mjs';

test('only the synthetic summary reports that no model was called', () => {
  assert.equal(displayCaptureUsage({
    sourceType: 'synthetic-fixture',
    provider: { realRequests: 0, usage: 'not-applicable' }
  }), 'synthetic-fixture: no model called (synthetic)');
});

test('unknown operator usage stays unknown without reading private text', () => {
  const summary = {
    sourceType: 'operator-capture',
    provider: {
      realRequests: null, usage: 'unknown',
      get detail() { assert.fail('read provider detail'); }
    },
    get answer() { assert.fail('read answer'); },
    get provenance() { assert.fail('read provenance'); }
  };
  assert.equal(displayCaptureUsage(summary), 'operator-capture: not observed');
});

test('rejects contradictory or incomplete usage rather than inferring zero', () => {
  for (const [sourceType, realRequests, usage] of [
    ['operator-capture', 0, 'not-applicable'],
    ['operator-capture', 0, 'unknown'],
    ['operator-capture', null, 'not-applicable'],
    ['synthetic-fixture', null, 'unknown'],
    ['synthetic-fixture', '0', 'not-applicable'],
    ['other', 0, 'not-applicable']
  ]) {
    assert.throws(() => displayCaptureUsage({ sourceType, provider: { realRequests, usage } }), TypeError);
  }
  assert.throws(() => displayCaptureUsage({ sourceType: 'operator-capture' }), TypeError);
});
