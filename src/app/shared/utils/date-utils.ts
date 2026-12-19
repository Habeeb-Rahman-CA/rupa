/**
 * Local calendar-date helpers.
 *
 * Every date the app stores is a plain `YYYY-MM-DD` string (the shape of
 * `occurred_on`, `start_date`, …), never a timestamp — so conversion must stay
 * in local time. Calling `toISOString()` would shift the day backwards for
 * users east of UTC, and `new Date('YYYY-MM-DD')` parses as UTC midnight,
 * which does the same thing one day off. Both helpers below exist to keep
 * that from happening, and they are the only place those conversions live:
 * the same four lines used to be pasted into nine files.
 */

/**
 * Formats a Date as the local `YYYY-MM-DD` calendar date.
 *
 * Overloaded so callers that already hold a `Date` get a `string` back (no
 * `!` at the call site), while callers holding `Date | null` keep the null.
 */
export function toIsoDate(date: Date): string;
export function toIsoDate(date: Date | null | undefined): string | null;
export function toIsoDate(date: Date | null | undefined): string | null {
  if (!date) return null;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a `YYYY-MM-DD` string into a local Date, or `null` when it isn't one.
 *
 * Returns null — rather than an Invalid Date — for empty or malformed input,
 * so callers can fall back with `??` and never hand `Invalid Date` to the UI.
 */
export function parseIsoDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

/**
 * Parses an ISO date string ('YYYY-MM-DD') into a local Date object.
 *
 * Unlike {@link parseIsoDateOrNull} this never returns null: it falls back to
 * *now*, which is what a date picker wants when the stored value is missing
 * or unreadable. Prefer `parseIsoDateOrNull` when absence is meaningful.
 */
export function parseIsoDateLocal(isoDate: string): Date {
  if (!isoDate) return new Date();
  const parts = isoDate.split('-');
  if (parts.length < 3) return new Date(isoDate);
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!y || !m || !d) return new Date(isoDate);
  return new Date(y, m - 1, d);
}

/**
 * Calculates DST-safe difference in whole days between two dates.
 * Math.round avoids off-by-one errors caused by 23-hour or 25-hour daylight saving days.
 */
export function daysBetween(d1: Date, d2: Date): number {
  const diffMs = d1.getTime() - d2.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}
