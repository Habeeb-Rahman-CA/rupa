import { Pipe, PipeTransform, inject } from '@angular/core';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { formatMoney } from '../utils/currency-utils';

/**
 * Formats an amount as signed currency, e.g.
 *   1234, 'out'  →  '− $1,234.00'
 *   1234, 'in'   →  '+ $1,234.00'
 *   1234, null   →  '$1,234.00'
 *
 * Uses U+2212 MINUS SIGN (not hyphen) for visual balance with '+'.
 *
 * Currency and locale come from AppSettingsService.currency (global app
 * setting). Falls back to the browser locale and INR when unset. The actual
 * number formatting lives in `formatMoney` so templates and message strings
 * agree on how an amount reads.
 */
@Pipe({ name: 'signedMoney', standalone: true, pure: true })
export class SignedMoneyPipe implements PipeTransform {
  private readonly settings = inject(AppSettingsService);

  transform(value: number | null | undefined, direction?: 'in' | 'out' | null): string {
    if (value == null || Number.isNaN(value)) return '—';
    const abs = Math.abs(value);
    const currency = this.settings.currency() ?? 'INR';
    const formatted = formatMoney(abs, currency);
    if (direction === 'in') return `+\u00A0${formatted}`;
    if (direction === 'out') return `−\u00A0${formatted}`;
    if (value < 0) return `−\u00A0${formatted}`;
    return formatted;
  }
}
