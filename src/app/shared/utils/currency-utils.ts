/**
 * Utility functions for precise floating-point currency comparisons and rounding,
 * plus the one place amounts are turned into display text.
 */

/**
 * BCP-47 locale per currency code, so the symbol and the grouping conventions
 * match the currency's home region (`INR` groups by lakh, `USD` by thousand).
 */
const CURRENCY_LOCALE: Record<string, string> = {
  USD: 'en-US',
  GBP: 'en-GB',
  EUR: 'de-DE',
  JPY: 'ja-JP',
  INR: 'en-IN',
};

/**
 * `Intl.NumberFormat` instances are expensive to build, so they are cached per
 * currency — `formatInr` runs in list rendering and in message templates.
 */
const formatters = new Map<string, Intl.NumberFormat>();

function formatterFor(currency: string): Intl.NumberFormat {
  const cached = formatters.get(currency);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat(CURRENCY_LOCALE[currency] ?? navigator.language, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  });
  formatters.set(currency, formatter);
  return formatter;
}

/**
 * Formats an amount as display currency, e.g. `1234.5` with INR → `₹1,234.50`.
 *
 * This is the only implementation of currency display formatting: `SignedMoneyPipe`
 * and `formatInr` both build on it, so a value reads the same in a template, in a
 * validation message and in a toast.
 */
export function formatMoney(value: number, currency = 'INR'): string {
  return formatterFor(currency).format(value);
}

/**
 * Formats an amount in the app's default currency (INR) without a sign, e.g.
 * `1234` → `₹1,234.00`.
 *
 * Use this for amounts embedded in message strings; templates should prefer the
 * `signedMoney` pipe, which also honours the user's currency setting.
 */
export function formatInr(value: number): string {
  return formatMoney(value, 'INR');
}

/**
 * Rounds a monetary amount to 2 decimal places reliably.
 */
export function roundCurrency(val: number): number {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

/**
 * Converts a monetary amount into integer cents to prevent floating point inaccuracies.
 */
export function toCents(val: number): number {
  return Math.round(Number(val) * 100);
}

/**
 * Returns true if currency amount `a` is less than or equal to `b` (in cents).
 */
export function isLessOrEqualCurrency(a: number, b: number): boolean {
  return toCents(a) <= toCents(b);
}

/**
 * Returns true if currency amount `a` is strictly greater than `b` (in cents).
 */
export function isGreaterCurrency(a: number, b: number): boolean {
  return toCents(a) > toCents(b);
}

/**
 * Returns true if currency amount `a` is strictly equal to `b` (in cents).
 */
export function isEqualCurrency(a: number, b: number): boolean {
  return toCents(a) === toCents(b);
}

/**
 * Returns true if currency amount `a` is effectively zero (in cents).
 */
export function isZeroCurrency(a: number): boolean {
  return toCents(a) === 0;
}
