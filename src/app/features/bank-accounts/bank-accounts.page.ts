import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { LucideAngularModule } from 'lucide-angular';

import { BankAccountsService } from '@core/data/bank-accounts.service';
import { TransactionsService } from '@core/data/transactions.service';
import { BankAccount } from '@core/models/domain.models';
import { ApplicationFeaturesService } from '@core/platform/application-features.service';
import { PageHeaderComponent } from '@shared/ui/page-header.component';
import { OverviewCardComponent } from '@shared/ui/overview-card.component';
import { EmptyStateComponent } from '@shared/ui/empty-state.component';
import { CardSkeletonComponent } from '@shared/ui/card-skeleton.component';
import { SignedMoneyPipe } from '@shared/pipes/signed-money.pipe';
import { openConfirm } from '@shared/overlays/confirm-dialog.component';
import { BankAccountDialogComponent } from './bank-account-sheet.component';
import { AppSectionTabsComponent } from '@shared/ui/app-section-tabs.component';
import { ToastService } from '@core/ui/toast.service';
import { OverlayService } from '@core/ui/overlay.service';

@Component({
  selector: 'app-bank-accounts-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    RouterLink,
    MatButtonModule,
    MatTooltipModule,
    LucideAngularModule,
    PageHeaderComponent,
    OverviewCardComponent,
    EmptyStateComponent,
    CardSkeletonComponent,
    SignedMoneyPipe,
    AppSectionTabsComponent,
  ],
  template: `
    @if (bankAccountsEnabled()) {
      <!-- Top Page Header matching system standards -->
      <app-page-header title="Cards" subtitle="Manage your cards and accounts">
        @if (cards().length > 1) {
          <a class="transfer-link" routerLink="/transfers">
            <lucide-icon name="arrow-left-right" />
            <span>Transfer</span>
          </a>
        }
        <button class="add-btn" type="button" (click)="openAddDialog()" aria-label="Add card">
          <lucide-icon name="plus" />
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

      <!-- Cards Display Grid -->
      @if (isLoading() && cards().length === 0) {
        <app-card-skeleton variant="bank-card" ariaLabel="Loading bank accounts…" />
      } @else if (cards().length === 0) {
        <app-empty-state
          icon="credit-card"
          title="No bank accounts or cards yet"
          message="Add your first card to organize your bank accounts, debit, and credit cards."
        >
          <button
            actions
            mat-flat-button
            color="primary"
            (click)="openAddDialog()"
            class="primary-action-btn"
          >
            <lucide-icon name="plus" />
            Add Your First Card
          </button>
        </app-empty-state>
      } @else {
        <app-overview-card
          icon="credit-card"
          label="Cards balance"
          [value]="totalBalance() | signedMoney"
          [meta]="cards().length + ' card' + (cards().length === 1 ? '' : 's')"
        />

        <div class="cards-grid">
          @for (card of cards(); track card.id) {
            <div class="card-flip-scene">
              <div
                class="card-flipper"
                [class.is-flipped]="flippedCardId() === card.id"
                (click)="toggleFlip(card.id)"
                (keydown.enter)="toggleFlip(card.id)"
                (keydown.space)="toggleFlip(card.id); $event.preventDefault()"
                role="button"
                tabindex="0"
                [attr.aria-pressed]="flippedCardId() === card.id"
                [attr.aria-label]="
                  card.bank_name +
                  ' ' +
                  card.account_name +
                  (flippedCardId() === card.id
                    ? '. Tap to flip front.'
                    : '. Tap to flip for actions.')
                "
              >
                <!-- FRONT FACE -->
                <div
                  class="bank-card card-face card-front physical-card"
                  [attr.data-theme]="card.theme || 'blue'"
                >
                  <!-- Card Top Header -->
                  <div class="card-header">
                    <div class="bank-brand">
                      <lucide-icon name="landmark" class="landmark-icon" />
                      <span class="bank-name">{{ card.bank_name }}</span>
                    </div>

                    <div class="header-right-badges">
                      @if (card.is_primary) {
                        <span class="primary-badge" matTooltip="Primary Payment Card">
                          <lucide-icon name="star" /> Primary
                        </span>
                      }
                      <lucide-icon
                        name="wifi"
                        class="contactless-icon"
                        title="Contactless Enabled"
                      />
                    </div>
                  </div>

                  <!-- Card Balance & Network -->
                  <div class="card-balance-row">
                    <div class="card-balance-block">
                      <span class="card-balance-label">BALANCE</span>
                      <strong class="card-balance-val">{{
                        card.balance ?? 0 | signedMoney
                      }}</strong>
                    </div>

                    <div class="network-logo">
                      @if (card.payment_network === 'visa') {
                        <span class="visa-text">VISA</span>
                      } @else if (card.payment_network === 'mastercard') {
                        <div class="mc-circles">
                          <span class="mc-circle red"></span>
                          <span class="mc-circle yellow"></span>
                        </div>
                      } @else if (card.payment_network === 'rupay') {
                        <span class="rupay-text">RuPay</span>
                      } @else if (card.payment_network === 'amex') {
                        <span class="amex-text">AMEX</span>
                      } @else {
                        <span class="generic-network">{{ card.payment_network | uppercase }}</span>
                      }
                    </div>
                  </div>

                  <!-- Card Bottom (EMV Chip & Masked Number) -->
                  <div class="card-bottom-row">
                    <div class="emv-chip">
                      <div class="chip-line"></div>
                      <div class="chip-line"></div>
                    </div>
                    <div class="card-number">•••• •••• •••• {{ card.card_number_masked }}</div>
                  </div>

                  <!-- Card Footer (Expires & Card Type) -->
                  <div class="card-footer">
                    <div class="expiry">
                      <div class="meta-label">EXPIRES</div>
                      <div class="expiry-pill">{{ card.expiry_date }}</div>
                    </div>

                    <div class="card-type-tag" [attr.data-type]="card.card_type">
                      {{ card.card_type | uppercase }}
                    </div>
                  </div>
                </div>

                <!-- BACK FACE -->
                <div
                  class="bank-card card-face card-back physical-card"
                  [attr.data-theme]="card.theme || 'blue'"
                >
                  <div class="card-mag-stripe" aria-hidden="true"></div>

                  <div class="card-back-body">
                    <!-- Signature / Account Nickname Strip -->
                    <div class="card-sig-strip">
                      <div class="card-sig-copy">
                        <span class="card-sig-eyebrow">ACCOUNT</span>
                        <span class="card-back-nickname">{{ card.account_name }}</span>
                        <span class="card-back-sub">
                          {{ card.bank_name }} · •••• {{ card.card_number_masked }}
                        </span>
                      </div>

                      @if (card.is_primary) {
                        <span class="card-back-primary-pill">
                          <lucide-icon name="star" /> Primary
                        </span>
                      } @else {
                        <button
                          type="button"
                          class="card-back-primary-btn"
                          (click)="$event.stopPropagation(); setPrimary(card)"
                          aria-label="Set as primary card"
                        >
                          <lucide-icon name="star" />
                          <span>Set primary</span>
                        </button>
                      }
                    </div>

                    <!-- Actions -->
                    <div class="card-back-foot">
                      <div class="card-back-actions">
                        <button
                          type="button"
                          class="card-back-btn is-edit"
                          (click)="$event.stopPropagation(); openEditDialog(card)"
                          aria-label="Edit card details"
                        >
                          <lucide-icon name="pencil" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          class="card-back-btn is-delete"
                          (click)="$event.stopPropagation(); confirmDelete(card)"
                          aria-label="Remove card"
                        >
                          <lucide-icon name="trash-2" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          }
        </div>
      }
    } @else {
      <app-empty-state
        icon="credit-card"
        title="Cards disabled"
        message="Bank accounts and cards have been turned off for your account. Contact support if you believe this is in error."
      />
    }
  `,
  styles: [
    `
      /* Empty Actions Wrap */
      .transfer-link {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 40px;
        padding: 0 13px;
        border-radius: 999px;
        background: var(--app-accent-soft);
        color: var(--app-accent);
        font-size: 13px;
        font-weight: 700;
        text-decoration: none;
      }
      .transfer-link lucide-icon {
        width: 17px;
        height: 17px;
      }
      @media (max-width: 480px) {
        .transfer-link span {
          display: none;
        }
        .transfer-link {
          width: 40px;
          justify-content: center;
          padding: 0;
        }
      }
      .primary-action-btn {
        border-radius: 999px !important;
        padding: 0 24px !important;
        font-weight: 700 !important;
        display: flex;
        align-items: center;
        gap: 6px;
      }

      /* Cards Grid */
      .cards-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
        gap: 14px;
        padding-bottom: 18px;
      }
      @media (max-width: 480px) {
        .cards-grid {
          grid-template-columns: 1fr;
          gap: 14px;
        }
      }
      /* 3D Flip Scene */
      .card-flip-scene {
        perspective: 1100px;
        width: 100%;
        min-width: 0;
      }
      .card-flipper {
        position: relative;
        width: 100%;
        aspect-ratio: 1.586 / 1;
        min-height: 205px;
        transform-style: preserve-3d;
        transition: transform 0.62s cubic-bezier(0.22, 1, 0.36, 1);
        will-change: transform;
        cursor: pointer;
        border-radius: 20px;
      }
      .card-flipper:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 4px;
      }
      .card-flipper.is-flipped {
        transform: rotateY(180deg);
      }
      .card-face {
        backface-visibility: hidden;
        -webkit-backface-visibility: hidden;
      }
      .card-front {
        position: relative;
        transform: rotateY(0deg);
      }
      .card-back {
        position: absolute;
        inset: 0;
        transform: rotateY(180deg);
        padding: 0 !important;
        overflow: hidden;
        pointer-events: none;
      }
      .card-flipper.is-flipped .card-front {
        pointer-events: none;
      }
      .card-flipper.is-flipped .card-back {
        pointer-events: auto;
      }

      /* Individual Physical Bank Card */
      .bank-card {
        width: 100%;
        height: 100%;
        border-radius: 20px;
        padding: 20px 22px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 205px;
      }

      .card-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        z-index: 2;
      }
      .bank-brand {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .landmark-icon {
        width: 22px;
        height: 22px;
      }
      .bank-name {
        font-size: 16px;
        font-weight: 800;
        letter-spacing: 0.5px;
      }
      .header-right-badges {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .primary-badge {
        font-size: 10px;
        font-weight: 800;
        background: rgba(255, 255, 255, 0.25);
        backdrop-filter: blur(4px);
        padding: 2px 8px;
        border-radius: 999px;
        display: flex;
        align-items: center;
        gap: 4px;

        lucide-icon {
          width: 12px;
          height: 12px;
          fill: currentColor;
        }
      }
      .contactless-icon {
        width: 22px;
        height: 22px;
        opacity: 0.85;
        transform: rotate(90deg);
      }

      .card-balance-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        gap: 12px;
        margin: 8px 0;
        z-index: 2;
      }
      .card-balance-block {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .card-balance-label {
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 0.09em;
        opacity: 0.72;
      }
      .card-balance-val {
        font-size: 26px;
        font-weight: 800;
        letter-spacing: -0.025em;
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
      }
      .card-bottom-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        z-index: 2;
      }

      .emv-chip {
        width: 36px;
        height: 26px;
        background: linear-gradient(135deg, #fde047 0%, #eab308 100%);
        border-radius: 5px;
        padding: 4px;
        display: flex;
        flex-direction: column;
        justify-content: space-around;
        flex: 0 0 auto;
        box-shadow: inset 0 0 3px rgba(0, 0, 0, 0.35);
      }
      .chip-line {
        height: 1px;
        background: rgba(0, 0, 0, 0.35);
        width: 100%;
      }

      /* Network Styling */
      .visa-text {
        font-size: 22px;
        font-weight: 900;
        font-style: italic;
        letter-spacing: 1.5px;
      }
      .mc-circles {
        display: flex;
        align-items: center;
      }
      .mc-circle {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        display: inline-block;
      }
      .mc-circle.red {
        background: #eb001b;
      }
      .mc-circle.yellow {
        background: #f79e1b;
        margin-left: -11px;
        opacity: 0.9;
      }

      .rupay-text {
        font-size: 16px;
        font-weight: 800;
        background: rgba(255, 255, 255, 0.2);
        padding: 3px 8px;
        border-radius: 4px;
      }
      .amex-text {
        font-size: 14px;
        font-weight: 900;
        background: #006fcf;
        padding: 3px 8px;
        border-radius: 4px;
      }

      .card-number {
        font-family: 'Courier New', Courier, monospace;
        font-size: 15.5px;
        font-weight: 700;
        letter-spacing: 1.8px;
        opacity: 0.92;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
        z-index: 2;
      }
      .card-footer {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 12px;
        margin-top: 6px;
        z-index: 2;
      }
      .meta-label {
        font-size: 8px;
        font-weight: 700;
        letter-spacing: 0.8px;
        opacity: 0.72;
        margin-bottom: 2px;
      }
      .expiry-pill {
        background: rgba(255, 255, 255, 0.2);
        padding: 2px 9px;
        border-radius: 10px;
        font-family: monospace;
        font-size: 12px;
        font-weight: 700;
      }
      .card-type-tag {
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.6px;
        padding: 4px 10px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.22);
        backdrop-filter: blur(4px);
      }

      /* Card Back Face */
      .card-mag-stripe {
        width: 100%;
        height: 36px;
        margin-top: 16px;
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
      .card-back-body {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 12px 18px 12px;
        gap: 10px;
        z-index: 2;
      }
      .card-sig-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 12px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.11);
        border: 1px solid rgba(255, 255, 255, 0.16);
        backdrop-filter: blur(8px);
      }
      .card-sig-copy {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .card-sig-eyebrow {
        font-size: 8.5px;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: rgba(255, 255, 255, 0.62);
      }
      .card-back-nickname {
        font-size: 15px;
        font-weight: 800;
        letter-spacing: -0.015em;
        color: #ffffff;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .card-back-sub {
        font-size: 11px;
        font-weight: 600;
        color: rgba(255, 255, 255, 0.7);
      }
      .card-back-primary-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 10px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.22);
        color: #ffffff;
        font-size: 10.5px;
        font-weight: 800;
        flex: 0 0 auto;
      }
      .card-back-primary-pill lucide-icon {
        width: 11px;
        height: 11px;
        fill: currentColor;
      }
      .card-back-primary-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.3);
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
        font: inherit;
        font-size: 10.5px;
        font-weight: 700;
        cursor: pointer;
        flex: 0 0 auto;
        transition:
          background-color 140ms ease,
          transform 120ms ease;
      }
      .card-back-primary-btn lucide-icon {
        width: 11px;
        height: 11px;
      }
      .card-back-primary-btn:hover {
        background: rgba(255, 255, 255, 0.28);
      }
      .card-back-primary-btn:active {
        transform: scale(0.95);
      }
      .card-back-foot {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .card-back-actions {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        border-radius: 12px;
        background: rgba(0, 0, 0, 0.24);
        border: 1px solid rgba(255, 255, 255, 0.14);
        backdrop-filter: blur(10px);
        overflow: hidden;
      }
      .card-back-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 38px;
        padding: 0 12px;
        border: none;
        background: transparent;
        font: inherit;
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: 0.01em;
        color: rgba(255, 255, 255, 0.92);
        cursor: pointer;
        transition:
          background-color 140ms ease,
          color 140ms ease,
          transform 120ms ease;
      }
      .card-back-btn lucide-icon {
        width: 14px;
        height: 14px;
        opacity: 0.85;
      }
      .card-back-btn + .card-back-btn {
        border-left: 1px solid rgba(255, 255, 255, 0.14);
      }
      .card-back-btn:hover {
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
      }
      .card-back-btn:active {
        transform: scale(0.97);
      }
      .card-back-btn.is-delete {
        color: rgba(255, 255, 255, 0.78);
      }
      .card-back-btn.is-delete:hover {
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
      }
      .card-flip-hint {
        text-align: center;
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.03em;
        color: rgba(255, 255, 255, 0.56);
      }
    `,
  ],
})
export class BankAccountsPage {
  private readonly toast = inject(ToastService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly transactionsService = inject(TransactionsService);
  private readonly dialog = inject(MatDialog);
  private readonly overlays = inject(OverlayService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly applicationFeatures = inject(ApplicationFeaturesService);

  readonly bankAccountsEnabled = computed(
    () =>
      this.applicationFeatures.featuresLoaded() &&
      this.applicationFeatures.isEnabledCached('BANK_ACCOUNTS'),
  );

  readonly cards = this.bankAccountsService.bankAccounts;
  readonly isLoading = this.bankAccountsService.isLoading;
  readonly flippedCardId = signal<string | null>(null);

  toggleFlip(cardId: string): void {
    this.flippedCardId.update((current) => (current === cardId ? null : cardId));
  }

  constructor() {
    effect(() => {
      void this.applicationFeatures.loadFeatures();
    });
  }

  totalBalance(): number {
    return this.cards().reduce((sum, card) => sum + Number(card.balance ?? 0), 0);
  }

  openAddDialog(): void {
    const isFirstCard = this.cards().length === 0;
    const currentBalance = this.transactionsService.balance();

    const ref = this.overlays.openSheet(BankAccountDialogComponent, {
      data: { isFirstCard, currentBalance },
    });

    ref
      .afterDismissed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(async (result) => {
        if (result) {
          try {
            await this.bankAccountsService.create(result);
            this.toast.info(
              isFirstCard ? 'Primary card created & balance linked!' : 'Card added successfully!',
            );
          } catch {
            this.toast.error('Failed to add card');
          }
        }
      });
  }

  openEditDialog(card: BankAccount): void {
    const ref = this.overlays.openSheet(BankAccountDialogComponent, {
      data: { account: card },
    });

    ref
      .afterDismissed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(async (result) => {
        if (result) {
          try {
            await this.bankAccountsService.update(card.id, result);
            this.toast.success('Card updated successfully!');
          } catch {
            this.toast.error('Failed to update card');
          }
        }
      });
  }

  async setPrimary(card: BankAccount): Promise<void> {
    try {
      await this.bankAccountsService.setPrimary(card.id);
      this.toast.success(`Set ${card.bank_name} as primary card`);
    } catch {
      this.toast.error('Could not update primary status');
    }
  }

  async confirmDelete(card: BankAccount): Promise<void> {
    const ok = await openConfirm(this.dialog, {
      title: `Remove ${card.bank_name} Card?`,
      message: `Are you sure you want to remove this ${card.card_type} card (${card.card_number_masked})?`,
      confirmLabel: 'Remove Card',
      destructive: true,
      icon: 'trash-2',
    });

    if (ok) {
      try {
        await this.bankAccountsService.delete(card.id);
        this.toast.success('Card removed');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not remove card';
        this.toast.error(msg);
      }
    }
  }
}
