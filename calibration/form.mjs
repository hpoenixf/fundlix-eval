import { readFileSync } from 'node:fs';
import { isMain } from '../src/is-main.mjs';
import { check, digest } from '../src/evidence-identity.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

const text = (value) =>
  typeof value === 'string' && value.isWellFormed() && value.trim() && !value.includes('\0');
const exact = (row, fields) =>
  row &&
  typeof row === 'object' &&
  !Array.isArray(row) &&
  Object.keys(row).length === fields.length &&
  fields.every((k) => Object.hasOwn(row, k));

export function validatePacket(packet) {
  check(
    exact(packet, ['items', 'rubric']) &&
      text(packet.rubric) &&
      Array.isArray(packet.items) &&
      packet.items.length,
    'BLIND_PACKET'
  );
  const tickets = new Set();
  for (const item of packet.items) {
    check(
      exact(item, ['ticket', 'task', 'candidate', 'verdict', 'reason']) &&
        typeof item.ticket === 'string' &&
        /^[a-f0-9]{24}$/.test(item.ticket) &&
        !tickets.has(item.ticket) &&
        text(item.task) &&
        text(item.candidate) &&
        item.verdict === null &&
        item.reason === null,
      'BLIND_ITEM'
    );
    tickets.add(item.ticket);
  }
  return digest(packet);
}

export function render(packet) {
  const packetSha256 = validatePacket(packet);
  const json = JSON.stringify({ packetSha256, ...packet }).replaceAll(
    '<',
    '\\u003c'
  );
  const html = readFileSync(new URL('./review.html', import.meta.url), 'utf8');
  return html.replace('<!--PACKET-->', () => json);
}

if (isMain(import.meta)) {
  check(process.argv.length === 3, 'USAGE');
  process.stdout.write(render((await readJson(process.argv[2])).doc));
}
