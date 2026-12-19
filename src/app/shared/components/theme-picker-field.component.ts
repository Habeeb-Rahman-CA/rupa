import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

export interface ThemeSwatchOption<T extends string = string> {
  id: T;
  name: string;
  subtitle?: string;
  background?: string;
}

/**
 * Shared circular theme/color swatch picker used across cards, wallets,
 * subscriptions, and profile customization dialogs.
 */
@Component({
  selector: 'app-theme-picker-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div class="field-group">
      @if (label() || activeLabel()) {
        <div class="tp-header">
          @if (label()) {
            <label class="ft-label">{{ label() }}</label>
          }
          @if (activeLabel()) {
            <span class="tp-active-label">{{ activeLabel() }}</span>
          }
        </div>
      }
      <div class="tp-grid" role="group" [attr.aria-label]="label() || 'Theme color'">
        @for (opt of options(); track opt.id) {
          <button
            type="button"
            class="tp-swatch"
            [attr.data-theme]="opt.id"
            [style.background]="opt.background || null"
            [class.active]="value() === opt.id"
            [attr.aria-label]="opt.name"
            [attr.aria-pressed]="value() === opt.id"
            [title]="opt.subtitle ? opt.name + ' · ' + opt.subtitle : opt.name"
            (click)="valueChange.emit(opt.id)"
          >
            @if (value() === opt.id) {
              <lucide-icon name="check" class="tp-check" aria-hidden="true" />
            }
          </button>
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .tp-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin-bottom: 4px;
      }
      .tp-active-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--app-accent);
      }
      .tp-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
        padding: 4px 2px;
      }
      .tp-swatch {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
        display: grid;
        place-items: center;
        color: var(--mat-sys-on-primary);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
        transition:
          transform 0.15s ease,
          box-shadow 0.15s ease,
          border-color 0.15s ease;
        padding: 0;
        background: var(--app-accent);
      }
      .tp-swatch:hover {
        transform: scale(1.1);
      }
      .tp-swatch.active {
        border-color: var(--mat-sys-on-primary);
        box-shadow:
          0 0 0 2px var(--app-canvas),
          0 0 0 4px var(--app-accent);
        transform: scale(1.12);
      }
      .tp-check {
        width: 16px;
        height: 16px;
      }
    `,
  ],
})
export class ThemePickerFieldComponent<T extends string = string> {
  readonly label = input<string | null>('Theme Color');
  readonly activeLabel = input<string | null>(null);
  readonly options = input.required<ThemeSwatchOption<T>[]>();
  readonly value = input<T | null>(null);

  readonly valueChange = output<T>();
}
