/**
 * UUID v4 generator for values that land in Postgres `uuid` columns
 * (idempotency keys, request ids, row ids).
 *
 * Those columns reject anything else with `22P02 invalid input syntax for
 * type uuid`, so every caller that invents a key must go through here rather
 * than formatting its own string.
 */

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Environments without `crypto.randomUUID` (older browsers, SSR): shape a
  // v4-looking uuid from the available entropy. Version/variant nibbles are
  // forced so the value still parses as a uuid.
  const hex = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`
    .padEnd(32, '0')
    .slice(0, 32);
  return `${hex.slice(0, 8)}-4${hex.slice(9, 12)}-8${hex.slice(13, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
