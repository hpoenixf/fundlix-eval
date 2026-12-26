function validEndpoint(endpoint) {
  return endpoint == null || (
    typeof endpoint === 'object' &&
    typeof endpoint.measurementId === 'string' &&
    endpoint.measurementId.trim() !== '' &&
    (endpoint.tickMs == null || Number.isSafeInteger(endpoint.tickMs))
  );
}

/**
 * Summarizes an attempt's externally observed monotonic ticks in milliseconds.
 * Start and end are { measurementId: string, tickMs: number } observations.
 * Measurement IDs are compared exactly; they must identify the same session.
 * Missing endpoints or tick values (null/undefined) are unknown. Malformed
 * observations, different sessions, reversed ticks or unsafe durations are
 * invalid. Only an observed result contains durationMs, which may be zero.
 * No clocks are queried; this does not compute latency distributions.
 */
export function summarizeElapsedObservation(observation) {
  const { start, end } = observation ?? {};
  if (!validEndpoint(start) || !validEndpoint(end)) return { status: 'invalid' };
  if (start != null && end != null && start.measurementId !== end.measurementId) {
    return { status: 'invalid' };
  }
  if (start?.tickMs == null || end?.tickMs == null) return { status: 'unknown' };

  const durationMs = end.tickMs - start.tickMs;
  if (durationMs < 0 || !Number.isSafeInteger(durationMs)) return { status: 'invalid' };
  // JS permits signed zero; report one canonical observed zero.
  return { status: 'observed', durationMs: durationMs === 0 ? 0 : durationMs };
}
