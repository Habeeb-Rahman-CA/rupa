import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';

import { CardTheme, Wallet } from '../../core/models/domain.models';
import { WalletsService } from '../../core/services/wallets.service';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { AmountFieldComponent } from '../../shared/components/amount-field.component';
import { OverlayShellComponent } from '../../shared/components/overlay-shell.component';
import { getErrorMessage } from '../../shared/utils/error-utils';
import { formatInr } from '../../shared/utils/currency-utils';
import { withSubmit } from '../../shared/utils/with-submit';
import { AppNoticeComponent } from '../../shared/components/app-notice.component';

export interface WalletDialogData {
  wallet?: Wallet;
}

@Component({
  selector: 'app-wallet-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TextFieldComponent, AmountFieldComponent, AppNoticeComponent, OverlayShellComponent],
  template: `
    <app-overlay-shell
      mode="sheet"
      [title]="isEdit ? 'Edit Wallet' : 'Add Wallet'"
      [subtitle]="
        isEdit
          ? 'Update the wallet name or low-balance alert.'
          : 'Track a prepaid wallet or payment balance.'
      "
      maxWidth="460px"
      [primaryLabel]="isEdit ? 'Save changes' : 'Add wallet'"
      [loading]="submitting()"
      [primaryDisabled]="!canSave()"
      (cancelClick)="close()"
      (primaryClick)="save()"
    >
      <app-text-field
        label="Wallet name"
        placeholder="e.g. Amazon Pay"
        [maxlength]="60"
        [value]="name()"
        [invalid]="touched() && !name().trim()"
        (valueChange)="name.set($any($event) ?? '')"
        (enter)="save()"
        [autofocus]="true"
      />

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

      <div class="theme-field">
        <span class="theme-label">Card color</span>
        <div class="theme-options" role="group" aria-label="Wallet card color">
          @for (option of themeOptions; track option.value) {
            <button
              class="theme-option"
              type="button"
              [class.selected]="theme() === option.value"
              [attr.aria-label]="option.label"
              [attr.aria-pressed]="theme() === option.value"
              (click)="theme.set(option.value)"
            >
              <span class="theme-swatch" [attr.data-theme]="option.value"></span>
              <span>{{ option.label }}</span>
            </button>
          }
        </div>
      </div>

      @if (errorMessage()) {
        <app-notice type="error" [message]="errorMessage()" />
      }
    </app-overlay-shell>
  `,
  styles: [
    `
      .theme-field {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .theme-label {
        color: var(--app-ink);
        font-size: 13px;
        font-weight: 500;
      }
      .theme-options {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 7px;
      }
      .theme-option {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        min-width: 0;
        padding: 6px 3px;
        border: 1px solid transparent;
        border-radius: 11px;
        background: transparent;
        color: var(--app-ink-muted);
        cursor: pointer;
        font: inherit;
        font-size: 10px;
      }
      .theme-option:hover {
        background: var(--app-accent-soft);
      }
      .theme-option.selected {
        border-color: var(--app-ink);
        background: var(--app-accent-soft);
        color: var(--app-ink);
        font-weight: 700;
      }
      .theme-swatch {
        display: block;
        width: 42px;
        height: 25px;
        border-radius: 8px;
        box-shadow:
          inset 0 0 0 1px rgba(255, 255, 255, 0.2),
          var(--app-shadow-sm);
      }
      .theme-swatch[data-theme='dark'] {
        background: linear-gradient(135deg, #25282d, #050608);
      }
      .theme-swatch[data-theme='blue'] {
        background: linear-gradient(135deg, #2563eb, #1e40af);
      }
      .theme-swatch[data-theme='purple'] {
        background: linear-gradient(135deg, #7c3aed, #4c1d95);
      }
      .theme-swatch[data-theme='emerald'] {
        background: linear-gradient(135deg, #059669, #064e3b);
      }
      .theme-swatch[data-theme='sunset'] {
        background: linear-gradient(135deg, #f97316, #c2410c);
      }
      .theme-swatch[data-theme='gold'] {
        background: linear-gradient(135deg, #d97706, #78350f);
      }
      .theme-swatch[data-theme='rose'] {
        background: linear-gradient(135deg, #e11d48, #881337);
      }
      .warning {
        margin: 6px 0 0;
        padding: 8px 12px;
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

  readonly wallet = this.data?.wallet;
  readonly isEdit = !!this.wallet;
  readonly name = signal(this.wallet?.name ?? '');
  readonly theme = signal<CardTheme>(this.wallet?.theme ?? 'dark');
  readonly initialBalance = signal<number | null>(this.wallet?.initial_balance ?? 0);
  readonly minimumBalance = signal<number | null>(this.wallet?.minimum_balance ?? 0);
  readonly submitting = signal(false);
  readonly touched = signal(false);
  readonly errorMessage = signal<string | null>(null);

  /** Warning when the low-balance alert exceeds the initial balance. */
  readonly minimumBalanceWarning = computed(() => {
    const initial = Number(this.initialBalance() ?? 0);
    const minimum = Number(this.minimumBalance() ?? 0);
    if (!initial && !minimum) return null;
    if (minimum > initial)
      return `Minimum balance alert (${formatInr(minimum)}) exceeds initial balance (${formatInr(initial)}).`;
    return null;
  });
  readonly themeOptions: Array<{ value: CardTheme; label: string }> = [
    { value: 'dark', label: 'Midnight' },
    { value: 'blue', label: 'Ocean' },
    { value: 'purple', label: 'Violet' },
    { value: 'emerald', label: 'Emerald' },
    { value: 'sunset', label: 'Sunset' },
    { value: 'gold', label: 'Gold' },
    { value: 'rose', label: 'Rose' },
  ];
  readonly canSave = () =>
    this.name().trim().length > 0 &&
    Number(this.initialBalance() ?? 0) >= 0 &&
    Number(this.minimumBalance() ?? 0) >= 0;

  toNumber(value: string | number | null): number | null {
    if (value === '' || value == null) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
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
