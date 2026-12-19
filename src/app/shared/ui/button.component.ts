import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';

/**
 * Thin wrapper over the Material buttons the app already uses — not a replacement
 * for them: underneath this is still `mat-flat-button` / `mat-button`, so the
 * ripple, focus ring and theming are untouched.
 *
 * It exists to carry one repeated idea, "this button is busy". Fifteen save
 * buttons spelled it out by hand as
 *
 *     [disabled]="!name().trim() || submitting()"
 *     {{ submitting() ? 'Saving…' : 'Add Person' }}
 *
 * — two halves that had to be kept in step, and occasionally were not. Here the
 * loading state is a single input: the button disables itself, announces
 * `aria-busy`, and swaps its label so its width does not jump.
 *
 * Variants map onto the two classes the app already uses for action buttons:
 * `primary` → `.save-btn`, `ghost` → `.cancel-btn`.
 */
@Component({
  selector: 'app-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, NgTemplateOutlet],
  template: `
    <ng-template #projected><ng-content /></ng-template>
    @switch (variant()) {
      @case ('ghost') {
        <button
          mat-button
          class="cancel-btn"
          [type]="type()"
          [disabled]="disabled() || loading()"
          [attr.aria-busy]="loading() ? 'true' : null"
        >
          @if (loading()) {
            {{ loadingLabel() }}
          } @else {
            <ng-container [ngTemplateOutlet]="projected" />
          }
        </button>
      }
      @default {
        <button
          mat-flat-button
          color="primary"
          class="save-btn"
          [type]="type()"
          [disabled]="disabled() || loading()"
          [attr.aria-busy]="loading() ? 'true' : null"
        >
          @if (loading()) {
            {{ loadingLabel() }}
          } @else {
            <ng-container [ngTemplateOutlet]="projected" />
          }
        </button>
      }
    }
  `,
})
export class ButtonComponent {
  /** `primary` = the filled main action; `ghost` = the muted text action beside it. */
  readonly variant = input<'primary' | 'ghost'>('primary');

  readonly type = input<'button' | 'submit' | 'reset'>('button');

  /** Extra reason not to submit (validation), on top of `loading`. */
  readonly disabled = input(false);

  /** Disables the button and swaps its label for `loadingLabel`. */
  readonly loading = input(false);

  readonly loadingLabel = input('Saving…');
}
