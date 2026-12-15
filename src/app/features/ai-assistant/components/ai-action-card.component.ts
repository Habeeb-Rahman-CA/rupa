import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

import { ChatActionEntity, PendingChatAction } from '../../../core/services/ai-chat-tools';

/** Lucide icon per data family — keeps the card scannable at a glance. */
const ENTITY_ICON: Record<ChatActionEntity, string> = {
  transaction: 'receipt',
  money_held: 'handshake',
  debt: 'handshake',
  category: 'tag',
  person: 'circle-user',
  wallet: 'wallet',
  budget: 'percent',
  transfer: 'arrow-left-right',
  subscription: 'repeat',
  interest: 'landmark',
};

/**
 * The confirmation card rendered under an assistant bubble when a change is
 * pending: what will be written, the resolved details, and the two taps that
 * decide it. Purely presentational — the write itself runs in
 * `AiFinancialAssistantService.confirmAction()`.
 */
@Component({
  selector: 'app-ai-action-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <section
      class="card"
      [class.is-delete]="action().verb === 'delete'"
      [class.is-done]="action().status === 'done'"
      [class.is-failed]="action().status === 'failed'"
      [class.is-cancelled]="action().status === 'cancelled'"
      [attr.aria-label]="action().title"
    >
      <header class="head">
        <span class="icon" aria-hidden="true">
          <lucide-icon [name]="icon()" />
        </span>
        <div class="titles">
          <strong>{{ action().title }}</strong>
          <p class="summary">{{ action().summary }}</p>
        </div>
        <span
          class="status"
          [class.is-success]="action().status === 'done'"
          [class.is-error]="action().status === 'failed'"
          [class.is-muted]="action().status === 'cancelled'"
          >{{ statusLabel() }}</span
        >
      </header>

      @if (action().fields.length) {
        <dl class="fields">
          @for (f of action().fields; track f.label) {
            <div class="row">
              <dt>{{ f.label }}</dt>
              <dd>{{ f.value }}</dd>
            </div>
          }
        </dl>
      }

      @if (action().status === 'failed' && action().error) {
        <p class="error" role="alert">
          <lucide-icon name="alert-circle" />
          <span>{{ action().error }}</span>
        </p>
      }

      @if (action().status === 'pending' || action().status === 'executing') {
        <div class="actions">
          <button
            type="button"
            class="btn cancel"
            (click)="cancel.emit()"
            [disabled]="action().status === 'executing'"
          >
            Cancel
          </button>
          <button
            type="button"
            class="btn confirm"
            (click)="confirm.emit()"
            [disabled]="action().status === 'executing'"
          >
            @if (action().status === 'executing') {
              <span class="spinner" aria-hidden="true"></span>
              Saving…
            } @else {
              <lucide-icon name="check" />
              Confirm
            }
          </button>
        </div>
      }
    </section>
  `,
  styles: [
    `
      .card {
        margin: 4px 0 10px 42px;
        max-width: min(78%, 560px);
        padding: 12px 14px;
        border-radius: var(--app-radius-md);
        background: var(--app-surface);
        border: 1px solid var(--app-hairline);
        border-left: 3px solid var(--app-accent);
        box-shadow: var(--app-shadow-sm);
      }
      .card.is-delete {
        border-left-color: var(--app-negative);
      }
      .card.is-done {
        border-left-color: var(--app-positive);
      }
      .card.is-failed {
        border-left-color: var(--app-negative);
      }
      .card.is-cancelled {
        border-left-color: var(--app-hairline);
        opacity: 0.75;
      }

      .head {
        display: flex;
        gap: 10px;
        align-items: flex-start;
      }

      .icon {
        width: 28px;
        height: 28px;
        flex: 0 0 auto;
        border-radius: 999px;
        display: grid;
        place-items: center;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .is-delete .icon {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .icon lucide-icon {
        width: 15px;
        height: 15px;
      }

      .titles {
        flex: 1 1 auto;
        min-width: 0;
      }
      .titles strong {
        display: block;
        font-size: 13px;
        font-weight: 600;
        color: var(--app-ink);
      }
      .summary {
        margin: 2px 0 0;
        font-size: 13px;
        line-height: 1.45;
        color: var(--app-ink-muted);
        overflow-wrap: anywhere;
      }

      .status {
        flex: 0 0 auto;
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        padding: 3px 7px;
        border-radius: 999px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .status.is-success {
        background: var(--app-positive-soft);
        color: var(--app-positive);
      }
      .status.is-error {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .status.is-muted {
        background: var(--app-canvas);
        color: var(--app-ink-subtle);
      }

      .fields {
        margin: 10px 0 0;
        display: grid;
        gap: 4px;
      }
      .row {
        display: flex;
        gap: 12px;
        justify-content: space-between;
        font-size: 12.5px;
        line-height: 1.45;
      }
      .row dt {
        color: var(--app-ink-subtle);
        flex: 0 0 auto;
      }
      .row dd {
        margin: 0;
        color: var(--app-ink);
        text-align: right;
        overflow-wrap: anywhere;
      }

      .error {
        display: flex;
        gap: 6px;
        align-items: flex-start;
        margin: 10px 0 0;
        font-size: 12.5px;
        line-height: 1.45;
        color: var(--app-negative);
      }
      .error lucide-icon {
        width: 14px;
        height: 14px;
        flex: 0 0 auto;
        margin-top: 2px;
      }

      .actions {
        display: flex;
        gap: 8px;
        justify-content: flex-end;
        margin-top: 12px;
      }

      .btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 14px;
        border-radius: var(--app-radius-sm);
        font-size: 13px;
        font-weight: 600;
        border: 1px solid var(--app-hairline);
        background: transparent;
        color: var(--app-ink-muted);
        cursor: pointer;
      }
      .btn:disabled {
        opacity: 0.6;
        cursor: default;
      }
      .btn.confirm {
        background: var(--app-accent);
        border-color: transparent;
        color: var(--app-ink-inverse);
      }
      .is-delete .btn.confirm {
        background: var(--app-negative);
      }
      .btn lucide-icon {
        width: 14px;
        height: 14px;
      }

      .spinner {
        width: 13px;
        height: 13px;
        border-radius: 999px;
        border: 2px solid currentColor;
        border-top-color: transparent;
        animation: spin 0.7s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }

      @media (max-width: 560px) {
        .card {
          margin-left: 0;
          max-width: 100%;
        }
      }
    `,
  ],
})
export class AiActionCardComponent {
  readonly action = input.required<PendingChatAction>();

  /** User tapped Confirm — the service runs the write. */
  readonly confirm = output<void>();
  /** User tapped Cancel — nothing is written. */
  readonly cancel = output<void>();

  readonly icon = computed(() => ENTITY_ICON[this.action().entity] ?? 'info');

  readonly statusLabel = computed(() => {
    switch (this.action().status) {
      case 'executing':
        return 'Saving';
      case 'done':
        return 'Saved';
      case 'failed':
        return 'Failed';
      case 'cancelled':
        return 'Cancelled';
      default:
        return 'Confirm?';
    }
  });
}
