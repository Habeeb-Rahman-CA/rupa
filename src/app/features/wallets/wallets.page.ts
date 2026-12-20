import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { OverlayService } from '@core/ui/overlay.service';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { LucideAngularModule } from 'lucide-angular';

import { Wallet, WalletTransaction } from '@core/models/domain.models';
import { WalletsService } from '@core/data/wallets.service';
import { ApplicationFeaturesService } from '@core/platform/application-features.service';
import { EmptyStateComponent } from '@shared/ui/empty-state.component';
import { IconActionButtonComponent } from '@shared/ui/icon-action-button.component';
import { CardSkeletonComponent } from '@shared/ui/card-skeleton.component';
import { PageHeaderComponent } from '@shared/ui/page-header.component';
import { OverviewCardComponent } from '@shared/ui/overview-card.component';
import { SignedMoneyPipe } from '@shared/pipes/signed-money.pipe';
import { AppSettingsService } from '@core/platform/app-settings.service';
import { formatMoney } from '@shared/utils/currency-utils';
import { openConfirm } from '@shared/overlays/confirm-dialog.component';
import { AppSectionTabsComponent } from '@shared/ui/app-section-tabs.component';
import { HistoryListComponent } from '@shared/lists/history-list.component';
import { ListRowComponent } from '@shared/lists/list-row.component';
import { WalletDialogComponent, WalletDialogData } from './wallet-sheet.component';
import { ToastService } from '@core/ui/toast.service';
import { AppSheetsService } from '@core/ui/app-sheets.service';

