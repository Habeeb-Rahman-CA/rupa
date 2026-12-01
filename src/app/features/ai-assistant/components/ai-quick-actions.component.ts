import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

/** Identifier of one of the three one-shot analyses. */
export type AiQuickActionType = 'health' | 'insights' | 'savings';

interface QuickAction {
  id: AiQuickActionType;
  label: string;
  hint: string;
  icon: string;
}

/**
 * The three quick actions above the chat input: Financial Health, Spending
 * Insights and Savings Recommendations. Purely presentational — the page
 * calls the service and renders whatever comes back.
 */
@Component({
  selector: 'app-ai-quick-actions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div class="quick-actions" role="group" aria-label="Quick actions">
      @for (action of actions; track action.id) {
        <button
          type="button"
          class="action"
          [attr.data-action]="action.id"
          [disabled]="disabled()"
          (click)="actionSelected.emit(action.id)"
        >
          <span class="icon" aria-hidden="true">
            <lucide-icon [name]="action.icon" />
          </span>
          <span class="text">
            <span class="label">{{ action.label }}</span>
            <span class="hint">{{ action.hint }}</span>
          </span>
        </button>
      }
    </div>
  `,
  styles: [
    `
      .quick-actions {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 10px;
      }
      .action {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px;
        text-align: left;
        border-radius: var(--app-radius-md);
        background: var(--app-surface);
        border: 1px solid var(--app-hairline);
        box-shadow: var(--app-shadow-sm);
        cursor: pointer;
        color: var(--app-ink);
        font-family: inherit;
        transition:
          border-color 0.15s ease,
          transform 0.15s ease,
          background 0.15s ease;
      }
      .action:hover:not(:disabled) {
        border-color: var(--app-accent);
        transform: translateY(-1px);
      }
      .action:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }

      .icon {
        width: 36px;
        height: 36px;
        flex: 0 0 auto;
        border-radius: 12px;
        display: grid;
        place-items: center;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .icon lucide-icon {
        width: 18px;
        height: 18px;
      }

      .text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .label {
        font-size: 13px;
        font-weight: 600;
        color: var(--app-ink);
      }
      .hint {
        font-size: 11px;
        color: var(--app-ink-muted);
      }
    `,
  ],
})
export class AiQuickActionsComponent {
  readonly disabled = input<boolean>(false);
  readonly actionSelected = output<AiQuickActionType>();

  readonly actions: QuickAction[] = [
    {
      id: 'health',
      label: 'Financial Health',
      hint: 'Income, savings, budgets & debts',
      icon: 'gauge',
    },
    {
      id: 'insights',
      label: 'Spending Insights',
      hint: 'Top categories & unusual spends',
      icon: 'trending-up',
    },
    {
      id: 'savings',
      label: 'Savings Ideas',
      hint: 'Practical, data-based suggestions',
      icon: 'piggy-bank',
    },
  ];
}
