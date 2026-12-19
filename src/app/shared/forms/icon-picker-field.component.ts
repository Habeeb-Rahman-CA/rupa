import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

export interface IconPickerOption {
  readonly name: string;
  readonly label: string;
}

/**
 * Compact 5-column monochrome icon grid for picking a category or item icon.
 */
@Component({
  selector: 'app-icon-picker-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div class="field-group" role="radiogroup" [attr.aria-label]="label() || 'Icon'">
      @if (label()) {
        <span class="ft-label">{{ label() }}</span>
      }
      <div class="icon-grid">
        @for (opt of options(); track opt.name) {
          <button
            type="button"
            class="icon-opt"
            role="radio"
            [attr.aria-checked]="value() === opt.name"
            [attr.aria-label]="opt.label"
            [title]="opt.label"
            [class.selected]="value() === opt.name"
            (click)="valueChange.emit(opt.name)"
          >
            <lucide-icon [name]="opt.name" />
            <span class="icon-opt-label">{{ opt.label }}</span>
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
      .icon-grid {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: 7px;
      }
      .icon-opt {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 9px 4px 7px;
        border: 1px solid var(--app-hairline);
        border-radius: 12px;
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
        font: inherit;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          border-color 140ms ease,
          color 140ms ease,
          transform 120ms ease;
      }
      .icon-opt lucide-icon {
        width: 18px;
        height: 18px;
      }
      .icon-opt-label {
        font-size: 10px;
        font-weight: 600;
        line-height: 1.1;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .icon-opt:hover {
        color: var(--app-ink);
        border-color: var(--app-ink-subtle);
      }
      .icon-opt:active {
        transform: scale(0.95);
      }
      .icon-opt.selected {
        border-color: var(--app-ink-dark);
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
      }
      .icon-opt:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
    `,
  ],
})
export class IconPickerFieldComponent {
  readonly label = input<string | null>(null);
  readonly options = input.required<readonly IconPickerOption[]>();
  readonly value = input<string | null>(null);
  readonly valueChange = output<string>();
}
