import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { OverlayService } from '../../core/ui/overlay.service';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';

import { MoneyHeldTransaction } from '../../core/models/domain.models';
import { MoneyHeldBalance, MoneyHeldService } from '../../core/services/money-held.service';
import { ApplicationFeaturesService } from '../../core/services/application-features.service';
import { PageHeaderComponent } from '../../shared/components/page-header.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { LoadingStateComponent } from '../../shared/components/loading-state.component';
import { SignedMoneyPipe } from '../../shared/pipes/signed-money.pipe';
import { openConfirm } from '../../shared/components/confirm-dialog.component';
import { AppSectionTabsComponent } from '../../shared/components/app-section-tabs.component';
import { AppAvatarComponent } from '../../shared/components/app-avatar.component';
import { HistoryListComponent } from '../../shared/components/history-list.component';
import { ListRowComponent } from '../../shared/components/list-row.component';
import { ToastService } from '../../core/ui/toast.service';
import { AppSheetsService } from '../../core/ui/app-sheets.service';

@Component({
  selector: 'app-money-held-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButtonModule,
    LucideAngularModule,
    PageHeaderComponent,
    EmptyStateComponent,
    LoadingStateComponent,
    SignedMoneyPipe,
    AppSectionTabsComponent,
    AppAvatarComponent,
    HistoryListComponent,
    ListRowComponent,
  ],
  template: `
    @if (moneyHeldEnabled()) {
      <app-page-header title="Money Held" subtitle="Money kept on behalf of other people">
        <button class="add-person-btn" type="button" (click)="openAddPerson()">
          <lucide-icon name="plus" />
          <span>Add person</span>
        </button>
      </app-page-header>

      <app-section-tabs
        [tabs]="[
          { icon: 'handshake', label: 'Owed', hint: 'Loans and IOUs', link: '/debts' },
          { icon: 'wallet', label: 'Held', hint: 'For other people', link: '/money-held' },
          { icon: 'percent', label: 'Interest', hint: 'Riba tracker', link: '/interest' },
        ]"
      />

      @if (!isAvailable()) {
        <app-empty-state
          icon="info"
          title="Money Held needs setup"
          message="Apply database migration 0008_money_held.sql, then reload the app."
        />
      } @else if (isLoading() && heldPeople().length === 0) {
        <app-loading-state label="Loading money held…" />
      } @else if (heldPeople().length === 0) {
        <app-empty-state
          icon="wallet"
          title="No money held yet"
          message="Add someone, then record money received on their behalf."
        >
          <button actions mat-flat-button color="primary" (click)="openAddPerson()">
            <lucide-icon name="plus" />
            Add a person
          </button>
        </app-empty-state>
      } @else {
        <section class="summary app-card">
          <div class="summary-main">
            <div class="summary-icon"><lucide-icon name="wallet" /></div>
            <div>
              <div class="micro-label">Total money held</div>
              <div class="summary-total">{{ totalHeld() | signedMoney }}</div>
            </div>
          </div>
          <div class="summary-count">
            <strong>{{ peopleCount() }}</strong>
            <span>{{ peopleCount() === 1 ? 'person' : 'people' }}</span>
          </div>
        </section>

        @for (balance of balances(); track balance.id) {
          <section class="person-card app-card">
            <div class="person-head">
              <div class="person-info">
                <app-avatar [name]="balance.name" />
                <div>
                  <h2>{{ balance.name }}</h2>
                  <span class="record-count">
                    {{ balance.records.length }} record{{ balance.records.length === 1 ? '' : 's' }}
                  </span>
                </div>
              </div>
              <div class="person-balance" [class.settled]="balance.outstanding <= 0">
                <span class="micro-label">Outstanding</span>
                <strong>{{ balance.outstanding | signedMoney }}</strong>
              </div>
            </div>

            <div class="person-actions">
              <button
                mat-stroked-button
                class="held-action-btn receive-btn"
                (click)="openRecord(balance, 'received')"
              >
                <lucide-icon name="arrow-down" /> Received
              </button>
              <button
                mat-stroked-button
                class="held-action-btn return-btn"
                (click)="openRecord(balance, 'returned')"
                [disabled]="balance.outstanding <= 0"
              >
                <lucide-icon name="arrow-up" /> Return money
              </button>
            </div>

            @if (balance.records.length > 0) {
              <app-history-list heading="Transaction history">
                @for (record of balance.records; track record.id) {
                  <app-list-row
                    [icon]="record.direction === 'received' ? 'arrow-down' : 'arrow-up'"
                    [tone]="record.direction === 'received' ? 'positive' : 'negative'"
                    [title]="record.direction === 'received' ? 'Money received' : 'Money returned'"
                    [meta]="
                      (record.occurred_on | date: 'MMM d, y') +
                      ' · ' +
                      (record.payment_mode === 'bank' ? 'Bank' : 'Cash') +
                      (record.notes ? ' · ' + record.notes : '')
                    "
                    [amount]="
                      record.amount | signedMoney: (record.direction === 'received' ? 'in' : 'out')
                    "
                  >
                    <button
                      row-actions
                      mat-icon-button
                      type="button"
                      aria-label="Delete money-held record"
                      (click)="confirmDelete(record)"
                    >
                      <lucide-icon name="trash-2" />
                    </button>
                  </app-list-row>
                }
              </app-history-list>
            } @else {
              <div class="history-empty">No transactions recorded yet.</div>
            }
          </section>
        }
      }
    } @else {
      <app-empty-state
        icon="wallet"
        title="Money held disabled"
        message="Money held has been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      .add-person-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 40px;
        padding: 0 14px;
        border: 0;
        border-radius: 999px;
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        cursor: pointer;
        font: inherit;
        font-size: 13px;
        font-weight: 600;
      }
      .add-person-btn lucide-icon {
        width: 17px;
        height: 17px;
      }
      .summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 12px;
        padding: 16px 20px;
      }
      .summary-main,
      .person-info {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .summary-icon {
        display: grid;
        place-items: center;
        width: 44px;
        height: 44px;
        border-radius: 14px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .summary-total {
        margin-top: 2px;
        color: var(--app-ink);
        font-size: 24px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .summary-count {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .summary-count strong {
        color: var(--app-ink);
        font-size: 20px;
      }
      .privacy-note {
        display: flex;
        align-items: center;
        gap: 7px;
        margin: 0 4px 14px;
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .privacy-note lucide-icon {
        width: 15px;
        height: 15px;
        flex: 0 0 auto;
      }
      .person-card {
        margin-bottom: 16px;
        padding: 16px;
      }
      .person-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h2 {
        margin: 0;
        color: var(--app-ink);
        font-size: 15px;
        font-weight: 700;
      }
      .record-count {
        display: block;
        margin-top: 2px;
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .person-balance {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        min-width: 0;
      }
      .person-balance strong {
        margin-top: 2px;
        color: var(--app-positive);
        font-size: 17px;
        font-variant-numeric: tabular-nums;
      }
      .person-balance.settled strong {
        color: var(--app-ink-muted);
      }
      .person-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-top: 14px;
      }
      .person-actions button {
        min-width: 0;
        min-height: 40px;
        border-radius: 999px !important;
        font-size: 12px;
        font-weight: 700;
      }
      .person-actions .receive-btn {
        border-color: var(--app-positive) !important;
        background: var(--app-positive-soft) !important;
        color: var(--app-positive) !important;
      }
      .person-actions .return-btn {
        border-color: var(--app-negative) !important;
        background: var(--app-negative-soft) !important;
        color: var(--app-negative) !important;
      }
      .person-actions .return-btn[disabled],
      .person-actions .return-btn.mat-mdc-button-disabled {
        border-color: var(--app-hairline) !important;
        background: var(--app-bg-hover) !important;
        color: var(--app-ink-muted) !important;
        cursor: not-allowed;
      }
      .person-actions .receive-btn:hover {
        background: rgba(22, 163, 74, 0.2) !important;
      }
      .person-actions .return-btn:hover:not(:disabled) {
        background: rgba(239, 68, 68, 0.18) !important;
      }
      .person-actions lucide-icon {
        width: 16px;
        height: 16px;
        margin-right: 4px;
      }
      @media (max-width: 480px) {
        .add-person-btn span {
          display: none;
        }
        .add-person-btn {
          width: 40px;
          justify-content: center;
          padding: 0;
        }
        .person-head {
          align-items: flex-start;
        }
      }
    `,
  ],
})
export class MoneyHeldPage {
  private readonly toast = inject(ToastService);
  private readonly moneyHeldService = inject(MoneyHeldService);
  private readonly sheets = inject(AppSheetsService);
  private readonly dialog = inject(MatDialog);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly moneyHeldEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('MONEY_HELD'),
  );

  readonly heldPeople = this.moneyHeldService.heldPeople;
  readonly balances = this.moneyHeldService.balances;
  readonly totalHeld = this.moneyHeldService.totalHeld;
  readonly peopleCount = this.moneyHeldService.peopleCount;
  readonly isLoading = this.moneyHeldService.isLoading;
  readonly isAvailable = this.moneyHeldService.isAvailable;

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  openAddPerson(): void {
    this.sheets.openAddMoneyHeldPerson();
  }

  openRecord(balance: MoneyHeldBalance, direction: 'received' | 'returned'): void {
    this.sheets.openMoneyHeld({
      heldPersonId: balance.id,
      personName: balance.name,
      direction,
    });
  }

  async confirmDelete(record: MoneyHeldTransaction): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Delete money-held record?',
      message: 'The person’s balance will be recalculated from the remaining records.',
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (!ok) return;
    try {
      await this.moneyHeldService.delete(record);
      this.toast.success('Money-held record deleted.');
    } catch (error: unknown) {
      this.toast.error(error, 'Couldn’t delete — please try again.');
    }
  }
}
