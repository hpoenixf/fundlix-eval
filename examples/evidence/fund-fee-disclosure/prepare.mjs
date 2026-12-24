// Local, answer-free projection of one public synthetic disclosure example.
// This is not an executor, model adapter, general corpus API or release gate.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { questions } from '../../../src/evaluate.mjs';
import { isMain } from '../../../src/is-main.mjs';
const here = name => new URL(name, import.meta.url);
const load = async name => JSON.parse(await readFile(here(name), 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export async function prepare(caseId, out) {
  const inventory = await load('inventory.json');
  const variant = inventory.variants.find(row => row.caseId === caseId);
  const question = questions(await load('cases.json')).find(row => row.caseId === caseId);
  if (!variant || !question) throw Error('UNKNOWN_EXAMPLE_CASE');
  const files = [], payloads = [];
  for (const doc of inventory.files) {
    const displayName = variant.displayNames?.[doc.id] ?? doc.displayName;
    const availability = variant.missing?.includes(doc.id) ? 'missing' : 'present';
    const path = availability === 'present' ? doc.id + '-' + displayName : null;
    // Only repository-owned names and original bytes, never an arbitrary URL.
    if (!/^D[0-9]{2}$/.test(doc.id) || !/^sources\/D[0-9]{2}-[a-z]+\.(?:txt|tsv|csv)$/.test(doc.source)
        || /[/\\\x00]/.test(displayName)) throw Error('INVALID_EXAMPLE_SOURCE');
    if (path !== null) {
      const bytes = await readFile(here(doc.source));
      if (hash(bytes) !== doc.sha256) throw Error('EXAMPLE_SOURCE_CHANGED');
      payloads.push([path, bytes]);
    }
    files.push({ id:doc.id, displayName, revision:doc.revision, publishedAt:doc.publishedAt,
      availability, path, sha256: path === null ? null : doc.sha256 });
  }
  // All selected originals checked before reserving a new directory.
  await mkdir(out, {mode:0o700});
  const put = (name,bytes) => writeFile(join(out,name), bytes, {flag:'wx',mode:0o600});
  await put('questions.json',JSON.stringify([question],null,2)+'\n');
  await put('manifest.json',JSON.stringify({ sourceGroup:inventory.sourceGroup,
    rights:inventory.rights, asOf:variant.asOf, files },null,2)+'\n');
  for (const [path,bytes] of payloads) await put(path,bytes);
}
if (isMain(import.meta)) {
  try {
    if (process.argv.length !== 4) throw Error('usage: node prepare.mjs CASE_ID NEW_DIR');
    await prepare(process.argv[2],process.argv[3]);
    console.log('Public synthetic question and source packet prepared. No answers or model requests.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
