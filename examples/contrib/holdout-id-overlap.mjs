// Each input is { schema: 'case-id-list@1', split: 'dev' or 'holdout', caseIds: [...] }.
// Compare exact strings only. Distinct IDs can still describe the same case.
function readIds(list, split) {
  if (list?.schema !== 'case-id-list@1' || list.split !== split || !Array.isArray(list.caseIds)) {
    throw new TypeError(`Expected a ${split} case-id-list@1`);
  }
  const ids = new Set();
  for (const id of list.caseIds) {
    if (typeof id !== 'string' || !id.trim()) throw new TypeError(`Invalid case ID in ${split}`);
    if (ids.has(id)) throw new TypeError(`Duplicate case ID in ${split}`);
    ids.add(id);
  }
  return ids;
}

export function holdoutIdOverlap(dev, holdout) {
  const devIds = readIds(dev, 'dev');
  const holdoutIds = readIds(holdout, 'holdout');
  const collisions = [...devIds].filter(id => holdoutIds.has(id)).sort();
  return {
    devCount: devIds.size,
    holdoutCount: holdoutIds.size,
    collisionCount: collisions.length,
    collisions,
  };
}
