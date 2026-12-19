import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  viewChild,
  input,
  output,
  signal,
} from '@angular/core';
import { MatMenuModule } from '@angular/material/menu';
import { LucideAngularModule } from 'lucide-angular';

export interface SelectOption<T = string> {
  label: string;
  value: T;
  icon?: string;
}

/**
 * Uniform select control matching the app's monochrome theme:
 * - External label above
 * - Soft filled trigger, 14px radius, 50px tall, rotating chevron
 * - Floating full-width dropdown panel with comfortable hit targets and active checkmark
 */
@Component({
  selector: 'app-select-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatMenuModule, LucideAngularModule],
  template: `
    @if (label()) {
      <label class="ft-label">{{ label() }}</label>
    }

    <button
      #trigger
      type="button"
      class="sf-trigger"
      [class.focused]="isOpen()"
      [class.invalid]="invalid()"
      [matMenuTriggerFor]="menu"
      (click)="syncMenuWidth()"
      (menuOpened)="onMenuOpened()"
      (menuClosed)="isOpen.set(false)"
    >
      @if (selected()?.icon) {
        <lucide-icon class="sf-lead" [name]="selected()!.icon!" />
      }
      <span class="sf-value" [class.placeholder]="!selected()">
        {{ selected()?.label ?? placeholder() }}
      </span>
      <lucide-icon class="sf-chev" [class.open]="isOpen()" name="chevron-down" />
    </button>

    <mat-menu #menu="matMenu" class="sf-select-panel" xPosition="after" yPosition="below">
      <div class="sf-menu-inner" [style.width.px]="menuWidth()">
        @for (opt of options(); track opt.value) {
          <button
            mat-menu-item
            type="button"
            (click)="pick(opt)"
            [class.selected]="isSelected(opt)"
          >
            @if (opt.icon) {
              <lucide-icon class="sf-item-icon" [name]="opt.icon" />
            }
            <span class="sf-item-label">{{ opt.label }}</span>
            @if (isSelected(opt)) {
              <lucide-icon class="sf-check" name="check" aria-hidden="true" />
            }
          </button>
        }
      </div>
    </mat-menu>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .ft-label {
        display: block;
        font-size: 13px;
        font-weight: 500;
        color: var(--app-ink);
        margin-bottom: 6px;
      }

      .sf-trigger {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        height: 50px;
        padding: 0 14px 0 13px;
        background: var(--app-input-bg);
        border: 1px solid transparent;
        border-radius: 14px;
        cursor: pointer;
        transition:
          background 0.16s ease,
          border-color 0.16s ease,
          box-shadow 0.16s ease;
        font: inherit;
        color: var(--app-ink);
        text-align: left;
      }
      .sf-trigger:hover:not(.focused) {
        border-color: var(--app-hairline);
      }
      .sf-trigger.focused {
        background: var(--app-surface);
        border-color: var(--app-accent);
        box-shadow: 0 0 0 3px var(--app-accent-soft);
      }
      .sf-trigger.invalid {
        border-color: var(--app-negative);
      }

      .sf-lead {
        width: 18px;
        height: 18px;
        color: var(--app-ink-muted);
        flex: 0 0 auto;
      }

      .sf-value {
        flex: 1;
        min-width: 0;
        font-size: 14.5px;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        text-align: left;
      }
      .sf-value.placeholder {
        color: var(--app-ink-subtle);
        font-weight: 400;
      }

      .sf-chev {
        width: 17px;
        height: 17px;
        color: var(--app-ink-muted);
        flex: 0 0 auto;
        transition:
          transform 0.2s cubic-bezier(0.22, 1, 0.36, 1),
          color 0.16s ease;
      }
      .sf-chev.open {
        transform: rotate(180deg);
        color: var(--app-accent);
      }
    `,
  ],
})
export class SelectFieldComponent<T = string> {
  readonly label = input<string>('');
  readonly placeholder = input<string>('Select');
  readonly options = input<SelectOption<T>[]>([]);
  readonly value = input<T | null>(null);
  readonly invalid = input<boolean>(false);
  readonly valueChange = output<T | null>();

  readonly isOpen = signal(false);
  readonly menuWidth = signal<number | null>(null);

  readonly triggerEl = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  readonly selected = computed<SelectOption<T> | null>(() => {
    const v = this.value();
    if (v == null) return null;
    return this.options().find((o) => o.value === v) ?? null;
  });

  syncMenuWidth(): void {
    const rect = this.triggerEl()?.nativeElement.getBoundingClientRect();
    if (rect && rect.width > 0) {
      // Subtract the 12px horizontal padding of `.sf-select-panel` so the outer
      // floating panel matches the trigger's exact edge-to-edge width.
      this.menuWidth.set(Math.max(180, Math.round(rect.width) - 14));
    }
  }

  onMenuOpened(): void {
    this.syncMenuWidth();
    this.isOpen.set(true);
  }

  isSelected(opt: SelectOption<T>): boolean {
    return opt.value === this.value();
  }

  pick(opt: SelectOption<T>): void {
    this.valueChange.emit(opt.value);
  }
}
