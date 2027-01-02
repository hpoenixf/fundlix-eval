// Compare two local annotation exports. No model judgment or reference labels.
import { isMain } from '../src/is-main.mjs';
import { stat } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { check } from '../src/evidence-identity.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { validatePacket } from './form.mjs';
import { agreement, labels } from './report.mjs';

const fields = (value, names) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === names.length &&
  names.every((key) => Object.hasOwn(value, key));

function votes(packet, pin, doc) {
  check(
    fields(doc, ['schema', 'packetSha256', 'records']) &&
      doc.schema === 'fundlix-independent-review@1' &&
      doc.packetSha256 === pin &&
      Array.isArray(doc.records) &&
      doc.records.length === packet.items.length,
    'WRONG_PACKET'
  );
  return doc.records.map((record, i) => {
    check(
      fields(record, ['ticket', 'verdict', 'reason']) &&
        record.ticket === packet.items[i].ticket &&
        (record.verdict === null || labels.includes(record.verdict)) &&
        (record.reason === null ||
          (typeof record.reason === 'string' &&
            record.reason.isWellFormed() &&
            !record.reason.includes('\0'))),
      'INVALID_RECORD'
    );
    return record.reason?.trim() ? record.verdict : null;
  });
}

export function compareReaders(packet, left, right) {
  const pin = validatePacket(packet);
  const a = votes(packet, pin, left);
  const b = votes(packet, pin, right);
  const rows = a.map((first, i) => ({ first, second: b[i] }));
  const followUp = { missingFirst: [], missingSecond: [], disagreements: [] };
  rows.forEach(({ first, second }, i) => {
    if (!first) followUp.missingFirst.push(i + 1);
    if (!second) followUp.missingSecond.push(i + 1);
    if (first && second && first !== second) followUp.disagreements.push(i + 1);
  });
  return {
    schema: 'fundlix-reader-agreement@1',
    planned: rows.length,
    ...agreement(rows, 'first', 'second'),
    followUp,
    // Paths alone cannot distinguish a copied file from two separately saved ballots.
    // Matching records are a cue to check provenance, never evidence about who voted.
    annotationComparison: !a.some(Boolean) && !b.some(Boolean)
      ? 'no-complete-vote'
      : isDeepStrictEqual(left.records, right.records) ? 'identical-records' : 'different-records',
    reviewerIndependence: 'unverified'
  };
}

if (isMain(import.meta)) {
  try {
    const files = process.argv.slice(2);
    check(files.length === 3, 'USAGE');
    const [a, b] = await Promise.all(files.slice(1).map((f) => stat(f, { bigint: true })));
    check(a.dev !== b.dev || a.ino !== b.ino, 'SAME_EXPORT_FILE');
    const docs = await Promise.all(files.map(async (f) => (await readJson(f)).doc));
    process.stdout.write(selectionJson(compareReaders(...docs)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error?.message) ? error.message : 'REVIEW_READ_FAILED');
    process.exitCode = 2;
  }
}
