import { daysBetween, parseIsoDateLocal, parseIsoDateOrNull, toIsoDate } from './date-utils';

describe('date-utils', () => {
  describe('toIsoDate', () => {
    it('formats a Date as the local calendar date, never a UTC timestamp', () => {
      expect(toIsoDate(new Date(2026, 0, 5))).toBe('2026-01-05');
      expect(toIsoDate(new Date(2026, 11, 31))).toBe('2026-12-31');
    });

    it('zero-pads single-digit months and days', () => {
      expect(toIsoDate(new Date(2026, 2, 4))).toBe('2026-03-04');
    });

    it('returns null for a missing date', () => {
      expect(toIsoDate(null)).toBeNull();
      expect(toIsoDate(undefined)).toBeNull();
    });

    it('round-trips through parseIsoDateOrNull', () => {
      const original = new Date(2026, 9, 20);
      expect(parseIsoDateOrNull(toIsoDate(original))?.getTime()).toBe(original.getTime());
    });
  });

  describe('parseIsoDateOrNull', () => {
    it('builds a local Date so the day does not shift', () => {
      expect(parseIsoDateOrNull('2026-01-05')?.getTime()).toBe(new Date(2026, 0, 5).getTime());
    });

    it('returns null rather than an Invalid Date for unusable input', () => {
      expect(parseIsoDateOrNull('')).toBeNull();
      expect(parseIsoDateOrNull(null)).toBeNull();
      expect(parseIsoDateOrNull(undefined)).toBeNull();
      expect(parseIsoDateOrNull('garbage')).toBeNull();
      expect(parseIsoDateOrNull('2026-01')).toBeNull();
    });
  });

  describe('parseIsoDateLocal', () => {
    it('parses a full date the same way as parseIsoDateOrNull', () => {
      expect(parseIsoDateLocal('2026-01-05').getTime()).toBe(new Date(2026, 0, 5).getTime());
    });

    it('falls back to now instead of null, for date pickers', () => {
      const before = Date.now();
      const parsed = parseIsoDateLocal('').getTime();
      expect(parsed).toBeGreaterThanOrEqual(before);
      expect(parsed).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('daysBetween', () => {
    it('counts whole days between two dates', () => {
      expect(daysBetween(new Date(2026, 10, 4), new Date(2026, 10, 4))).toBe(0);
      expect(daysBetween(new Date(2026, 10, 4), new Date(2026, 10, 11))).toBe(7);
      expect(daysBetween(new Date(2026, 10, 11), new Date(2026, 10, 4))).toBe(-7);
    });
  });
});
