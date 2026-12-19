import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { LucideAngularModule } from 'lucide-angular';

import { CardTheme, Wallet } from '@core/models/domain.models';
import { WalletsService } from '@core/data/wallets.service';
import { AmountFieldComponent } from '@shared/forms/amount-field.component';
import { OverlayShellComponent } from '@shared/overlays/overlay-shell.component';
import { getErrorMessage } from '@shared/utils/error-utils';
import { formatInr, formatMoney } from '@shared/utils/currency-utils';
import { AppSettingsService } from '@core/platform/app-settings.service';
import { withSubmit } from '@shared/utils/with-submit';
import { AppNoticeComponent } from '@shared/ui/app-notice.component';

export interface WalletDialogData {
  wallet?: Wallet;
}

@Component({
  selector: 'app-wallet-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule, AmountFieldComponent, AppNoticeComponent, OverlayShellComponent],
  template: `
    <app-overlay-shell
      mode="sheet"
      [title]="isEdit ? 'Edit Wallet' : 'Add Wallet'"
      [subtitle]="
        isEdit
          ? 'Tap the card to edit name or color, or update your alert.'
          : 'Track a prepaid wallet or payment balance.'
      "
      maxWidth="460px"
      [primaryLabel]="isEdit ? 'Save changes' : 'Add wallet'"
      [loading]="submitting()"
      [primaryDisabled]="!canSave()"
      (cancelClick)="close()"
      (primaryClick)="save()"
    >
      <!-- Live Wallet Preview -->
      <div class="wallet-preview-wrap">
        <div class="wallet-preview-face physical-card" [attr.data-theme]="theme()">
          <div class="wp-top-row">
            <div class="wp-hero">
              <span class="wp-hero-label">Available Balance</span>
              <div class="wp-hero-value">
                <span class="wp-hero-symbol">{{ previewParts().symbol }}</span>
                <strong class="wp-hero-amount">{{ previewParts().amount }}</strong>
              </div>
            </div>

            <button
              type="button"
              class="wallet-theme-btn"
              (click)="cycleTheme()"
              [attr.aria-label]="'Change wallet color: ' + currentThemeLabel()"
              [title]="'Color: ' + currentThemeLabel() + ' — tap to switch'"
            >
              <lucide-icon name="palette" />
            </button>
          </div>

          <div class="wp-divider" aria-hidden="true"></div>

          <div class="wp-foot-row">
            <div class="wp-name-wrap">
              <input
                type="text"
                maxlength="60"
                class="wallet-preview-name"
                [class.invalid]="touched() && !name().trim()"
                [value]="name()"
                (input)="onNameInput($event)"
                (keydown.enter)="save()"
                placeholder="Wallet name *"
                aria-label="Wallet name"
                title="Tap to type wallet name"
              />
              <span class="wp-sub">
                @if (Number(minimumBalance() ?? 0) > 0) {
                  Alert &le; {{ formatInr(Number(minimumBalance() ?? 0)) }}
                } @else {
                  Stored-value wallet
                }
              </span>
            </div>

            <span class="wp-active-pill">
              <i></i>
              Active
            </span>
          </div>
        </div>

        @if (touched() && !name().trim()) {
          <p class="wallet-preview-error">Wallet name is required on the card above.</p>
        }
      </div>

      @if (!isEdit) {
        <app-amount-field
          label="Initial balance"
          [value]="initialBalance()"
          (valueChange)="initialBalance.set($event)"
        />
      }

      <app-amount-field
        label="Low-balance alert at"
        placeholder="0.00 (optional)"
        [value]="minimumBalance()"
        (valueChange)="minimumBalance.set($event)"
        hint="You’ll see an alert when the wallet reaches this amount."
      />
      @if (minimumBalanceWarning()) {
        <p class="hint warning">{{ minimumBalanceWarning() }}</p>
      }

      @if (errorMessage()) {
        <app-notice type="error" [message]="errorMessage()" />
      }
    </app-overlay-shell>
  `,
  styles: [
    `
      .wallet-preview-wrap {
        margin-bottom: 4px;
      }
      .wallet-preview-top {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
      }
      .wallet-preview-hint {
        font-size: 11px;
        color: var(--app-ink-subtle);
      }
      .wallet-preview-face {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 162px;
        padding: 16px 18px;
        border-radius: var(--app-radius-lg);
        transition: background 0.25s ease;
      }
      .wp-top-row {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .wp-hero {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .wp-hero-label {
        font-size: 12px;
        font-weight: 700;
        color: rgba(255, 255, 255, 0.78);
      }
      .wp-hero-value {
        display: flex;
        align-items: flex-start;
        gap: 4px;
        line-height: 1;
      }
      .wp-hero-symbol {
        font-size: 16px;
        font-weight: 800;
        color: rgba(255, 255, 255, 0.65);
        margin-top: 3px;
      }
      .wp-hero-amount {
        font-size: 34px;
        font-weight: 800;
        letter-spacing: -0.04em;
        line-height: 0.96;
        color: #ffffff;
        font-variant-numeric: tabular-nums;
      }
      .wp-divider {
        position: relative;
        z-index: 2;
        height: 1px;
        width: 100%;
        background: rgba(255, 255, 255, 0.14);
        margin: 14px 0 12px;
      }
      .wp-foot-row {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .wp-name-wrap {
        display: flex;
        flex-direction: column;
        gap: 4px;
        flex: 1;
        min-width: 0;
      }
      .wp-sub {
        font-size: 11px;
        font-weight: 600;
        color: rgba(255, 255, 255, 0.62);
      }
      .wp-active-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 6px 12px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.92);
        color: #111318;
        font-size: 11.5px;
        font-weight: 700;
        flex: 0 0 auto;
      }
      .wp-active-pill i {
        display: inline-block;
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #16a34a;
      }
      .wallet-preview-icon lucide-icon {
        width: 18px;
        height: 18px;
      }
      .wallet-preview-copy {
        display: flex;
        flex-direction: column;
        gap: 3px;
        flex: 1;
        min-width: 0;
      }
      .wallet-preview-eyebrow {
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: rgba(255, 255, 255, 0.65);
      }
      .wallet-preview-name {
        width: 100%;
        min-width: 0;
        padding: 3px 8px;
        border: 1px solid rgba(255, 255, 255, 0.26);
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
        font: inherit;
        font-size: 15px;
        font-weight: 700;
        outline: none;
        transition:
          background-color 140ms ease,
          border-color 140ms ease;
      }
      .wallet-preview-name::placeholder {
        color: rgba(255, 255, 255, 0.56);
        font-weight: 500;
      }
      .wallet-preview-name:hover,
      .wallet-preview-name:focus {
        background: rgba(255, 255, 255, 0.22);
        border-color: rgba(255, 255, 255, 0.78);
      }
      .wallet-preview-name.invalid {
        border-color: #fca5a5;
        background: rgba(239, 68, 68, 0.25);
      }
      .wallet-theme-btn {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        flex: 0 0 auto;
        padding: 0;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.16);
        backdrop-filter: blur(6px);
        color: #fff;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          transform 140ms ease;
      }
      .wallet-theme-btn lucide-icon {
        width: 15px;
        height: 15px;
      }
      .wallet-theme-btn:hover {
        background: rgba(255, 255, 255, 0.28);
      }
      .wallet-theme-btn:active {
        transform: scale(0.92);
      }
      .wallet-theme-btn:focus-visible {
        outline: 2px solid #fff;
        outline-offset: 2px;
      }
      .wallet-preview-foot {
        position: relative;
        z-index: 2;
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 10px;
        margin-top: 18px;
      }
      .wallet-preview-label {
        display: block;
        color: rgba(255, 255, 255, 0.62);
        font-size: 11px;
      }
      .wallet-preview-balance strong {
        display: block;
        margin-top: 2px;
        color: #fff;
        font-size: 24px;
        font-variant-numeric: tabular-nums;
        letter-spacing: -0.03em;
      }
      .wallet-preview-alert {
        padding: 3px 9px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.16);
        color: rgba(255, 255, 255, 0.9);
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
      }
      .wallet-preview-error {
        margin: 6px 2px 0;
        color: var(--app-negative);
        font-size: 12px;
        font-weight: 500;
      }
      .warning {
        margin: 0;
        border-radius: 8px;
        background: var(--app-warning-soft, var(--app-bg-hover));
        color: var(--app-negative);
        font-size: 12px;
        font-weight: 600;
      }
    `,
  ],
})
export class WalletDialogComponent {
  private readonly ref = inject(MatBottomSheetRef<WalletDialogComponent>);
  private readonly data = inject<WalletDialogData | null>(MAT_BOTTOM_SHEET_DATA, {
    optional: true,
  });
  private readonly walletsService = inject(WalletsService);
  private readonly settings = inject(AppSettingsService);

