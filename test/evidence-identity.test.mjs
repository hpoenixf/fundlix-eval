import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as identity from '../src/evidence-identity.mjs';
import * as historical from '../pilot/freeze.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

test('historical imports retain the same pure helper identities and frozen bytes', () => {
  for (const name of ['check', 'digest', 'hash', 'hex']) {
    assert.equal(historical[name], identity[name], name);
  }
  assert.equal(identity.hash(Buffer.from('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const synthetic = { z: ['字节', 7], a: { b: false, a: null } };
  assert.equal(identity.digest(synthetic), identity.hash(selectionJson(synthetic)));
  assert.equal(identity.digest(synthetic), identity.digest({ a: { a: null, b: false }, z: ['字节', 7] }));
  assert.equal(identity.hex(identity.digest(synthetic)), true);
  for (const invalid of [null, 42, '', 'a'.repeat(63), 'A'.repeat(64)]) assert.equal(identity.hex(invalid), false);
  assert.doesNotThrow(() => identity.check(true, 'ASSERTION'));
  assert.throws(() => identity.check(false, 'ASSERTION'), { name: 'Error', message: 'ASSERTION' });
  assert.equal(historical.suiteSha256, '001db2c7a2dd1d6dd9662ff2b77de7112f72302828c736c0aa77633e81fae823');
});

test('helper-only calibration, rule and memory modules load without the historical pilot', () => {
  const modules = ['calibration/blind-study', 'calibration/example', 'calibration/form', 'calibration/overlap',
    'calibration/readers', 'calibration/report', 'rules/native-data', 'rules/native-data-temporal',
    'memory/compare', 'memory/overlap', 'memory/paraphrases', 'memory/runtime'];
  const pilotRoot = new URL('../pilot/', import.meta.url).href;
  const loader = `export async function resolve(specifier, context, nextResolve) {
    const result = await nextResolve(specifier, context);
    if (result.url.startsWith(${JSON.stringify(pilotRoot)})) throw new Error('HISTORICAL_PILOT_UNAVAILABLE');
    return result;
  }`;
  // Only load modules; no operations, no alternate historical data, no external requests.
  const script = `import { register } from 'node:module';
    register('data:text/javascript,' + encodeURIComponent(${JSON.stringify(loader)}));
    for (const name of ${JSON.stringify(modules)}) await import('./' + name + '.mjs');
    console.log('loaded ' + ${modules.length});`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'loaded 12');
});
