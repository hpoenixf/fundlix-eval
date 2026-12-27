import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { auditCitationSpan } from '../examples/contrib/citation-span-audit.mjs';

const sha256 = text => createHash('sha256').update(text).digest('hex');
const document = Buffer.from('甲乙丙丁');
const digest = sha256('乙丙');

test('matches a Chinese span by byte offset and returns metadata only', () => {
  assert.deepEqual(auditCitationSpan(document, 3, 9, digest), {
    code: 'MATCH', start: 3, end: 9, byteLength: 6,
  });
});

test('rejects character indices, truncated code points and malformed bytes', () => {
  for (const [start, end] of [[1, 3], [3, 8], [4, 9]]) {
    assert.deepEqual(auditCitationSpan(document, start, end, digest), { code: 'INVALID_UTF8' });
  }
  assert.equal(auditCitationSpan(Uint8Array.of(0xff), 0, 1, digest).code, 'INVALID_UTF8');
});

test('distinguishes a different citation from invalid offsets', () => {
  assert.deepEqual(auditCitationSpan(document, 3, 9, sha256('甲乙')), {
    code: 'DIGEST_MISMATCH', start: 3, end: 9, byteLength: 6,
  });
  for (const [start, end] of [[0, 13], [-1, 9], [3, 3], [9, 3], [0.5, 3], [0, NaN]]) {
    assert.deepEqual(auditCitationSpan(document, start, end, digest), { code: 'INVALID_RANGE' });
  }
});

test('uses offsets relative to the supplied view and allows its exclusive end', () => {
  const view = new TextEncoder().encode('A🌙').subarray(1);
  assert.equal(auditCitationSpan(view, 0, 4, sha256('🌙').toUpperCase()).code, 'MATCH');
});

test('rejects text in place of bytes and malformed digest input', () => {
  assert.equal(auditCitationSpan('abc', 0, 3, digest).code, 'INVALID_INPUT');
  assert.equal(auditCitationSpan(document, 0, 3, 'bad').code, 'INVALID_INPUT');
});
