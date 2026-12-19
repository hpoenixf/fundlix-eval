import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

// Checks docs/starter/prompt-bytes.md: every byte count and hash it gives, and the positive and negative cases.
// The fixtures are fictional and live only in a scratch folder that is removed after the tests.

const QUESTION = '这只基金的费率是多少？café';
const HASH = '13d095c297d6ed2d64c3040304804d6a82b7a32a43036a342def0ffcbdfc70ab';
const guide = readFileSync(new URL('../docs/starter/prompt-bytes.md', import.meta.url), 'utf8');
const scratch = mkdtempSync(join(tmpdir(), 'prompt-bytes-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const write = (name, bytes) => {
  const file = join(scratch, name);
  writeFileSync(file, bytes);
  return file;
};

test('the example question has Chinese text and a precomposed é, and the guide shows it exactly', () => {
  assert.match(QUESTION, /\p{Script=Han}/u);
  assert.ok(QUESTION.includes('\u00e9'));
  assert.ok(guide.includes('```text\n' + QUESTION + '\n```'));
});

test('the guide gives the true byte length and SHA-256 of the example', () => {
  const bytes = readFileSync(write('question.txt', Buffer.from(QUESTION, 'utf8')));
  assert.equal(bytes.length, 38);
  assert.equal(sha256(bytes), HASH);
  assert.ok(guide.includes('it is 38 bytes'));
  assert.ok(guide.includes('```text\n' + HASH + '\n```'));
});

test('identical copies have matching hashes', () => {
  const original = write('original.txt', Buffer.from(QUESTION, 'utf8'));
  const copy = join(scratch, 'copy.txt');
  copyFileSync(original, copy);
  const rewritten = write('rewritten.txt', Buffer.from(QUESTION, 'utf8'));
  assert.equal(sha256(readFileSync(copy)), HASH);
  assert.equal(sha256(readFileSync(rewritten)), HASH);
});

test('a newline at the end changes the bytes and the hash', () => {
  const bytes = readFileSync(write('newline.txt', Buffer.from(QUESTION + '\n', 'utf8')));
  assert.equal(bytes.length, 39);
  assert.notEqual(sha256(bytes), HASH);
  assert.ok(guide.includes('| 39 | starts `' + sha256(bytes).slice(0, 8) + '`: different |'));
});

test('a canonically equivalent decomposed accent changes the bytes and the hash', () => {
  const decomposed = QUESTION.normalize('NFD');
  assert.notEqual(decomposed, QUESTION);
  assert.equal(decomposed.normalize('NFC'), QUESTION);
  assert.ok(decomposed.endsWith('e\u0301'));
  const bytes = readFileSync(write('decomposed.txt', Buffer.from(decomposed, 'utf8')));
  assert.equal(bytes.length, 39);
  assert.notEqual(sha256(bytes), HASH);
  assert.ok(guide.includes('| 39 | starts `' + sha256(bytes).slice(0, 8) + '`: different |'));
});

test('the guide hashes a Buffer read without an encoding and does not call a different hash tampering', () => {
  assert.ok(guide.includes("readFileSync('question.txt'); // a Buffer"));
  assert.ok(guide.includes("createHash('sha256').update(bytes)"));
  assert.match(guide, /does \*\*not\*\* say by itself that somebody tampered/);
});
