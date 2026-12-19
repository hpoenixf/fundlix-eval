import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, eligible } from '../scripts/npm-release.mjs';

const pkg = JSON.parse(readFileSync('package.json'));
const tag = 'v' + pkg.version;
const missing = version => Response.json('version not found: ' + version, {status:404});

test('only the exact stable tag, scoped name and public repository match', () => {
  validate(pkg, tag);
  for (const invalid of [pkg.version, 'v01.2.3', 'v1.2.3-next', 'v1.2.3+dev', 'v9.8.7', 'main'])
    assert.throws(() => validate(pkg, invalid));
  assert.throws(() => validate({...pkg, version:'1.2.3-next'}, 'v1.2.3-next'));
  assert.throws(() => validate({...pkg, name:'@fundlix/other'}, tag));
  assert.throws(() => validate({...pkg, repository:{url:'other'}}, tag));
});

test('existing versions, release baseline and downgrades never qualify', async () => {
  assert.equal(await eligible('1.2.3', async () => Response.json({})), false);
  assert.equal(await eligible('0.2.0', async () => missing('0.2.0')), false);
  const response = version => async url => url.endsWith('/latest') ?
    Response.json({name:pkg.name,version}) : missing('1.2.3');
  assert.equal(await eligible('1.2.3', response('1.2.4')), false);
  assert.equal(await eligible('1.2.3', response('1.2.2')), true);
});

test('only an exact npm version 404 is absence', async () => {
  for (const status of [301,401,403,404,429,500,503])
    await assert.rejects(eligible('1.2.3',async () => new Response('error',{status})));
  await assert.rejects(eligible('1.2.3',async () => missing('2.0.0')));
  await assert.rejects(eligible('1.2.3',async () => {throw Error('offline')}));
});

test('only the protected tag workflow can request a publishing identity', () => {
  const workflow = readFileSync('.github/workflows/publish.yml','utf8');
  assert.match(workflow, /^on:\n  push:\n    tags: \['v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+'\]\npermissions:/m);
  assert.doesNotMatch(workflow, /pull_request|workflow_dispatch|self-hosted|secrets\./);
  const [verify,publish] = workflow.split('\n  publish:\n');
  assert.doesNotMatch(verify,/id-token:/);
  assert.match(publish,/environment: npm-production/);
  assert.match(publish,/id-token: write/);
  assert.match(publish,/github.ref_protected/);
  assert.match(publish,/needs.verify.outputs.eligible/);
});
