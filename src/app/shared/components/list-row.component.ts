import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

export type ListRowTone = 'positive' | 'negative' | 'neutral';

/**
 * Shared 4-column responsive history/activity row:
 * icon pill + title/meta + right-aligned amount + action buttons slot.
 */
@Component({
  selector: 'app-list-row',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <li class="list-row">
      @if (icon()) {
        <div class="list-row__icon" [attr.data-tone]="tone()" aria-hidden="true">
          <lucide-icon [name]="icon()!" />
        </div>
      }
      <div class="list-row__main">
        <div class="list-row__title">{{ title() }}</div>
        @if (meta()) {
          <div class="list-row__meta">{{ meta() }}</div>
        }
      </div>
      @if (amount() !== null) {
        <div class="list-row__amount" [attr.data-tone]="tone()">
          {{ amount() }}
        </div>
      }
      <div class="list-row__actions">
        <ng-content select="[row-actions]" />
      </div>
    </li>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      :host(:last-child) .list-row {
        border-bottom: 0;
      }
      .list-row {
        display: grid;
        grid-template-columns: 30px minmax(0, 1fr) auto auto;
        gap: 9px;
        align-items: center;
        padding: 10px 0;
        border-bottom: 1px solid var(--app-hairline);
      }
      .list-row__icon {
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        border-radius: 10px;
        background: var(--app-positive-soft);
        color: var(--app-positive);
      }
      .list-row__icon[data-tone='negative'] {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .list-row__icon[data-tone='neutral'] {
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .list-row__icon lucide-icon {
        width: 15px;
        height: 15px;
      }
      .list-row__main {
        min-width: 0;
      }
      .list-row__title {
        overflow: hidden;
        color: var(--app-ink);
        font-size: 13px;
        font-weight: 600;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .list-row__meta {
        margin-top: 2px;
        overflow: hidden;
        color: var(--app-ink-muted);
        font-size: 11.5px;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .list-row__amount {
        font-size: 13px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        color: var(--app-ink);
      }
      .list-row__amount[data-tone='positive'] {
        color: var(--app-positive);
      }
      .list-row__amount[data-tone='negative'] {
        color: var(--app-negative);
      }
      .list-row__actions {
        display: inline-flex;
        align-items: center;
        gap: 2px;
      }
      .list-row__actions ::ng-deep button {
        width: 32px;
        height: 32px;
      }
      .list-row__actions ::ng-deep button lucide-icon {
        width: 17px;
        height: 17px;
      }
      @media (max-width: 480px) {
        .list-row {
          grid-template-columns: 30px minmax(0, 1fr) auto;
        }
        .list-row__actions {
          grid-column: 3;
          grid-row: 1;
        }
        .list-row__amount {
          grid-column: 2;
          grid-row: 2;
          justify-self: start;
        }
      }
    `,
  ],
})
export class ListRowComponent {
  readonly icon = input<string | null>(null);
  readonly tone = input<ListRowTone>('neutral');
  readonly title = input.required<string>();
  readonly meta = input<string | null>(null);
  readonly amount = input<string | null>(null);
}
