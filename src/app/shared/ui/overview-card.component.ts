import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

/**
 * Shared summary banner card used at the top of balance/history list pages
 * (Cards, Wallets, Transfers).
 *
 * Displays a leading tinted icon, a micro-label, a primary figure/headline,
 * and an optional right-aligned meta count or note.
 */
@Component({
  selector: 'app-overview-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <section class="overview app-card" [class.compact]="compact()">
      <div class="overview-icon">
        <lucide-icon [name]="icon()" />
      </div>
      <div>
        <span class="micro-label">{{ label() }}</span>
        <strong>{{ value() }}</strong>
      </div>
      @if (meta()) {
        <span class="overview-meta">{{ meta() }}</span>
      }
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .overview {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 14px;
        padding: 14px 16px;
      }
      .overview-icon {
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        border-radius: 14px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .overview-icon lucide-icon {
        width: 19px;
        height: 19px;
      }
      .overview strong {
        display: block;
        margin-top: 2px;
        color: var(--app-ink);
        font-size: 20px;
        font-variant-numeric: tabular-nums;
      }
      .overview.compact strong {
        font-size: 16px;
      }
      .overview-meta {
        margin-left: auto;
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .overview.compact .overview-meta {
        font-size: 11px;
        text-align: right;
      }
      @media (max-width: 480px) {
        .overview.compact .overview-meta {
          max-width: 112px;
        }
      }
    `,
  ],
})
export class OverviewCardComponent {
  readonly icon = input.required<string>();
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly meta = input<string>('');
  readonly compact = input(false);
}
