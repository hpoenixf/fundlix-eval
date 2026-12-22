import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLocalJson } from '../src/read-local-json.mjs';

test('bounded reader validates the opened file and preserves the original JSON encoding contract', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fundlix-json-reader-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'test.json');
  const data = Buffer.from('"汉字�"');
  await writeFile(file, data);
  assert.equal(await readLocalJson(file, data.length), '汉字�');
  await assert.rejects(readLocalJson(file, data.length - 1), /JSON_INPUT_NOT_BOUNDED_FILE/);
  await assert.rejects(readLocalJson(dir, 1024), /JSON_INPUT_NOT_BOUNDED_FILE/);
  // Old JSON.parse(Buffer.toString('utf8')) rejected a leading BOM. Keep it.
  await writeFile(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), data]));
  await assert.rejects(readLocalJson(file, 1024), /JSON_INPUT_NOT_UTF8_JSON/);
  await writeFile(file, Buffer.from([0x22, 0xc0, 0xaf, 0x22]));
  await assert.rejects(readLocalJson(file, 1024), /JSON_INPUT_NOT_UTF8_JSON/);
});
