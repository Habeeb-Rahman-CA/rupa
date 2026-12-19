import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

/**
 * Shared container for card history lists (money held, wallets, subscriptions,
 * budgets) with an optional uppercase heading + count header.
 *
 * Set `[collapsible]="true"` to render the history as a smooth accordion that
 * starts collapsed (or open when `[defaultOpen]="true"`).
 */
@Component({
  selector: 'app-history-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, LucideAngularModule],
  template: `
    <ng-template #listContent>
      <ul class="history-list">
        <ng-content />
      </ul>
    </ng-template>

    @if (collapsible()) {
      <button
        type="button"
        class="history-toggle"
        [class.open]="isOpen()"
        [attr.aria-expanded]="isOpen()"
        (click)="toggle()"
      >
        <span class="toggle-title">{{ heading() || 'History' }}</span>
        <span class="toggle-trailing">
          @if (count() !== null) {
            <span class="toggle-count">{{ count() }}</span>
          }
          <lucide-icon name="chevron-down" class="toggle-chevron" aria-hidden="true" />
        </span>
      </button>
      <div class="history-panel" [class.open]="isOpen()">
        <div class="history-panel-inner">
          <ng-container *ngTemplateOutlet="listContent" />
        </div>
      </div>
    } @else {
      @if (heading()) {
        <div class="history-heading">
          <span>{{ heading() }}</span>
          @if (count() !== null) {
            <span>{{ count() }}</span>
          }
        </div>
      }
      <ng-container *ngTemplateOutlet="listContent" />
    }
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
      .history-toggle {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        margin-top: 14px;
        padding: 9px 12px;
        border: 1px solid var(--app-hairline);
        border-radius: var(--app-radius-md);
        background: var(--app-surface-2, var(--app-bg-hover));
        color: var(--app-ink-muted);
        font: inherit;
        cursor: pointer;
        transition:
          background-color 160ms ease,
          border-color 160ms ease,
          color 160ms ease;
      }
      .history-toggle:hover {
        background: var(--app-bg-hover);
        color: var(--app-ink);
      }
      .history-toggle.open {
        border-color: var(--app-hairline);
        color: var(--app-ink);
      }
      .history-toggle:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .toggle-title {
        font-size: 11.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }
      .toggle-trailing {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .toggle-count {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 20px;
        height: 20px;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
        font-size: 11px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .toggle-chevron {
        width: 16px;
        height: 16px;
        color: var(--app-ink-muted);
        transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .history-toggle.open .toggle-chevron {
        transform: rotate(180deg);
        color: var(--app-accent);
      }
      .history-panel {
        display: grid;
        grid-template-rows: 0fr;
        opacity: 0;
        transition:
          grid-template-rows 240ms cubic-bezier(0.22, 1, 0.36, 1),
          opacity 200ms ease;
      }
      .history-panel.open {
        grid-template-rows: 1fr;
        opacity: 1;
      }
      .history-panel-inner {
        overflow: hidden;
        min-height: 0;
      }
      .history-panel.open .history-list {
        padding-top: 6px;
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
  readonly collapsible = input(false);
  readonly defaultOpen = input(false);

  private readonly toggled = signal<boolean | null>(null);
  protected readonly isOpen = computed(() => this.toggled() ?? this.defaultOpen());

  protected toggle(): void {
    this.toggled.set(!this.isOpen());
  }
}
