import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { LucideAngularModule } from 'lucide-angular';

export interface SegmentedOption<T = string> {
  value: T;
  label: string;
  icon?: string;
  disabled?: boolean;
}

/**
 * Shared segmented toggle control wrapping `mat-button-toggle-group`.
 * Supports full-width form rows (`compact=false`) and compact header toggles
 * (`compact=true`), plus optional icons and multi-select.
 */
@Component({
  selector: 'app-segmented-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonToggleModule, LucideAngularModule],
  template: `
    <div [class.field-group]="!compact()">
      @if (label()) {
        <label class="ft-label">{{ label() }}</label>
      }
      <mat-button-toggle-group
        [class.segmented-wide]="!compact()"
        [class.segmented-compact]="compact()"
        [value]="value()"
        [multiple]="multiple()"
        [disabled]="disabled()"
        [attr.aria-label]="ariaLabel() || label() || null"
        hideSingleSelectionIndicator
        hideMultipleSelectionIndicator
        (change)="valueChange.emit($event.value)"
      >
        @for (opt of options(); track opt.value) {
          <mat-button-toggle [value]="opt.value" [disabled]="!!opt.disabled">
            @if (opt.icon) {
              <lucide-icon [name]="opt.icon" class="seg-icon" aria-hidden="true" />
            }
            {{ opt.label }}
          </mat-button-toggle>
        }
      </mat-button-toggle-group>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .segmented-wide {
        display: flex;
        width: 100%;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .segmented-wide::-webkit-scrollbar {
        display: none;
      }
      .segmented-wide mat-button-toggle {
        flex: 1 0 auto;
      }
      .segmented-compact {
        flex: 0 0 auto;
        transform: scale(0.9);
        transform-origin: right center;
      }
      .seg-icon {
        width: 15px;
        height: 15px;
        margin-right: 4px;
      }
      @media (max-width: 540px) {
        .segmented-wide ::ng-deep .mat-button-toggle-label-content {
          padding: 0 10px !important;
          font-size: 13px !important;
        }
      }
    `,
  ],
})
export class SegmentedFieldComponent<T = unknown> {
  readonly label = input<string | null>(null);
  readonly ariaLabel = input<string | null>(null);
  readonly options = input.required<SegmentedOption<T>[]>();
  readonly value = input<T | T[] | null>(null);
  readonly multiple = input(false);
  readonly compact = input(false);
  readonly disabled = input(false);

  readonly valueChange = output<T>();
}
