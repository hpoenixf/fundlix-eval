// Content identity for public offline evidence; independent of any historical pilot.
import { createHash } from 'node:crypto';
import { selectionJson } from './selection-plan.mjs';

export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const digest = (data) => hash(selectionJson(data));
export function check(ok, code) {
  if (!ok) throw Error(code);
}
export const hex = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
