import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { MatDatepickerModule, MatDatepickerInputEvent } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { LucideAngularModule } from 'lucide-angular';

/**
 * Uniform date field matching `<app-select-field>` and the monochrome theme:
 * - External label above
 * - Soft filled trigger, 14px radius, 50px tall, calendar lead icon & rotating chevron
 * - Opens a floating, themed Material calendar popup with instant 1-tap selection
 */
@Component({
  selector: 'app-date-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    DatePipe,
    MatDatepickerModule,
    MatNativeDateModule,
    MatInputModule,
    MatFormFieldModule,
    LucideAngularModule,
  ],
  template: `
    @if (label()) {
      <label class="ft-label" (click)="picker.open()">{{ label() }}</label>
    }

    <div
      class="df-wrap"
      tabindex="0"
      role="button"
      [attr.aria-label]="label() || placeholder() || 'Choose date'"
      [attr.aria-expanded]="isOpen()"
      aria-haspopup="dialog"
      (click)="picker.open()"
      (keydown.enter)="$event.preventDefault(); picker.open()"
      (keydown.space)="$event.preventDefault(); picker.open()"
      (keydown.arrowdown)="$event.preventDefault(); picker.open()"
      (focus)="isFocused.set(true)"
      (blur)="isFocused.set(false)"
    >
      <div class="df-trigger" [class.focused]="isFocused() || isOpen()" [class.invalid]="invalid()">
        <lucide-icon class="df-lead" [class.active]="isFocused() || isOpen()" name="calendar" />
        <span class="df-value" [class.placeholder]="!value()">
          {{ value() ? (value() | date: displayFormat()) : placeholder() }}
        </span>
        @if (clearable() && value()) {
          <button type="button" class="df-clear" aria-label="Clear date" (click)="clear($event)">
            <lucide-icon name="x" />
          </button>
        }
        <lucide-icon class="df-chev" [class.open]="isOpen()" name="chevron-down" />
      </div>

      <!-- Invisible toggle overlaying the trigger -->
      <mat-datepicker-toggle
        class="df-toggle-overlay"
        [for]="picker"
        [disableRipple]="true"
        tabindex="-1"
        aria-hidden="true"
      />
    </div>

    <mat-form-field class="hidden-host">
      <input
        matInput
        [matDatepicker]="picker"
        [ngModel]="value()"
        (dateChange)="onDateChange($event)"
        readonly
      />
      <mat-datepicker
        #picker
        panelClass="app-date-panel"
        (opened)="isOpen.set(true)"
        (closed)="isOpen.set(false)"
      />
    </mat-form-field>
  `,
  styles: [
    `
      :host {
        display: block;
        position: relative;
      }

      .ft-label {
        display: block;
        font-size: 13px;
        font-weight: 500;
        color: var(--app-ink);
        margin-bottom: 6px;
        cursor: pointer;
      }

      .df-wrap {
        position: relative;
        width: 100%;
        outline: none;
        cursor: pointer;
        border-radius: 14px;
      }

      .df-wrap:focus-visible .df-trigger {
        background: var(--app-surface);
        border-color: var(--app-accent);
        box-shadow: 0 0 0 3px var(--app-accent-soft);
      }

      .df-trigger {
        display: flex;
        align-items: center;
        gap: 10px;
        height: 50px;
        padding: 0 14px 0 13px;
        background: var(--app-input-bg);
        border: 1px solid transparent;
        border-radius: 14px;
        transition:
          background 0.16s ease,
          border-color 0.16s ease,
          box-shadow 0.16s ease;
      }
      .df-trigger:hover:not(.focused) {
        border-color: var(--app-hairline);
      }
      .df-trigger.focused {
        background: var(--app-surface);
        border-color: var(--app-accent);
        box-shadow: 0 0 0 3px var(--app-accent-soft);
      }
      .df-trigger.invalid {
        border-color: var(--app-negative);
      }

      .df-lead {
        width: 18px;
        height: 18px;
        color: var(--app-ink-muted);
        flex: 0 0 auto;
        transition: color 0.16s ease;
      }
      .df-lead.active {
        color: var(--app-accent);
      }

      .df-value {
        flex: 1;
        min-width: 0;
        font-size: 14.5px;
        font-weight: 500;
        color: var(--app-ink);
        text-align: left;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .df-value.placeholder {
        color: var(--app-ink-subtle);
        font-weight: 400;
      }

      .df-clear {
        position: relative;
        z-index: 2;
        display: grid;
        place-items: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 999px;
        background: var(--app-accent-soft);
        color: var(--app-ink-muted);
        cursor: pointer;
        flex: 0 0 auto;
      }
      .df-clear lucide-icon {
        width: 14px;
        height: 14px;
      }

      .df-chev {
        width: 17px;
        height: 17px;
        color: var(--app-ink-muted);
        flex: 0 0 auto;
        transition:
          transform 0.2s cubic-bezier(0.22, 1, 0.36, 1),
          color 0.16s ease;
      }
      .df-chev.open {
        transform: rotate(180deg);
        color: var(--app-accent);
      }

      .df-toggle-overlay {
        position: absolute;
        inset: 0;
        display: block;
        z-index: 1;
        pointer-events: none;
      }
      .df-toggle-overlay ::ng-deep .mat-mdc-icon-button {
        width: 100%;
        height: 100%;
        border-radius: 14px;
        opacity: 0;
        --mdc-icon-button-state-layer-size: 100%;
      }

      .hidden-host {
        position: absolute;
        left: 0;
        bottom: 0;
        width: 1px;
        height: 1px;
        opacity: 0;
        pointer-events: none;
        overflow: hidden;
      }
    `,
  ],
})
export class DateFieldComponent {
  readonly label = input<string>('');
  readonly placeholder = input<string>('Pick a date');
  readonly value = input<Date | null>(null);
  readonly invalid = input<boolean>(false);
  readonly clearable = input<boolean>(false);
  readonly displayFormat = input<string>('MMM d, y');
  readonly valueChange = output<Date | null>();

  readonly isOpen = signal(false);
  readonly isFocused = signal(false);

  onDateChange(e: MatDatepickerInputEvent<Date>): void {
    this.valueChange.emit(e.value ?? null);
  }

  clear(e: MouseEvent): void {
    e.stopPropagation();
    this.valueChange.emit(null);
  }
}
