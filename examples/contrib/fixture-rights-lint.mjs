/**
 * Check metadata only. A passing entry does not establish redistribution rights.
 * Each record needs a unique id, source 'authored-synthetic', license 'MIT'
 * (the only supported identifier) and nonblank attribution text.
 * Return each held ID once, in first appearance order.
 */
export function heldFixtureIds(records) {
  const seen = new Set();
  const held = new Set();
  for (const record of records) {
    const id = record?.id;
    if (typeof id !== 'string' || !id.trim() || id !== id.trim()) {
      throw new TypeError('Expected a nonblank fixture ID without surrounding whitespace');
    }
    if (seen.has(id) || record.source !== 'authored-synthetic' || record.license !== 'MIT' ||
        typeof record.attribution !== 'string' || !record.attribution.trim()) {
      held.add(id);
    }
    seen.add(id);
  }
  return [...seen].filter(id => held.has(id));
}
