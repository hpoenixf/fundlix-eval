// YYYY-MM-DDTHH:MM:SS, then an optional fraction of 1 to 3 digits, then Z or an offset ±HH:MM.
const TIMESTAMP =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function instant(value) {
  if (typeof value !== 'string') return null;
  const wallClock = TIMESTAMP.exec(value)?.[1];
  if (!wallClock) return null;
  // Date can roll 30 February over to 2 March, so the wall clock must come back unchanged.
  const check = new Date(`${wallClock}Z`);
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 19) !== wallClock) return null;
  return Date.parse(value);
}

/**
 * Compares the instant a question is asked "as of" with the instant a cited document
 * was published. Both must be timestamps in this grammar, with an explicit timezone:
 *   2026-01-04T09:00:00+08:00, 2026-01-04T01:00:00Z, 2026-01-04T01:00:00.250Z
 * More than 3 fraction digits, 24:00:00 and leap seconds (:60) are not accepted.
 * Returns only a code:
 *   ELIGIBLE       published at or before the as-of instant
 *   FUTURE_SOURCE  published after it
 *   UNKNOWN_TIME   a timestamp is missing, outside the grammar or not a real time
 * It says nothing about whether the citation supports the answer.
 */
export function checkCitationTime({ asOf, publishedAt } = {}) {
  const cutoff = instant(asOf);
  const published = instant(publishedAt);
  if (cutoff === null || published === null) return { code: 'UNKNOWN_TIME' };
  return { code: published > cutoff ? 'FUTURE_SOURCE' : 'ELIGIBLE' };
}
