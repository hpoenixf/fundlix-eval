// Read one bounded regular file using a single descriptor. Reject malformed
// UTF-8 rather than silently replacing bytes in the evidence with U+FFFD.
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

export async function readLocalJson(path, maxBytes) {
  // Keep existing support for explicit local symlink paths; check the opened
  // file itself, not a pathname that could change before the read.
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxBytes) throw Error('JSON_INPUT_NOT_BOUNDED_FILE');
    const bytes = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > maxBytes) throw Error('JSON_INPUT_NOT_BOUNDED_FILE');
    try {
      // Preserve JSON.parse's existing BOM rejection. Do not normalize bytes.
      return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset)));
    } catch {
      throw Error('JSON_INPUT_NOT_UTF8_JSON');
    }
  } finally {
    await file.close();
  }
}