@Component({
  selector: 'app-wallets-page',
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
    CardSkeletonComponent,
    SignedMoneyPipe,
    AppSectionTabsComponent,
    HistoryListComponent,
    ListRowComponent,
  ],
  template: `
    @if (walletsEnabled()) {
      <app-page-header title="Wallets" subtitle="Manage balances and transactions">
        <button class="header-add-btn" type="button" (click)="openAddWallet()">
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
        <app-card-skeleton variant="wallet" ariaLabel="Loading wallets…" />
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
        <app-overview-card
          icon="wallet"
          label="Wallet balance"
          [value]="totalBalance() | signedMoney"
          [meta]="wallets().length + ' wallet' + (wallets().length === 1 ? '' : 's')"
        />

        <div class="wallet-list">
          @for (wallet of wallets(); track wallet.id) {
            <section class="wallet-card app-card" [class.low-balance]="isLow(wallet)">
              <div class="w-flip-scene">
                <div
                  class="w-flipper"
                  [class.is-flipped]="flippedWalletId() === wallet.id"
                  (click)="toggleFlip(wallet.id)"
                  (keydown.enter)="toggleFlip(wallet.id)"
                  (keydown.space)="toggleFlip(wallet.id); $event.preventDefault()"
                  role="button"
                  tabindex="0"
                  [attr.aria-pressed]="flippedWalletId() === wallet.id"
                  [attr.aria-label]="
                    wallet.name +
                    (flippedWalletId() === wallet.id
                      ? '. Tap to flip front.'
                      : '. Tap to flip for actions.')
                  "
                >
                  <!-- FRONT FACE -->
                  <div
                    class="wallet-face w-face w-front physical-card"
                    [attr.data-theme]="wallet.theme || 'dark'"
                  >
                    <div class="w-hero-section">
                      <span class="w-hero-label">Available Balance</span>
                      <div class="w-hero-value">
                        @if (balanceParts(wallet.balance); as parts) {
                          <span class="w-hero-symbol">{{ parts.symbol }}</span>
                          <strong class="w-hero-amount">{{ parts.amount }}</strong>
                        }
                      </div>
                    </div>

                    <div class="w-divider" aria-hidden="true"></div>

                    <div class="w-front-foot">
                      <div class="w-front-meta">
                        <h2 class="w-front-name">{{ wallet.name }}</h2>
                        <span class="w-front-sub">
                          {{ walletTransactions(wallet.id).length }} entr{{
                            walletTransactions(wallet.id).length === 1 ? 'y' : 'ies'
                          }}
                          @if (wallet.minimum_balance > 0) {
                            · Alert {{ wallet.minimum_balance | signedMoney }}
                          }
                        </span>
                      </div>

                      <span class="wallet-status-pill" [class.is-low]="isLow(wallet)">
                        <i [class.alert-dot]="isLow(wallet)"></i>
                        {{ isLow(wallet) ? 'Low balance' : 'Active' }}
                      </span>
                    </div>
                  </div>

                  <!-- BACK FACE -->
                  <div
                    class="wallet-face w-face w-back physical-card"
                    [attr.data-theme]="wallet.theme || 'dark'"
                  >
                    <div class="w-mag-stripe" aria-hidden="true"></div>

                    <div class="w-back-body">
                      <div class="w-sig-strip">
                        <div class="w-sig-copy">
                          <span class="w-sig-eyebrow">WALLET</span>
                          <span class="w-back-name">{{ wallet.name }}</span>
                          <span class="w-back-sub">
                            {{ wallet.balance | signedMoney }} ·
                            {{ walletTransactions(wallet.id).length }} entr{{
                              walletTransactions(wallet.id).length === 1 ? 'y' : 'ies'
                            }}
                          </span>
                        </div>
                      </div>

                      <div class="w-back-foot">
                        <div class="w-back-actions">
                          <button
                            type="button"
                            class="w-back-btn"
                            (click)="$event.stopPropagation(); openEditWallet(wallet)"
                            aria-label="Edit wallet"
                          >
                            <lucide-icon name="pencil" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            class="w-back-btn is-delete"
                            [class.is-blocked]="wallet.balance > 0"
                            (click)="$event.stopPropagation(); confirmDeleteWallet(wallet)"
                            [attr.aria-label]="
                              wallet.balance > 0
                                ? 'Cannot delete wallet while balance is above zero'
                                : 'Delete wallet'
                            "
                          >
                            <lucide-icon [name]="wallet.balance > 0 ? 'lock' : 'trash-2'" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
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
                  [collapsible]="true"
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
                        <app-icon-action
                          icon="pencil"
                          ariaLabel="Edit wallet transaction"
                          (clicked)="openEditTransaction(wallet, transaction)"
                        />
                        <app-icon-action
                          icon="trash-2"
                          tone="danger"
                          ariaLabel="Delete wallet transaction"
                          (clicked)="confirmDelete(transaction)"
                        />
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
      .intro-card {
        display: flex;
        align-items: center;
        gap: 14px;
        max-width: 620px;
        margin: 0 auto;
      }
      .intro-icon {
        display: grid;
        place-items: center;
        width: 48px;
        height: 48px;
        flex: 0 0 auto;
        border-radius: 14px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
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
      .w-flip-scene {
        perspective: 1100px;
        width: 100%;
      }
      .w-flipper {
        position: relative;
        width: 100%;
        min-height: 196px;
        transform-style: preserve-3d;
        transition: transform 0.62s cubic-bezier(0.22, 1, 0.36, 1);
        will-change: transform;
        cursor: pointer;
        border-radius: var(--app-radius-lg);
      }
      .w-flipper:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 4px;
      }
      .w-flipper.is-flipped {
        transform: rotateY(180deg);
      }
      .w-face {
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
      }
      .w-front {
        position: relative;
        transform: rotateY(0deg);
      }
      .w-back {
        position: absolute;
        inset: 0;
        transform: rotateY(180deg);
        padding: 0 !important;
        overflow: hidden;
        pointer-events: none;
      }
      .w-flipper.is-flipped .w-front {
        pointer-events: none;
      }
      .w-flipper.is-flipped .w-back {
        pointer-events: auto;
      }
      .wallet-face {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 196px;
        padding: 18px;
        border-radius: var(--app-radius-lg);
      }
      .wallet-card.low-balance .wallet-face {
        box-shadow:
          inset 0 0 0 1.5px rgba(239, 68, 68, 0.55),
          0 18px 34px -10px rgba(0, 0, 0, 0.34),
          0 6px 14px -4px rgba(0, 0, 0, 0.2);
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
      .wallet-monogram {
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        border: 1px solid rgba(255, 255, 255, 0.24);
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.14);
        backdrop-filter: blur(8px);
        color: #ffffff;
        font-size: 14px;
        font-weight: 800;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .wallet-monogram.is-sm {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        font-size: 12px;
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
      .w-hero-section {
        position: relative;
        z-index: 2;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .w-hero-label {
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: -0.01em;
        color: rgba(255, 255, 255, 0.78);
      }
      .w-hero-value {
        display: flex;
        align-items: flex-start;
        gap: 4px;
        line-height: 1;
      }
      .w-hero-symbol {
        font-size: 18px;
        font-weight: 800;
        color: rgba(255, 255, 255, 0.65);
        margin-top: 4px;
      }
      .w-hero-amount {
        font-size: clamp(34px, 12vw, 44px);
        font-weight: 800;
        letter-spacing: -0.04em;
        line-height: 0.96;
        color: #ffffff;
        font-variant-numeric: tabular-nums;
      }
      .w-divider {
        position: relative;
        z-index: 2;
        height: 1px;
        width: 100%;
        background: rgba(255, 255, 255, 0.14);
        margin: 16px 0 14px;
      }
      .w-front-foot {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .w-front-meta {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .w-front-name {
        margin: 0;
        font-size: 16.5px;
        font-weight: 800;
        letter-spacing: -0.015em;
        color: #ffffff;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .w-front-sub {
        font-size: 11.5px;
        font-weight: 600;
        color: rgba(255, 255, 255, 0.62);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .wallet-status-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 14px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.92);
        color: #111318;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: -0.01em;
        flex: 0 0 auto;
      }
      .wallet-status-pill i {
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #16a34a;
      }
      .wallet-status-pill i.alert-dot {
        background: #ef4444;
      }
      /* Back Face */
      .w-mag-stripe {
        width: 100%;
        height: 34px;
        margin-top: 14px;
        background: linear-gradient(
          180deg,
          rgba(8, 10, 14, 0.72) 0%,
          rgba(18, 22, 30, 0.86) 50%,
          rgba(6, 8, 12, 0.78) 100%
        );
        border-top: 1px solid rgba(255, 255, 255, 0.12);
        border-bottom: 1px solid rgba(255, 255, 255, 0.1);
        flex: 0 0 auto;
        z-index: 2;
      }
      .w-back-body {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 12px 16px 10px;
        gap: 10px;
        z-index: 2;
      }
      .w-sig-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 12px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.11);
        border: 1px solid rgba(255, 255, 255, 0.16);
        backdrop-filter: blur(8px);
      }
      .w-sig-copy {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .w-sig-eyebrow {
        font-size: 8.5px;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: rgba(255, 255, 255, 0.62);
      }
      .w-back-name {
        font-size: 14.5px;
        font-weight: 800;
        letter-spacing: -0.015em;
        color: #ffffff;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .w-back-sub {
        font-size: 11px;
        font-weight: 600;
        color: rgba(255, 255, 255, 0.7);
        font-variant-numeric: tabular-nums;
      }
      .w-back-foot {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .w-back-actions {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        border-radius: 12px;
        background: rgba(0, 0, 0, 0.24);
        border: 1px solid rgba(255, 255, 255, 0.14);
        backdrop-filter: blur(10px);
        overflow: hidden;
      }
      .w-back-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 36px;
        padding: 0 12px;
        border: none;
        background: transparent;
        font: inherit;
        font-size: 12.5px;
        font-weight: 700;
        color: rgba(255, 255, 255, 0.92);
        cursor: pointer;
        transition:
          background-color 140ms ease,
          color 140ms ease,
          transform 120ms ease;
      }
      .w-back-btn lucide-icon {
        width: 14px;
        height: 14px;
        opacity: 0.85;
      }
      .w-back-btn + .w-back-btn {
        border-left: 1px solid rgba(255, 255, 255, 0.14);
      }
      .w-back-btn:hover {
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
      }
      .w-back-btn:active {
        transform: scale(0.97);
      }
      .w-back-btn.is-delete {
        color: rgba(255, 255, 255, 0.78);
      }
      .w-back-btn.is-blocked {
        opacity: 0.5;
      }
      .w-flip-hint {
        text-align: center;
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.02em;
        color: rgba(255, 255, 255, 0.56);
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
  private readonly settings = inject(AppSettingsService);

  readonly walletsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('WALLETS'),
  );

  readonly wallets = this.walletsService.wallets;
  readonly isLoading = this.walletsService.isLoading;
  readonly isAvailable = this.walletsService.isAvailable;
  readonly flippedWalletId = signal<string | null>(null);

  toggleFlip(walletId: string): void {
    this.flippedWalletId.update((current) => (current === walletId ? null : walletId));
  }

  walletInitials(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return (words[0] ?? 'W').slice(0, 2).toUpperCase();
  }

  balanceParts(amount: number): { symbol: string; amount: string } {
    const currency = this.settings.currency() ?? 'INR';
    const formatted = formatMoney(Math.abs(Number(amount ?? 0)), currency);
    const match = formatted.match(/^([^\d-]+)(.*)$/);
    const symbol = match ? match[1].trim() : '₹';
    const num = (match ? match[2] : formatted).replace(/\.00$/, '');
    return { symbol, amount: (amount < 0 ? '−' : '') + num };
  }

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

  async confirmDeleteWallet(wallet: Wallet): Promise<void> {
    if (Number(wallet.balance ?? 0) > 0) {
      this.toast.error('Empty the wallet balance before deleting this wallet.');
      return;
    }

    const ok = await openConfirm(this.dialog, {
      title: `Delete "${wallet.name}"?`,
      message: 'This wallet will be permanently removed. This action cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
      icon: 'trash-2',
    });
    if (!ok) return;

    this.flippedWalletId.set(null);
    try {
      await this.walletsService.deleteWallet(wallet.id);
      this.toast.success('Wallet deleted.');
    } catch (error: unknown) {
      this.toast.error(error, 'Could not delete the wallet.');
    }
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
