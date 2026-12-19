import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Shared container for card history lists (money held, wallets, subscriptions,
 * budgets) with an optional uppercase heading + count header.
 */
@Component({
  selector: 'app-history-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (heading()) {
      <div class="history-heading">
        <span>{{ heading() }}</span>
        @if (count() !== null) {
          <span>{{ count() }}</span>
        }
      </div>
    }
    <ul class="history-list">
      <ng-content />
    </ul>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .history-heading {
        display: flex;
        justify-content: space-between;
        margin-top: 18px;
        padding-bottom: 8px;
        border-bottom: 1px solid var(--app-hairline);
        color: var(--app-ink-muted);
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }
      .history-list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
    `,
  ],
})
export class HistoryListComponent {
  readonly heading = input<string | null>(null);
  readonly count = input<number | null>(null);
}
