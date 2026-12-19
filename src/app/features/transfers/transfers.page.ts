import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { OverlayService } from '@core/ui/overlay.service';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';

import { AccountTransfer } from '@core/models/domain.models';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { TransfersService } from '@core/data/transfers.service';
import { ApplicationFeaturesService } from '@core/platform/application-features.service';
import { EmptyStateComponent } from '@shared/ui/empty-state.component';
import { IconActionButtonComponent } from '@shared/ui/icon-action-button.component';
import { LoadingStateComponent } from '@shared/ui/loading-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header.component';
import { OverviewCardComponent } from '@shared/ui/overview-card.component';
import { SignedMoneyPipe } from '@shared/pipes/signed-money.pipe';
import { openConfirm } from '@shared/overlays/confirm-dialog.component';
import { AppSheetsService } from '@core/ui/app-sheets.service';
import { ToastService } from '@core/ui/toast.service';
import { formatInr } from '@shared/utils/currency-utils';

@Component({
  selector: 'app-transfers-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButtonModule,
    LucideAngularModule,
    PageHeaderComponent,
    OverviewCardComponent,
    EmptyStateComponent,
    IconActionButtonComponent,
    LoadingStateComponent,
    SignedMoneyPipe,
  ],
  template: `
    @if (transfersEnabled()) {
      <app-page-header title="Transfers" subtitle="Move money between your accounts">
        <button
          class="header-add-btn"
          type="button"
          (click)="openAdd()"
          [disabled]="accounts().length < 2"
        >
          <lucide-icon name="plus" />
          <span>Transfer</span>
        </button>
      </app-page-header>

      @if (!isAvailable()) {
        <app-empty-state
          icon="arrow-left-right"
          title="Transfers need setup"
          message="Apply database migration 0009_account_transfers.sql, then reload the app."
        />
      } @else if (isLoading() && transfers().length === 0) {
        <app-loading-state label="Loading transfers…" />
      } @else if (accounts().length < 2) {
        <app-empty-state
          icon="landmark"
          title="Add two accounts first"
          message="Transfers need a source and destination account. Add another account to get started."
        />
      } @else if (transfers().length === 0) {
        <app-empty-state
          icon="arrow-left-right"
          title="No transfers yet"
          message="Move money between your accounts without affecting income or expense totals."
        >
          <button actions mat-flat-button color="primary" (click)="openAdd()">
            <lucide-icon name="arrow-left-right" />
            Make a transfer
          </button>
        </app-empty-state>
      } @else {
        <app-overview-card
          icon="arrow-left-right"
          label="Transfer history"
          [value]="transfers().length + ' transfer' + (transfers().length === 1 ? '' : 's')"
          meta="Excluded from income & expenses"
          [compact]="true"
        />

        <ul class="transfer-list">
          @for (transfer of transfers(); track transfer.id) {
            <li class="transfer-card app-card">
              <div class="transfer-head">
                <div class="transfer-route">
                  <div class="account-icon source"><lucide-icon name="arrow-up-right" /></div>
                  <div class="route-copy">
                    <strong>{{ accountLabel(transfer.source_account_id) }}</strong>
                    <span>To {{ accountLabel(transfer.destination_account_id) }}</span>
                  </div>
                </div>
                <div class="transfer-amount">{{ transfer.amount | signedMoney }}</div>
              </div>

              <div class="transfer-meta">
                <span
                  ><lucide-icon name="calendar" />
                  {{ transfer.occurred_on | date: 'MMM d, y' }}</span
                >
                @if (transfer.notes) {
                  <span class="note"><lucide-icon name="sticky-note" /> {{ transfer.notes }}</span>
                }
              </div>

              <div class="transfer-actions">
                <button mat-stroked-button type="button" (click)="openEdit(transfer)">
                  <lucide-icon name="pencil" /> Edit
                </button>
                <app-icon-action
                  icon="trash-2"
                  tone="danger"
                  size="md"
                  ariaLabel="Delete transfer"
                  (clicked)="confirmDelete(transfer)"
                />
              </div>
            </li>
          }
        </ul>
      }
    } @else {
      <app-empty-state
        icon="git-merge"
        title="Transfers disabled"
        message="Transfers have been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      .transfer-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .transfer-card {
        padding: 16px;
      }
      .transfer-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .transfer-route {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }
      .account-icon {
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        border-radius: 12px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .account-icon lucide-icon {
        width: 19px;
        height: 19px;
      }
      .route-copy {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }
      .route-copy strong,
      .route-copy span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .route-copy strong {
        color: var(--app-ink);
        font-size: 14px;
      }
      .route-copy span {
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .transfer-amount {
        flex: 0 0 auto;
        color: var(--app-accent);
        font-size: 17px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .transfer-meta {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 14px;
        margin-top: 13px;
        padding-top: 11px;
        border-top: 1px solid var(--app-hairline);
        color: var(--app-ink-muted);
        font-size: 11px;
      }
      .transfer-meta span {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
      }
      .transfer-meta lucide-icon {
        width: 14px;
        height: 14px;
        flex: 0 0 auto;
      }
      .transfer-meta .note {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .transfer-actions {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 40px;
        gap: 8px;
        margin-top: 13px;
      }
      .transfer-actions button:first-child {
        min-height: 40px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
      }
      .transfer-actions button:first-child lucide-icon {
        width: 16px;
        height: 16px;
        margin-right: 4px;
      }
      .delete-btn {
        width: 40px;
        height: 40px;
        border-radius: 999px !important;
        background: var(--app-negative-soft) !important;
        color: var(--app-negative) !important;
      }
      .delete-btn lucide-icon {
        width: 18px;
        height: 18px;
      }
      @media (max-width: 480px) {
        .transfer-head {
          align-items: flex-start;
        }
      }
    `,
  ],
})
export class TransfersPage {
  private readonly toast = inject(ToastService);
  private readonly transfersService = inject(TransfersService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly sheets = inject(AppSheetsService);
  private readonly dialog = inject(MatDialog);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly transfersEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('TRANSFERS'),
  );

  readonly transfers = this.transfersService.transfers;
  readonly isLoading = this.transfersService.isLoading;
  readonly isAvailable = this.transfersService.isAvailable;
  readonly accounts = this.bankAccountsService.bankAccounts;

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  openAdd(): void {
    if (this.accounts().length < 2) {
      this.toast.info('Add at least two bank accounts first.');
      return;
    }
    this.sheets.openTransfer();
  }

  openEdit(transfer: AccountTransfer): void {
    this.sheets.openTransfer(transfer);
  }

  accountLabel(id: string): string {
    const account = this.accounts().find((item) => item.id === id);
    return account?.account_name || account?.bank_name || 'Unknown account';
  }

  async confirmDelete(transfer: AccountTransfer): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Delete transfer?',
      message: `This will return ${formatInr(transfer.amount)} to the source account and remove both linked ledger entries.`,
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (!ok) return;

    try {
      await this.transfersService.delete(transfer.id);
      this.toast.success('Transfer deleted.');
    } catch (error: unknown) {
      this.toast.error(error, 'Could not delete the transfer.');
    }
  }
}
