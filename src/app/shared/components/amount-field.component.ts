import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TextFieldComponent } from './text-field.component';

/**
 * Standardized INR currency amount input wrapping `TextFieldComponent`.
 * Handles numeric parsing (`number | null`), decimal inputmode, and `₹` prefix
 * so overlays never duplicate `toNumber()` helpers or currency markup.
 */
@Component({
  selector: 'app-amount-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TextFieldComponent],
  template: `
    <app-text-field
      [label]="label()"
      [placeholder]="placeholder()"
      type="number"
      inputmode="decimal"
      [min]="min()"
      [max]="max()"
      [step]="step()"
      [leadIcon]="leadIcon()"
      [autocomplete]="autocomplete()"
      [hint]="hint() ?? ''"
      [invalid]="invalid()"
      [autofocus]="autofocus()"
      [value]="value()"
      (valueChange)="onRawChange($event)"
      (enter)="enter.emit()"
    >
      <span prefix>{{ currencySymbol() }}</span>
    </app-text-field>
  `,
})
export class AmountFieldComponent {
  readonly label = input('Amount');
  readonly placeholder = input('0.00');
  readonly currencySymbol = input('₹');
  readonly min = input<number | null>(0);
  readonly max = input<number | null>(null);
  readonly step = input<number | null>(0.01);
  readonly leadIcon = input<string | null>(null);
  readonly autocomplete = input<string>('off');
  readonly hint = input<string | null | undefined>(null);
  readonly invalid = input(false);
  readonly autofocus = input(false);
  readonly value = input<number | null>(null);

  readonly valueChange = output<number | null>();
  readonly enter = output<void>();

  onRawChange(raw: string | number | null): void {
    if (raw === null || raw === '') {
      this.valueChange.emit(null);
      return;
    }
    const parsed = typeof raw === 'number' ? raw : Number(raw);
    this.valueChange.emit(Number.isFinite(parsed) ? parsed : null);
  }
}
