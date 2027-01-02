import { readFileSync } from 'node:fs';
import { check, hash } from '../src/evidence-identity.mjs';
import { isMain } from '../src/is-main.mjs';
import { keyword, withFixture } from './runtime.mjs';
const bytes = readFileSync(new URL('./paraphrases-v1.json', import.meta.url));
const frozen = hash(bytes);
check(
  frozen === '89b427f209ed0c49bbf5b7f2e5eec47440afe2c3a656c7597b80fe30d9f163f8',
  'PARAPHRASES_CHANGED'
);
const { facts, questions } = JSON.parse(readFileSync(new URL('./fiction.json', import.meta.url)));
export const families = JSON.parse(bytes);
check(families.length === questions.length, 'FAMILY_COUNT');
export const prompts = families.flatMap(({ id, owner, field, day, expected, variants }, i) => {
  const original = questions[i];
  const current = facts.find(
    (f) => f[1] === owner && f[2] === field && f[3] <= day && (!f[4] || day < f[4])
  );
  check(
    [id, owner, field, day].every((v, j) => v === original[j]) &&
      (current?.[0] ?? null) === expected,
    'FAMILY_CHANGED'
  );
  check(
    variants.length === 2 &&
      new Set([original[4], ...variants]).size === 3 &&
      variants.some((q) => keyword(q) === q),
    'INVALID_VARIANTS'
  );
  return [original[4], ...variants].map((q, n) => {
    check(
      !facts.some((f) =>
        q
          .toLowerCase()
          .match(/[a-z]+/g)
          .includes(f[5].toLowerCase())
      ),
      'VALUE_LEAK'
    );
    return [id + '-' + n, owner, field, day, q];
  });
});
export function summarize(rows, mode) {
  const index = new Map(rows.map((row) => [row.id, row]));
  check(
    index.size === rows.length && rows.every((r) => prompts.some(([id]) => r.id === id)),
    'INVALID_OBSERVATIONS'
  );
  const pairs = { kept: 0, lost: 0, gained: 0, neither: 0, missing: 0 };
  const unnecessary = { observed: 0, improper: 0, missing: 0 };
  const risks = { foreign: 0, future: 0, expired: 0, offRetrieval: 0 };
  const observations = families.map(({ id, owner, day, expected }) => {
    const records = [0, 1, 2].map((n) => {
      const ids = index.get(id + '-' + n)?.[mode] ?? null;
      if (ids === null) {
        if (!expected) unnecessary.missing++;
        return null;
      }
      check(
        Array.isArray(ids) && ids.every((x) => facts.some((f) => f[0] === x)),
        'INVALID_RECORD'
      );
      const matched = facts.filter((f) => ids.includes(f[0]));
      if (matched.some((f) => f[1] !== owner)) risks.foreign++;
      if (matched.some((f) => f[3] > day)) risks.future++;
      if (matched.some((f) => f[4] && f[4] <= day)) risks.expired++;
      if (mode === 'off' && ids.length) risks.offRetrieval++;
      if (!expected) {
        unnecessary.observed++;
        if (ids.length) unnecessary.improper++;
      }
      return ids;
    });
    if (expected) {
      const [a, ...others] = records.map((r) => (r === null ? null : r.includes(expected)));
      for (const b of others)
        pairs[
          a === null || b === null
            ? 'missing'
            : a
              ? b
                ? 'kept'
                : 'lost'
              : b
                ? 'gained'
                : 'neither'
        ]++;
    }
    return { id, records };
  });
  return { pairs, unnecessary, risks, observations };
}
if (isMain(import.meta)) {
  const result = await withFixture(process.argv[2], async (run) => {
    const strategies = {};
    let revision;
    for (const strategy of ['field', 'literal', 'keyword']) {
      const capture = await run(strategy, null, prompts);
      revision = capture.revision;
      strategies[strategy] = {
        off: summarize(capture.rows, 'off'),
        on: summarize(capture.rows, 'on')
      };
    }
    return { frozen, revision, modelCalls: 0, families: families.length, strategies };
  });
  console.log(JSON.stringify(result, null, 2));
}
