import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

export type IconActionTone = 'neutral' | 'danger' | 'on-card';
export type IconActionSize = 'sm' | 'md';

/**
 * Standardized circular icon-only action button (Edit, Delete, etc.)
 * so every list row, card, and sheet across the app shares identical
 * geometry, flat theme tokens, hover/press states, and icon sizing.
 */
@Component({
  selector: 'app-icon-action',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <button
      type="button"
      class="ia-btn"
      [class.is-danger]="tone() === 'danger'"
      [class.is-on-card]="tone() === 'on-card'"
      [class.is-md]="size() === 'md'"
      [disabled]="disabled()"
      [attr.aria-label]="ariaLabel()"
      [attr.title]="tooltip() ?? ariaLabel()"
      (click)="clicked.emit($event)"
    >
      <lucide-icon [name]="icon()" aria-hidden="true" />
    </button>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex: 0 0 auto;
      }
      .ia-btn {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        padding: 0;
        border-radius: 999px;
        border: 1px solid var(--app-hairline);
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
        cursor: pointer;
        transition:
          background-color 140ms ease,
          border-color 140ms ease,
          color 140ms ease,
          transform 120ms ease;
      }
      .ia-btn.is-md {
        width: 36px;
        height: 36px;
      }
      .ia-btn lucide-icon {
        width: 14px;
        height: 14px;
      }
      .ia-btn.is-md lucide-icon {
        width: 15px;
        height: 15px;
      }
      .ia-btn:hover:not(:disabled) {
        background: var(--app-bg-hover);
        border-color: var(--app-ink-subtle);
        color: var(--app-ink);
      }
      .ia-btn:active:not(:disabled) {
        transform: scale(0.92);
      }
      .ia-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .ia-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }

      /* Destructive / Delete tone */
      .ia-btn.is-danger {
        background: var(--app-negative-soft);
        border-color: color-mix(in srgb, var(--app-negative) 20%, transparent);
        color: var(--app-negative);
      }
      .ia-btn.is-danger:hover:not(:disabled) {
        background: var(--app-negative);
        border-color: var(--app-negative);
        color: #ffffff;
      }

      /* Frosted monochrome tone for dark / colored physical cards */
      .ia-btn.is-on-card {
        background: rgba(255, 255, 255, 0.14);
        border-color: rgba(255, 255, 255, 0.2);
        color: rgba(255, 255, 255, 0.9);
        backdrop-filter: blur(8px);
      }
      .ia-btn.is-on-card:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.26);
        border-color: rgba(255, 255, 255, 0.35);
        color: #ffffff;
      }
    `,
  ],
})
export class IconActionButtonComponent {
  readonly icon = input.required<string>();
  readonly tone = input<IconActionTone>('neutral');
  readonly size = input<IconActionSize>('sm');
  readonly ariaLabel = input.required<string>();
  readonly tooltip = input<string | null>(null);
  readonly disabled = input(false);
  readonly clicked = output<MouseEvent>();
}
