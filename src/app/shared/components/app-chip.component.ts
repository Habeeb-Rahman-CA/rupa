import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

export type ChipStatus =
  'active' | 'denied' | 'dev' | 'off' | 'unsupported' | 'misconfigured' | null;

/**
 * Single shared status/stat chip (pill badge).
 *
 * Replaces the hand-rolled `.status-chip` duplicated across settings,
 * app-lock and interest. `status` drives the filled variant; `done` maps to
 * the active/filled look; `icon` renders an optional leading lucide icon.
 */
@Component({
  selector: 'app-chip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <span
      class="chip"
      [class.chip--active]="status() === 'active' || done()"
      [class.chip--denied]="status() === 'denied'"
      [class.chip--dev]="status() === 'dev'"
    >
      @if (icon()) {
        <lucide-icon class="chip-icon" [name]="icon() ?? undefined" aria-hidden="true" />
      }
      <span class="chip-label">{{ label() }}</span>
    </span>
  `,
  styles: [
    `
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px 8px;
        border-radius: 999px;
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        white-space: nowrap;
      }
      .chip-icon {
        width: 12px;
        height: 12px;
        flex: 0 0 auto;
      }
      .chip--active {
        background: var(--app-positive-soft);
        color: var(--app-positive);
      }
      .chip--denied {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .chip--dev {
        background: rgba(99, 102, 241, 0.12);
        color: #3f4bb8;
      }
    `,
  ],
})
export class AppChipComponent {
  readonly status = input<ChipStatus>(null);
  readonly done = input<boolean>(false);
  readonly label = input<string>('');
  readonly icon = input<string | null>(null);
  /** Override background colour (defaults to the status-derived fill). */
  readonly color = input<string | null>(null);
}
