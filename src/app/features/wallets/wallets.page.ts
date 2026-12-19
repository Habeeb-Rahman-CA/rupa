import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { OverlayService } from '../../core/ui/overlay.service';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';

import { Wallet, WalletTransaction } from '../../core/models/domain.models';
import { WalletsService } from '../../core/services/wallets.service';
import { ApplicationFeaturesService } from '../../core/services/application-features.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { LoadingStateComponent } from '../../shared/components/loading-state.component';
import { PageHeaderComponent } from '../../shared/components/page-header.component';
import { SignedMoneyPipe } from '../../shared/pipes/signed-money.pipe';
import { openConfirm } from '../../shared/components/confirm-dialog.component';
import { AppSectionTabsComponent } from '../../shared/components/app-section-tabs.component';
import { HistoryListComponent } from '../../shared/components/history-list.component';
import { ListRowComponent } from '../../shared/components/list-row.component';
import { WalletDialogComponent, WalletDialogData } from './wallet-dialog.component';
import { ToastService } from '../../core/ui/toast.service';
import { AppSheetsService } from '../../core/ui/app-sheets.service';

@Component({
  selector: 'app-wallets-page',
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
    HistoryListComponent,
    ListRowComponent,
  ],
  template: `
    @if (walletsEnabled()) {
      <app-page-header title="Wallets" subtitle="Manage balances and transactions">
        <button class="add-wallet-btn" type="button" (click)="openAddWallet()">
          <lucide-icon name="plus" />
          <span>Add wallet</span>
        </button>
      </app-page-header>

      <app-section-tabs
        [tabs]="[
          {
            icon: 'credit-card',
            label: 'Cards',
            hint: 'Bank accounts and cards',
            link: '/bank-accounts',
          },
          { icon: 'wallet', label: 'Wallets', hint: 'Prepaid balances', link: '/wallets' },
          { icon: 'repeat', label: 'Subs', hint: 'Recurring plans', link: '/subscriptions' },
        ]"
      />

      @if (!isAvailable()) {
        <app-empty-state
          icon="wallet"
          title="Wallets need setup"
          message="Apply database migration 0011_wallets.sql, then reload the app."
        />
      } @else if (isLoading() && wallets().length === 0) {
        <app-loading-state label="Loading wallets…" />
      } @else if (wallets().length === 0) {
        <app-empty-state
          icon="wallet"
          title="Keep every wallet in one place"
          message="Track Amazon Pay, Paytm, metro cards, and other prepaid balances without mixing recharges with income."
        >
          <button actions mat-flat-button color="primary" (click)="openAddWallet()">
            <lucide-icon name="plus" /> Add your first wallet
          </button>
        </app-empty-state>
      } @else {
        <section class="overview app-card">
          <div class="overview-icon"><lucide-icon name="wallet" /></div>
          <div>
            <span class="micro-label">Wallet balance</span>
            <strong>{{ totalBalance() | signedMoney }}</strong>
          </div>
          <span class="overview-count"
            >{{ wallets().length }} wallet{{ wallets().length === 1 ? '' : 's' }}</span
          >
        </section>

        <div class="wallet-list">
          @for (wallet of wallets(); track wallet.id) {
            <section class="wallet-card app-card" [class.low-balance]="isLow(wallet)">
              <div class="wallet-face" [attr.data-theme]="wallet.theme">
                <header class="wallet-face-head">
                  <div class="wallet-identity">
                    <div class="wallet-icon"><lucide-icon name="wallet" /></div>
                    <div class="wallet-copy">
                      <span class="wallet-eyebrow">Stored-value wallet</span>
                      <h2>{{ wallet.name }}</h2>
                    </div>
                  </div>
                  <button
                    class="wallet-edit"
                    mat-icon-button
                    type="button"
                    aria-label="Edit wallet"
                    (click)="openEditWallet(wallet)"
                  >
                    <lucide-icon name="pencil" />
                  </button>
                </header>

                <div class="wallet-face-balance">
                  <span>Available balance</span>
                  <strong>{{ wallet.balance | signedMoney }}</strong>
                </div>

                <div class="wallet-face-foot">
                  <span class="wallet-status">
                    <i [class.alert-dot]="isLow(wallet)"></i>
                    {{ isLow(wallet) ? 'Low balance' : 'Ready to use' }}
                  </span>
                  @if (wallet.minimum_balance > 0) {
                    <span class="wallet-threshold"
                      >Alert at {{ wallet.minimum_balance | signedMoney }}</span
                    >
                  }
                  <span class="wallet-entry-count">
                    {{ walletTransactions(wallet.id).length }} entr{{
                      walletTransactions(wallet.id).length === 1 ? 'y' : 'ies'
                    }}
                  </span>
                </div>
              </div>

              @if (isLow(wallet)) {
                <div class="low-alert" role="status">
                  <lucide-icon name="alert-circle" />
                  <span>Low balance — recharge this wallet soon.</span>
                </div>
              }

              <div class="wallet-actions" aria-label="Wallet actions">
                <button
                  mat-stroked-button
                  class="recharge-btn"
                  type="button"
                  (click)="openAddTransaction(wallet, 'recharge')"
                >
                  <lucide-icon name="arrow-down" /> Recharge
                </button>
                <button
                  mat-stroked-button
                  class="spend-btn"
                  type="button"
                  (click)="openAddTransaction(wallet, 'spend')"
                >
                  <lucide-icon name="arrow-up" /> Spending
                </button>
              </div>

              @if (walletTransactions(wallet.id).length > 0) {
                <app-history-list
                  heading="Recent activity"
                  [count]="walletTransactions(wallet.id).length"
                >
                  @for (transaction of walletTransactions(wallet.id); track transaction.id) {
                    <app-list-row
                      [icon]="transaction.kind === 'recharge' ? 'arrow-down' : 'arrow-up'"
                      [tone]="transaction.kind === 'recharge' ? 'positive' : 'negative'"
                      [title]="transaction.kind === 'recharge' ? 'Recharge' : 'Wallet spending'"
                      [meta]="
                        (transaction.occurred_on | date: 'MMM d, y') +
                        (transaction.kind === 'recharge' && transaction.funding_mode
                          ? ' · ' + (transaction.funding_mode === 'bank' ? 'Bank' : 'Cash')
                          : '') +
                        (transaction.notes ? ' · ' + transaction.notes : '')
                      "
                      [amount]="
                        transaction.amount
                          | signedMoney: (transaction.kind === 'recharge' ? 'in' : 'out')
                      "
                    >
                      <ng-container row-actions>
                        <button
                          mat-icon-button
                          type="button"
                          aria-label="Edit wallet transaction"
                          (click)="openEditTransaction(wallet, transaction)"
                        >
                          <lucide-icon name="pencil" />
                        </button>
                        <button
                          mat-icon-button
                          type="button"
                          aria-label="Delete wallet transaction"
                          (click)="confirmDelete(transaction)"
                        >
                          <lucide-icon name="trash-2" />
                        </button>
                      </ng-container>
                    </app-list-row>
                  }
                </app-history-list>
              } @else {
                <div class="history-empty">No wallet activity yet.</div>
              }
            </section>
          }
        </div>
      }
    } @else {
      <app-empty-state
        icon="wallet"
        title="Wallets disabled"
        message="Wallets have been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      .add-wallet-btn {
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
      .add-wallet-btn lucide-icon {
        width: 17px;
        height: 17px;
      }
      .intro-card {
        display: flex;
        align-items: center;
        gap: 14px;
        max-width: 620px;
        margin: 0 auto;
      }
      .intro-icon,
      .overview-icon {
        display: grid;
        place-items: center;
        flex: 0 0 auto;
        border-radius: 14px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
      }
      .intro-icon {
        width: 48px;
        height: 48px;
      }
      .intro-icon lucide-icon {
        width: 22px;
        height: 22px;
      }
      .intro-card h2 {
        margin: 0;
        color: var(--app-ink);
        font-size: 16px;
      }
      .intro-card p {
        margin: 4px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.45;
      }
      .overview {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 14px;
        padding: 14px 16px;
      }
      .overview-icon {
        width: 40px;
        height: 40px;
      }
      .overview strong {
        display: block;
        margin-top: 2px;
        color: var(--app-ink);
        font-size: 20px;
        font-variant-numeric: tabular-nums;
      }
      .wallet-list {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .wallet-card {
        padding: 12px;
        overflow: hidden;
        margin: 0 0 16px;
      }
      .wallet-card.low-balance {
        box-shadow:
          0 0 0 1px rgba(239, 68, 68, 0.25),
          var(--app-shadow-md);
      }
      .wallet-face {
        position: relative;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 190px;
        overflow: hidden;
        padding: 18px;
        border-radius: var(--app-radius-lg);
        background: linear-gradient(145deg, #25282d 0%, var(--app-ink-dark) 62%, #050608 100%);
        color: #fff;
        box-shadow: 0 12px 24px rgba(15, 17, 20, 0.16);
      }
      .wallet-face[data-theme='blue'] {
        background: linear-gradient(145deg, #2563eb 0%, #1d4ed8 62%, #1e40af 100%);
      }
      .wallet-face[data-theme='purple'] {
        background: linear-gradient(145deg, #7c3aed 0%, #6d28d9 62%, #4c1d95 100%);
      }
      .wallet-face[data-theme='emerald'] {
        background: linear-gradient(145deg, #059669 0%, #047857 62%, #064e3b 100%);
      }
      .wallet-face[data-theme='sunset'] {
        background: linear-gradient(145deg, #f97316 0%, #ea580c 62%, #c2410c 100%);
      }
      .wallet-face[data-theme='gold'] {
        background: linear-gradient(145deg, #d97706 0%, #b45309 62%, #78350f 100%);
      }
      .wallet-face[data-theme='rose'] {
        background: linear-gradient(145deg, #e11d48 0%, #be123c 62%, #881337 100%);
      }
      .wallet-face::before {
        content: '';
        position: absolute;
        top: -58%;
        right: -22%;
        width: 78%;
        height: 145%;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 50%;
        box-shadow:
          0 0 0 18px rgba(255, 255, 255, 0.025),
          0 0 0 36px rgba(255, 255, 255, 0.018);
        pointer-events: none;
      }
      .wallet-face::after {
        content: '';
        position: absolute;
        right: -8%;
        bottom: 48px;
        left: -8%;
        height: 1px;
        background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.24), transparent);
        pointer-events: none;
      }
      .wallet-card.low-balance .wallet-face {
        box-shadow:
          inset 0 0 0 1px rgba(239, 68, 68, 0.48),
          0 12px 24px rgba(15, 17, 20, 0.16);
      }
      .wallet-face-head,
      .wallet-face-foot,
      .wallet-identity {
        position: relative;
        z-index: 1;
        display: flex;
        align-items: center;
      }
      .wallet-face-head {
        justify-content: space-between;
        gap: 12px;
      }
      .wallet-identity {
        gap: 11px;
        min-width: 0;
      }
      .wallet-icon {
        display: grid;
        place-items: center;
        width: 42px;
        height: 42px;
        flex: 0 0 auto;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 13px;
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
      }
      .wallet-icon lucide-icon {
        width: 20px;
        height: 20px;
      }
      .wallet-copy {
        min-width: 0;
      }
      .wallet-eyebrow {
        display: block;
        margin-bottom: 3px;
        color: rgba(255, 255, 255, 0.58);
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.13em;
        text-transform: uppercase;
      }
      .wallet-copy h2 {
        overflow: hidden;
        margin: 0;
        color: #fff;
        font-size: 16px;
        font-weight: 700;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .wallet-edit {
        width: 34px;
        height: 34px;
        flex: 0 0 auto;
        color: rgba(255, 255, 255, 0.76);
      }
      .wallet-edit:hover {
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
      }
      .wallet-edit lucide-icon {
        width: 18px;
        height: 18px;
      }
      .wallet-face-balance {
        position: relative;
        z-index: 1;
        margin: 22px 0 18px;
      }
      .wallet-face-balance span {
        display: block;
        color: rgba(255, 255, 255, 0.62);
        font-size: 11px;
      }
      .wallet-face-balance strong {
        display: block;
        margin-top: 3px;
        color: #fff;
        font-size: clamp(25px, 6vw, 31px);
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.04em;
      }
      .wallet-face-foot {
        justify-content: space-between;
        gap: 12px;
        color: rgba(255, 255, 255, 0.68);
        font-size: 10px;
        font-weight: 600;
      }
      .wallet-status {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .wallet-status i {
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--app-positive);
        box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.16);
      }
      .wallet-status i.alert-dot {
        background: var(--app-negative);
        box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.16);
      }
      .wallet-threshold {
        color: rgba(255, 255, 255, 0.48);
        font-size: 10px;
      }
      .wallet-entry-count {
        color: rgba(255, 255, 255, 0.48);
      }
      .low-alert {
        display: flex;
        align-items: center;
        gap: 7px;
        margin: 10px 2px 0;
        padding: 9px 11px;
        border-radius: 10px;
        background: var(--app-negative-soft);
        color: var(--app-negative);
        font-size: 12px;
      }
      .low-alert lucide-icon {
        width: 15px;
        height: 15px;
      }
      .wallet-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin: 14px 2px 0;
      }
      .wallet-actions button {
        min-width: 0;
        min-height: 40px;
        border-radius: 999px !important;
        font-size: 12px;
        font-weight: 700;
      }
      .wallet-actions .recharge-btn {
        border-color: var(--app-positive) !important;
        background: var(--app-positive-soft) !important;
        color: var(--app-positive) !important;
      }
      .wallet-actions .spend-btn {
        border-color: var(--app-negative) !important;
        background: var(--app-negative-soft) !important;
        color: var(--app-negative) !important;
      }
      .wallet-actions lucide-icon {
        width: 16px;
        height: 16px;
        margin-right: 4px;
      }
      @media (max-width: 480px) {
        .add-wallet-btn span {
          display: none;
        }
        .add-wallet-btn {
          width: 40px;
          justify-content: center;
          padding: 0;
        }
        .wallet-face-foot {
          gap: 8px;
        }
        .wallet-threshold {
          display: none;
        }
      }
    `,
  ],
})
export class WalletsPage {
  private readonly toast = inject(ToastService);
  private readonly walletsService = inject(WalletsService);
  private readonly sheets = inject(AppSheetsService);
  private readonly dialog = inject(MatDialog);
  private readonly overlays = inject(OverlayService);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly walletsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('WALLETS'),
  );

  readonly wallets = this.walletsService.wallets;
  readonly isLoading = this.walletsService.isLoading;
  readonly isAvailable = this.walletsService.isAvailable;

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  totalBalance(): number {
    return this.wallets().reduce((sum, wallet) => sum + Number(wallet.balance), 0);
  }

  walletTransactions(walletId: string): WalletTransaction[] {
    return this.walletsService.transactionsFor(walletId);
  }

  isLow(wallet: Wallet): boolean {
    return wallet.minimum_balance > 0 && wallet.balance <= wallet.minimum_balance;
  }

  openAddWallet(): void {
    this.overlays.openSheet(WalletDialogComponent);
  }

  openEditWallet(wallet: Wallet): void {
    this.overlays.openSheet(WalletDialogComponent, {
      data: { wallet } satisfies WalletDialogData,
    });
  }

  openAddTransaction(wallet: Wallet, kind: 'recharge' | 'spend'): void {
    this.sheets.openWalletTransaction({ wallet, kind });
  }

  openEditTransaction(wallet: Wallet, transaction: WalletTransaction): void {
    this.sheets.openWalletTransaction({ wallet, kind: transaction.kind, transaction });
  }

  async confirmDelete(transaction: WalletTransaction): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: 'Delete wallet entry?',
      message: 'The wallet and linked account balances will be recalculated atomically.',
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (!ok) return;
    try {
      await this.walletsService.deleteTransaction(transaction);
      this.toast.success('Wallet entry deleted.');
    } catch (error: unknown) {
      this.toast.error(error, 'Could not delete the wallet entry.');
    }
  }
}
