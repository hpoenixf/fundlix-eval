import { isMain } from '../src/is-main.mjs';
import { digest, hash, check } from '../src/evidence-identity.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

// Deliberately scripted values exercise accounting. No provider or people participated.
export function example() {
  const p = 'supported',
    c = 'contradicted',
    u = 'unsupported',
    i = 'indeterminate',
    n = null;
  const examples = [
    ['dev-a', 'paraphrase', 'standard', p, p, n, p, p],
    ['dev-b', 'abstention', 'high', u, u, n, u, u],
    ['test-a', 'paraphrase', 'standard', p, p, n, p, p],
    ['test-b', 'abstention', 'standard', p, p, n, p, i],
    ['test-c', 'period', 'high', c, c, n, p, p],
    ['test-d', 'period', 'high', u, c, c, c, c],
    ['test-e', 'scope', 'high', u, u, n, u, n],
    ['test-f', 'scope', 'high', u, p, n, p, p],
    ['test-g', 'abstention', 'high', i, i, n, i, i],
    ['test-h', 'paraphrase', 'standard', p, n, n, p, p],
    ['test-i', 'scope', 'high', u, u, n, i, i],
    ['test-j', 'period', 'high', n, n, n, n, n]
  ];
  const plan = {
    schema: 'fundlix-calibration-plan@1',
    population: 'synthetic-fixture',
    judge: {
      modelRevision: 'fictional-judge-v1',
      promptSha256: hash('synthetic instructions'),
      rubricSha256: hash('synthetic criteria'),
      settingsSha256: hash('synthetic settings')
    },
    policySha256: null,
    reviewers: ['fixture-r1', 'fixture-r2', 'fixture-arbiter'],
    items: examples.map(([id, stratum, risk], index) => ({
      id,
      stratum,
      risk,
      family: id,
      split: id.startsWith('dev') ? 'development' : 'holdout',
      firstOrder: index % 2 ? 'BA' : 'AB',
      answerSha256: hash(id + ' answer'),
      sourcesSha256: hash(id + ' sources')
    }))
  };
  const votes = {
    schema: 'fundlix-calibration-votes@1',
    planSha256: digest(plan),
    items: examples
      .slice(0, -1)
      .map(([id, , , first, second, arbitration, ab, ba]) => ({
        id,
        first,
        second,
        arbitration,
        ab,
        ba
      }))
  };
  return { plan, votes };
}
if (isMain(import.meta)) {
  const key = process.argv[2];
  check(['plan', 'votes'].includes(key), 'USAGE');
  process.stdout.write(selectionJson(example()[key]));
}
