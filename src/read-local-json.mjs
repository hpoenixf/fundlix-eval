// Read one bounded regular file using a single descriptor. Reject malformed
// UTF-8 rather than silently replacing bytes in the evidence with U+FFFD.
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

// JSON.parse accepts repeated object members, keeping the last value. For
// signed protocol inputs, reject that cross-parser ambiguity. Call only after
// JSON.parse succeeds; then string tokens followed by a colon are object keys.
export function rejectDuplicateJsonKeys(text) {
  const levels=[];
  for(const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|[{}\[\]]/gu)){
    const value=token[0];
    if(value==='{')levels.push(new Set());
    else if(value==='[')levels.push(null);
    else if(value==='}'||value===']')levels.pop();
    else{
      let next=token.index+value.length;
      while(next<text.length&&/[ \t\r\n]/u.test(text[next]))next++;
      if(text[next]!==':')continue;
      const keys=levels.at(-1),key=JSON.parse(value);
      if(!keys||keys.has(key))throw Error('JSON_INPUT_DUPLICATE_KEY');
      keys.add(key);
    }
  }
}

export async function readLocalJson(path, maxBytes, {rejectDuplicateKeys=false}={}) {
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
      const text=new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset));
      const parsed=JSON.parse(text);
      if(rejectDuplicateKeys)rejectDuplicateJsonKeys(text);
      return parsed;
    } catch (error) {
      if(error?.message==='JSON_INPUT_DUPLICATE_KEY')throw error;
      throw Error('JSON_INPUT_NOT_UTF8_JSON');
    }
  } finally {
    await file.close();
  }
}