  protected readonly Number = Number;
  protected readonly formatInr = formatInr;

  readonly wallet = this.data?.wallet;
  readonly isEdit = !!this.wallet;
  readonly name = signal(this.wallet?.name ?? '');
  readonly theme = signal<CardTheme>(this.wallet?.theme ?? 'dark');
  readonly initialBalance = signal<number | null>(this.wallet?.initial_balance ?? 0);
  readonly minimumBalance = signal<number | null>(this.wallet?.minimum_balance ?? 0);
  readonly submitting = signal(false);
  readonly touched = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly themeOptions: Array<{ value: CardTheme; label: string }> = [
    { value: 'dark', label: 'Midnight' },
    { value: 'blue', label: 'Ocean' },
    { value: 'purple', label: 'Violet' },
    { value: 'emerald', label: 'Emerald' },
    { value: 'sunset', label: 'Sunset' },
    { value: 'gold', label: 'Gold' },
    { value: 'rose', label: 'Rose' },
  ];

  readonly currentThemeLabel = computed(
    () => this.themeOptions.find((t) => t.value === this.theme())?.label ?? 'Midnight',
  );

  readonly previewParts = computed(() => {
    const val = this.wallet ? this.wallet.balance : Number(this.initialBalance() ?? 0);
    const currency = this.settings.currency() ?? 'INR';
    const formatted = formatMoney(Math.abs(val), currency);
    const match = formatted.match(/^([^\d-]+)(.*)$/);
    const symbol = match ? match[1].trim() : '₹';
    const num = (match ? match[2] : formatted).replace(/\.00$/, '');
    return { symbol, amount: (val < 0 ? '−' : '') + num };
  });

