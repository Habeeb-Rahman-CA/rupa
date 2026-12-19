import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

/**
 * Single shared spinner used everywhere a busy state is shown.
 *
 * Sizes:
 *   `button` — 16px, inline beside button text (replaces `.btn-spinner`).
 *   `block`  — 18px, light-on-primary for submit buttons (replaces `.submit-spinner`).
 *
 * One animation source of truth so `@keyframes spin` is defined once.
 */
@Component({
  selector: 'app-spinner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatProgressSpinnerModule],
  template: `
    <mat-spinner
      [diameter]="diameter()"
      [class.spinner-button]="size() === 'button'"
      [class.spinner-block]="size() === 'block'"
    ></mat-spinner>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
      }

      mat-spinner.spinner-button {
        margin-right: 8px;
      }

      mat-spinner.spinner-block {
        margin-right: 0;
        --mdc-circular-progress-active-indicator-color: var(--app-ink-inverse) !important;
      }
    `,
  ],
})
export class AppSpinnerComponent {
  /** `button` = small inline spinner beside button text; `block` = larger light spinner on primary submit buttons. */
  readonly size = input<'button' | 'block'>('button');

  readonly diameter = computed(() => (this.size() === 'button' ? 16 : 18));
}
