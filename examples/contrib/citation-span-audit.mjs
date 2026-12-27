import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';

/** Check a nonempty [start, end) byte range without returning the cited text. */
export function auditCitationSpan(bytes, start, end, expectedSha256) {
  if (!(bytes instanceof Uint8Array) || typeof expectedSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(expectedSha256)) {
    return { code: 'INVALID_INPUT' };
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || start >= end || end > bytes.length) {
    return { code: 'INVALID_RANGE' };
  }

  // Fatal decoding rejects both partial code points and malformed sequences.
  // Validate just the cited bytes, without building a string from the document.
  const span = bytes.subarray(start, end);
  if (!isUtf8(span)) return { code: 'INVALID_UTF8' };
  const digest = createHash('sha256').update(span).digest('hex');
  return {
    code: digest === expectedSha256.toLowerCase() ? 'MATCH' : 'DIGEST_MISMATCH',
    start, end, byteLength: span.length,
  };
}
