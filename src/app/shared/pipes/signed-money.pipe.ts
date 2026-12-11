import { Pipe, PipeTransform, inject } from '@angular/core';
import { AppSettingsService } from '../../core/services/app-settings.service';

/**
 * Formats an amount as signed currency, e.g.
 *   1234, 'out'  →  '− $1,234.00'
 *   1234, 'in'   →  '+ $1,234.00'
 *   1234, null   →  '$1,234.00'
 *
 * Uses U+2212 MINUS SIGN (not hyphen) for visual balance with '+'.
 *
 * Currency and locale come from AppSettingsService.currency (global app
 * setting). Falls back to the browser locale and INR when unset.
 */
@Pipe({ name: 'signedMoney', standalone: true, pure: true })
export class SignedMoneyPipe implements PipeTransform {
  private readonly settings = inject(AppSettingsService);

  private formatterFor(currency: string): Intl.NumberFormat {
    // Derive a BCP-47 locale from the currency code so the symbol and
    // grouping conventions match the currency's home region. Fall back to
    // the browser language for the locale, and INR for the currency.
    const localeToCurrency: Record<string, string> = {
      'en-US': 'USD',
      'en-GB': 'GBP',
      'en-EU': 'EUR',
      'de-DE': 'EUR',
      'fr-FR': 'EUR',
      'ja-JP': 'JPY',
      'en-IN': 'INR',
    };
    const currencyToLocale: Record<string, string> = {
      USD: 'en-US',
      GBP: 'en-GB',
      EUR: 'de-DE',
      JPY: 'ja-JP',
      INR: 'en-IN',
    };
    const locale = currencyToLocale[currency] ?? navigator.language;
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
      minimumFractionDigits: 2,
    });
  }

  transform(value: number | null | undefined, direction?: 'in' | 'out' | null): string {
    if (value == null || Number.isNaN(value)) return '—';
    const abs = Math.abs(value);
    const currency = this.settings.currency() ?? 'INR';
    const formatted = this.formatterFor(currency).format(abs);
    if (direction === 'in') return `+\u00A0${formatted}`;
    if (direction === 'out') return `−\u00A0${formatted}`;
    if (value < 0) return `−\u00A0${formatted}`;
    return formatted;
  }
}