  /** Warning when the low-balance alert exceeds the initial balance. */
  readonly minimumBalanceWarning = computed(() => {
    const initial = Number(this.initialBalance() ?? 0);
    const minimum = Number(this.minimumBalance() ?? 0);
    if (!initial && !minimum) return null;
    if (minimum > initial)
      return `Minimum alert (${formatInr(minimum)}) exceeds initial balance (${formatInr(initial)}).`;
    return null;
  });

  readonly canSave = () =>
    this.name().trim().length > 0 &&
    Number(this.initialBalance() ?? 0) >= 0 &&
    Number(this.minimumBalance() ?? 0) >= 0;

  onNameInput(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  cycleTheme(): void {
    const idx = this.themeOptions.findIndex((t) => t.value === this.theme());
    this.theme.set(this.themeOptions[(idx + 1) % this.themeOptions.length].value);
  }

  async save(): Promise<void> {
    this.touched.set(true);
    this.errorMessage.set(null);
    if (!this.canSave() || this.submitting()) return;
    await withSubmit(
      this.submitting,
      async () => {
        if (this.wallet) {
          await this.walletsService.update(this.wallet.id, {
            name: this.name(),
            theme: this.theme(),
            minimum_balance: Number(this.minimumBalance() ?? 0),
          });
        } else {
          await this.walletsService.create({
            name: this.name(),
            theme: this.theme(),
            initial_balance: Number(this.initialBalance() ?? 0),
            minimum_balance: Number(this.minimumBalance() ?? 0),
          });
        }
        this.ref.dismiss({ saved: true });
      },
      (error) => this.errorMessage.set(getErrorMessage(error, 'Could not save the wallet.')),
    );
  }

  close(): void {
    this.ref.dismiss();
  }
}
