import {
  formatInr,
  formatMoney,
  isGreaterCurrency,
  isEqualCurrency,
  isLessOrEqualCurrency,
  isZeroCurrency,
  roundCurrency,
  toCents,
} from './currency-utils';

describe('currency-utils', () => {
  describe('roundCurrency', () => {
    it('rounds to 2 decimal places without float drift', () => {
      expect(roundCurrency(1.005)).toBe(1.01);
      expect(roundCurrency(2.675)).toBe(2.68);
      expect(roundCurrency(10)).toBe(10);
    });
  });

  describe('toCents', () => {
    it('converts to integer cents so comparisons are exact', () => {
      expect(toCents(0.1) + toCents(0.2)).toBe(30);
      expect(toCents(19.99)).toBe(1999);
    });
  });

  describe('comparisons', () => {
    it('compares in cents, so 0.1 + 0.2 is not treated as greater than 0.3', () => {
      expect(isEqualCurrency(0.1 + 0.2, 0.3)).toBeTrue();
      expect(isLessOrEqualCurrency(0.1 + 0.2, 0.3)).toBeTrue();
      expect(isGreaterCurrency(0.1 + 0.2, 0.3)).toBeFalse();
    });

    it('treats sub-cent amounts as zero and whole negative amounts as non-zero', () => {
      expect(isZeroCurrency(0)).toBeTrue();
      expect(isZeroCurrency(-0)).toBeTrue();
      // Rounds to 0 cents, so it counts as zero…
      expect(isZeroCurrency(-0.001)).toBeTrue();
      // …but a real negative balance does not.
      expect(isZeroCurrency(-0.01)).toBeFalse();
    });
  });

  describe('formatMoney', () => {
    it('groups thousands and always shows two decimals', () => {
      expect(formatMoney(1234.5, 'INR')).toBe('₹1,234.50');
      expect(formatMoney(1234, 'INR')).toBe('₹1,234.00');
      expect(formatMoney(0, 'INR')).toBe('₹0.00');
    });

    it('uses the currency home region for grouping (lakh/crore for INR)', () => {
      expect(formatMoney(12345678, 'INR')).toBe('₹1,23,45,678.00');
      expect(formatMoney(12345678, 'USD')).toBe('$12,345,678.00');
    });

    it('rounds half up to the displayed precision', () => {
      expect(formatMoney(1234.567, 'INR')).toBe('₹1,234.57');
    });

    it('defaults to INR, the app currency', () => {
      expect(formatMoney(1234)).toBe('₹1,234.00');
    });

    it('places the sign before the symbol for a negative amount', () => {
      expect(formatMoney(-5, 'INR')).toBe('-₹5.00');
    });
  });

  describe('formatInr', () => {
    it('is formatMoney locked to INR', () => {
      expect(formatInr(1234.5)).toBe(formatMoney(1234.5, 'INR'));
    });

    it('reads the same in a message as the signedMoney pipe does in a template', () => {
      // Regression guard: amounts used to render as `₹1234.50` in messages
      // while the pipe showed `₹1,234.50`, so the same figure read two ways.
      expect(formatInr(1234.5)).toBe('₹1,234.50');
      expect(formatInr(1234.5)).not.toBe('₹1234.50');
    });
  });
});
