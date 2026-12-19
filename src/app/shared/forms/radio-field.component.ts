import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

export interface RadioOption<T = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

let nextRadioGroupId = 0;

/**
 * Minimal, accessible radio group with optional short helper descriptions.
 * Supports stacked cards (default) and a compact single-row layout (`inline=true`)
 * where the selected option's description appears as a single caption line below.
 */
@Component({
  selector: 'app-radio-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="field-group" role="radiogroup" [attr.aria-label]="ariaLabel() || label() || null">
      @if (label()) {
        <span class="ft-label">{{ label() }}</span>
      }
      <div class="radio-list" [class.inline]="inline()">
        @for (opt of options(); track opt.value) {
          <label
            class="radio-option"
            [class.selected]="value() === opt.value"
            [class.disabled]="disabled() || !!opt.disabled"
          >
            <input
              type="radio"
              class="radio-native"
              [name]="groupName"
              [checked]="value() === opt.value"
              [disabled]="disabled() || !!opt.disabled"
              (change)="select(opt.value)"
            />
            <span class="radio-dot" aria-hidden="true"></span>
            <span class="radio-copy">
              <span class="radio-title">{{ opt.label }}</span>
              @if (!inline() && opt.description) {
                <span class="radio-desc">{{ opt.description }}</span>
              }
            </span>
          </label>
        }
      </div>
      @if (inline() && selectedDescription(); as desc) {
        <p class="radio-caption">{{ desc }}</p>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .radio-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .radio-list.inline {
        flex-direction: row;
        gap: 8px;
      }
      .radio-option {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 10px 12px;
        border: 1px solid var(--app-hairline);
        border-radius: var(--app-radius-md);
        background: var(--app-surface);
        cursor: pointer;
        transition:
          border-color 140ms ease,
          background-color 140ms ease;
      }
      .radio-list.inline .radio-option {
        flex: 1 1 0;
        align-items: center;
        gap: 8px;
        min-width: 0;
        padding: 8px 10px;
      }
      .radio-option.selected {
        border-color: var(--app-accent);
        background: var(--app-accent-soft);
      }
      .radio-option.disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .radio-native {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }
      .radio-dot {
        position: relative;
        width: 16px;
        height: 16px;
        margin-top: 1px;
        flex: 0 0 auto;
        border: 2px solid var(--app-ink-muted);
        border-radius: 50%;
        box-sizing: border-box;
        transition: border-color 140ms ease;
      }
      .radio-list.inline .radio-dot {
        margin-top: 0;
      }
      .radio-option.selected .radio-dot {
        border-color: var(--app-accent);
      }
      .radio-option.selected .radio-dot::after {
        content: '';
        position: absolute;
        inset: 3px;
        border-radius: 50%;
        background: var(--app-accent);
      }
      .radio-option:has(.radio-native:focus-visible) {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .radio-copy {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .radio-title {
        color: var(--app-ink);
        font-size: 13px;
        font-weight: 600;
        line-height: 1.25;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .radio-desc,
      .radio-caption {
        color: var(--app-ink-muted);
        font-size: 11.5px;
        line-height: 1.35;
      }
      .radio-caption {
        margin: 0;
      }
    `,
  ],
})
export class RadioFieldComponent<T = string> {
  readonly label = input<string | null>(null);
  readonly ariaLabel = input<string | null>(null);
  readonly options = input.required<RadioOption<T>[]>();
  readonly value = input<T | null>(null);
  readonly inline = input(false);
  readonly disabled = input(false);
  readonly valueChange = output<T>();

  protected readonly groupName = `app-radio-group-${++nextRadioGroupId}`;
  protected readonly selectedDescription = computed(
    () => this.options().find((o) => o.value === this.value())?.description ?? null,
  );

  protected select(val: T): void {
    this.valueChange.emit(val);
  }
}
