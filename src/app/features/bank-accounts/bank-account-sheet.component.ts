import { ChangeDetectionStrategy, Component, Inject, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatMenuModule } from '@angular/material/menu';
import { LucideAngularModule } from 'lucide-angular';
import { BankAccount, CardType, PaymentNetwork, CardTheme } from '@core/models/domain.models';
import { TextFieldComponent } from '@shared/forms/text-field.component';
import { OverlayShellComponent } from '@shared/overlays/overlay-shell.component';
import { SignedMoneyPipe } from '@shared/pipes/signed-money.pipe';

export interface BankAccountDialogData {
  account?: BankAccount;
  isFirstCard?: boolean;
  currentBalance?: number;
}

@Component({
  selector: 'app-bank-account-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    MatMenuModule,
    LucideAngularModule,
    TextFieldComponent,
    OverlayShellComponent,
    SignedMoneyPipe,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      [title]="
        isEdit ? 'Edit Bank Card' : isFirstCard ? 'Add Your First Bank Card' : 'Add Bank Account'
      "
      subtitle="Configure card details and physical appearance"
      maxWidth="520px"
      [primaryLabel]="isEdit ? 'Save Changes' : 'Add Card'"
      [primaryDisabled]="!canSave()"
      (cancelClick)="close()"
      (primaryClick)="save()"
    >
      <!-- First Card Callout Notice -->
      @if (isFirstCard && !isEdit) {
        <div class="first-card-notice">
          <div class="notice-icon-tile">
            <lucide-icon name="sparkles" />
          </div>
          <div class="notice-body">
            <div class="notice-title">Primary Card Automatic Setup</div>
            <div class="notice-desc">
              This will be designated as your <strong>Primary Account</strong>. Your current net
              account balance (₹{{ currentBalance | number: '1.0-0' }}) and transactions will be
              linked to this card.
            </div>
          </div>
        </div>
      }

      <!-- Live Physical Card Preview -->
      <div class="preview-section">
        <div class="card-item physical-card" [attr.data-theme]="theme()">
          <!-- Card Header -->
          <div class="card-header">
            <div class="bank-title-wrap">
              <lucide-icon name="landmark" class="bank-icon" />
              <input
                type="text"
                maxlength="40"
                class="card-inline-input bank-name-input"
                [class.invalid]="touched() && !bankNameValid()"
                [value]="bankName()"
                (input)="onBankNameInput($event)"
                placeholder="Bank Name *"
                aria-label="Bank Name"
                title="Tap to type bank name"
              />
            </div>
            <div class="card-header-actions">
              <button
                type="button"
                class="theme-cycle-btn"
                (click)="cycleTheme()"
                [attr.aria-label]="'Change card color: ' + currentThemeName()"
                [title]="'Theme: ' + currentThemeName() + ' — tap to switch'"
              >
                <lucide-icon name="palette" />
              </button>
              <lucide-icon name="wifi" class="wifi-icon" />
            </div>
          </div>

          <!-- Card Balance & Network -->
          <div class="preview-balance-row">
            <div class="preview-balance-block">
              <span class="preview-balance-label">BALANCE</span>
              <strong class="preview-balance-val">{{ previewBalance() | signedMoney }}</strong>
            </div>

            <button
              type="button"
              class="network-badge card-tap-badge"
              (click)="cycleNetwork()"
              [attr.aria-label]="'Change payment network: ' + paymentNetwork()"
              title="Tap to switch payment network"
            >
              @if (paymentNetwork() === 'visa') {
                <span class="visa-logo">VISA</span>
              } @else if (paymentNetwork() === 'mastercard') {
                <div class="mc-logo">
                  <span class="circle red"></span>
                  <span class="circle orange"></span>
                </div>
              } @else if (paymentNetwork() === 'rupay') {
                <span class="rupay-logo">RuPay</span>
              } @else if (paymentNetwork() === 'amex') {
                <span class="amex-logo">AMEX</span>
              } @else {
                <span class="generic-network">{{ paymentNetwork() | uppercase }}</span>
              }
            </button>
          </div>

          <!-- Card Bottom (EMV Chip & Last 4 directly typable) -->
          <div class="preview-bottom-row">
            <div class="emv-chip">
              <div class="chip-line"></div>
              <div class="chip-line"></div>
            </div>

            <div class="card-number">
              <span>•••• •••• ••••</span>
              <input
                type="text"
                inputmode="numeric"
                maxlength="4"
                class="card-last4-input"
                [class.invalid]="touched() && !last4Valid()"
                [value]="last4Digits()"
                (input)="onLast4Input($event)"
                placeholder="4329"
                aria-label="Last 4 digits"
                title="Tap to type last 4 digits"
              />
            </div>
          </div>

          <!-- Card Footer (Expires & Card Type) -->
          <div class="card-footer">
            <div class="expiry-group">
              <div class="card-meta-label">EXPIRES</div>
              <button
                type="button"
                class="card-meta-val expiry-pill card-tap-badge"
                [class.invalid]="touched() && !expiryValid()"
                #expiryTrigger="matMenuTrigger"
                [matMenuTriggerFor]="expiryMenu"
                aria-label="Select card expiry month and year"
                title="Tap to pick expiry month & year"
              >
                {{ expiryDate() || '09/28' }}
              </button>
            </div>

            <mat-menu #expiryMenu="matMenu" class="sf-select-panel expiry-picker-panel">
              <div class="expiry-picker" (click)="$event.stopPropagation()">
                <div class="expiry-section-label">Month</div>
                <div class="expiry-grid">
                  @for (m of months; track m) {
                    <button
                      type="button"
                      class="expiry-cell"
                      [class.active]="expiryMonth() === m"
                      (click)="pickExpiryMonth(m)"
                    >
                      {{ m }}
                    </button>
                  }
                </div>
                <div class="expiry-section-label">Year</div>
                <div class="expiry-grid">
                  @for (y of years; track y) {
                    <button
                      type="button"
                      class="expiry-cell"
                      [class.active]="expiryYear() === y"
                      (click)="pickExpiryYear(y); expiryTrigger.closeMenu()"
                      mat-menu-item
                    >
                      20{{ y }}
                    </button>
                  }
                </div>
              </div>
            </mat-menu>

            <button
              type="button"
              class="card-type-badge card-tap-badge"
              (click)="cycleCardType()"
              [attr.aria-label]="'Change card type: ' + cardType()"
              title="Tap to switch card type"
            >
              {{ cardType() | uppercase }}
            </button>
          </div>
        </div>
        @if (touched() && !bankNameValid()) {
          <p class="preview-error">Bank name is required on the card above.</p>
        }
      </div>

      <!-- Form Fields aligned with system theme -->
      <form (ngSubmit)="save()" class="form-layout">
        <!-- Account Nickname -->
        <div class="form-group full">
          <app-text-field
            label="Card / Account Nickname"
            placeholder="e.g. Primary Salary Card, Travel Credit Card"
            leadIcon="credit-card"
            [value]="accountName()"
            (valueChange)="accountName.set($any($event) ?? '')"
          />
        </div>

        <!-- Card Balance & Credit Limit -->
        <div
          class="form-group"
          [class.half]="cardType() === 'credit'"
          [class.full]="cardType() !== 'credit'"
        >
          <app-text-field
            label="Card Balance (₹)"
            type="number"
            placeholder="0"
            leadIcon="wallet"
            [value]="balance() ?? null"
            (valueChange)="onBalanceChange($event)"
          />
        </div>

        @if (cardType() === 'credit') {
          <div class="form-group half">
            <app-text-field
              label="Credit Limit (₹)"
              type="number"
              placeholder="100000"
              leadIcon="credit-card"
              [value]="creditLimit() ?? null"
              (valueChange)="onCreditLimitChange($event)"
            />
          </div>
        }

        <!-- Primary Card Checkbox -->
        @if (!isFirstCard) {
          <div class="form-group full checkbox-row">
            <label class="custom-checkbox-label" [class.checked]="isPrimary()">
              <input
                type="checkbox"
                [(ngModel)]="isPrimary"
                name="isPrimary"
                class="system-checkbox"
              />
              <span class="checkbox-circle" aria-hidden="true">
                @if (isPrimary()) {
                  <lucide-icon name="check" />
                }
              </span>
              <span>Set as primary card</span>
            </label>
          </div>
        }
      </form>
    </app-overlay-shell>
  `,
  styles: [
    `
      /* First Card Setup Notice */
      .first-card-notice {
        display: flex;
        gap: 12px;
        background: var(--app-accent-soft);
        border: 1px solid var(--app-hairline);
        border-radius: var(--app-radius-md);
        padding: 12px 14px;
        margin-bottom: 18px;
      }
      .notice-icon-tile {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background: var(--app-ink-dark);
        color: var(--mat-sys-on-primary);
        display: grid;
        place-items: center;
        flex-shrink: 0;

        lucide-icon {
          width: 16px;
          height: 16px;
        }
      }
      .notice-title {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--app-ink);
      }
      .notice-desc {
        font-size: 12px;
        color: var(--app-ink-muted);
        margin-top: 2px;
        line-height: 1.4;
      }

      /* Micro Label */
      .micro-label {
        font-size: 10.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--app-ink-muted);
        margin-bottom: 8px;
      }

      /* Live Card Preview */
      .preview-section {
        // margin-bottom: 8px;
      }
      .preview-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;

        .micro-label {
          margin-bottom: 0;
        }
      }
      .preview-hint {
        font-size: 11px;
        color: var(--app-ink-subtle);
      }
      .card-item {
        width: 100%;
        aspect-ratio: 1.586 / 1;
        border-radius: var(--app-radius-lg);
        padding: 18px 20px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 200px;
        transition: all 0.25s ease;
      }

      .card-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        z-index: 2;
      }
      .bank-title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 1;
        min-width: 0;
        margin-right: 10px;
      }
      .bank-icon {
        width: 18px;
        height: 18px;
        opacity: 0.9;
        flex: 0 0 auto;
      }
      .card-inline-input {
        min-width: 0;
        padding: 3px 7px;
        border: 1px solid rgba(255, 255, 255, 0.24);
        border-radius: 7px;
        background: rgba(255, 255, 255, 0.12);
        color: #fff;
        font: inherit;
        outline: none;
        transition:
          background-color 140ms ease,
          border-color 140ms ease;

        &::placeholder {
          color: rgba(255, 255, 255, 0.58);
        }
        &:hover,
        &:focus {
          background: rgba(255, 255, 255, 0.22);
          border-color: rgba(255, 255, 255, 0.75);
        }
        &.invalid {
          border-color: #fca5a5;
          background: rgba(239, 68, 68, 0.25);
        }
      }
      .bank-name-input {
        width: 100%;
        font-size: 14.5px;
        font-weight: 700;
        letter-spacing: 0.2px;
      }
      .cardholder-group {
        flex: 1;
        min-width: 0;
        margin-right: 8px;
      }
      .cardholder-input {
        width: 100%;
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.4px;
        text-transform: uppercase;
      }
      .preview-error {
        margin: 6px 2px 0;
        color: var(--app-negative);
        font-size: 12px;
        font-weight: 500;
      }
      .card-header-actions {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .theme-cycle-btn {
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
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

        lucide-icon {
          width: 15px;
          height: 15px;
        }
        &:hover {
          background: rgba(255, 255, 255, 0.28);
        }
        &:active {
          transform: scale(0.92);
        }
        &:focus-visible {
          outline: 2px solid #fff;
          outline-offset: 2px;
        }
      }
      .wifi-icon {
        width: 18px;
        height: 18px;
        opacity: 0.8;
        transform: rotate(90deg);
      }

      .preview-balance-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        gap: 12px;
        margin: 6px 0;
        z-index: 2;
      }
      .preview-balance-block {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .preview-balance-label {
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 0.09em;
        opacity: 0.72;
      }
      .preview-balance-val {
        font-size: 24px;
        font-weight: 800;
        letter-spacing: -0.025em;
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
      }
      .preview-bottom-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        z-index: 2;
      }

      .emv-chip {
        width: 36px;
        height: 26px;
        background: linear-gradient(135deg, #fcd34d 0%, #f59e0b 100%);
        border-radius: 5px;
        padding: 4px;
        display: flex;
        flex-direction: column;
        justify-content: space-around;
        flex: 0 0 auto;
        box-shadow: inset 0 0 2px rgba(0, 0, 0, 0.4);
      }
      .chip-line {
        height: 1px;
        background: rgba(0, 0, 0, 0.3);
        width: 100%;
      }

      .visa-logo {
        font-size: 18px;
        font-weight: 900;
        font-style: italic;
        letter-spacing: 1px;
      }
      .mc-logo {
        display: flex;
        align-items: center;
      }
      .mc-logo .circle {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        display: inline-block;
      }
      .mc-logo .circle.red {
        background: #eb001b;
      }
      .mc-logo .circle.orange {
        background: #f79e1b;
        margin-left: -9px;
        opacity: 0.9;
      }
      .rupay-logo {
        font-size: 14px;
        font-weight: 800;
        background: rgba(255, 255, 255, 0.2);
        padding: 2px 7px;
        border-radius: 4px;
      }
      .amex-logo {
        font-size: 13px;
        font-weight: 900;
        background: #006fcf;
        padding: 2px 7px;
        border-radius: 4px;
      }
      .generic-network {
        font-size: 13px;
        font-weight: 700;
      }

      .card-number {
        display: flex;
        align-items: center;
        gap: 6px;
        font-family: monospace;
        font-size: 14.5px;
        font-weight: 700;
        letter-spacing: 1.4px;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
        z-index: 2;
      }
      .card-last4-input {
        width: 58px;
        padding: 2px 5px;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 7px;
        background: rgba(255, 255, 255, 0.14);
        color: #fff;
        font-family: monospace;
        font-size: 14.5px;
        font-weight: 700;
        letter-spacing: 1.5px;
        text-align: center;
        outline: none;
        transition:
          background-color 140ms ease,
          border-color 140ms ease;

        &::placeholder {
          color: rgba(255, 255, 255, 0.55);
        }
        &:hover,
        &:focus {
          background: rgba(255, 255, 255, 0.24);
          border-color: rgba(255, 255, 255, 0.75);
        }
        &.invalid {
          border-color: #fca5a5;
          background: rgba(239, 68, 68, 0.25);
        }
      }
      .card-meta-label {
        font-size: 8px;
        font-weight: 700;
        letter-spacing: 0.8px;
        opacity: 0.7;
        margin-bottom: 2px;
      }
      .card-meta-val {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.4px;
      }
      .expiry-pill {
        background: rgba(255, 255, 255, 0.18);
        padding: 3px 9px;
        border-radius: 8px;
        font-family: monospace;

        &.invalid {
          border-color: #fca5a5;
          background: rgba(239, 68, 68, 0.25);
        }
      }
      .card-tap-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-right: 8px;
        border: 1px solid rgba(255, 255, 255, 0.28);
        border-radius: 8px;
        padding: 4px 8px;
        background: rgba(255, 255, 255, 0.14);
        backdrop-filter: blur(6px);
        color: #fff;
        font: inherit;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          transform 140ms ease;

        &:hover {
          background: rgba(255, 255, 255, 0.26);
        }
        &:active {
          transform: scale(0.94);
        }
        &:focus-visible {
          outline: 2px solid #fff;
          outline-offset: 2px;
        }
      }
      .card-type-badge {
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.5px;
        padding: 4px 9px;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.22);
        backdrop-filter: blur(4px);
      }

      /* Form Layout matching system components */
      .form-layout {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
      }
      .form-group {
        display: flex;
        flex-direction: column;
      }
      .form-group.full {
        width: 100%;
      }
      .form-group.half {
        width: calc(50% - 7px);
      }

      .checkbox-row {
        margin-top: 2px;
      }
      .custom-checkbox-label {
        position: relative;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border: 1px solid var(--app-hairline);
        border-radius: 14px;
        background: var(--app-input-bg);
        font-size: 13px;
        font-weight: 500;
        color: var(--app-ink);
        cursor: pointer;
        transition:
          background-color 150ms ease,
          border-color 150ms ease;

        &.checked {
          background: var(--app-accent-soft);
          border-color: var(--app-accent);
        }
        &:has(.system-checkbox:focus-visible) {
          outline: 2px solid var(--app-accent);
          outline-offset: 2px;
        }
      }
      .system-checkbox {
        position: absolute;
        opacity: 0;
        pointer-events: none;
      }
      .checkbox-circle {
        display: grid;
        place-items: center;
        width: 20px;
        height: 20px;
        flex: 0 0 auto;
        border: 2px solid var(--app-ink-muted);
        border-radius: 999px;
        background: var(--app-surface);
        color: var(--mat-sys-on-primary);
        box-sizing: border-box;
        transition:
          background-color 150ms ease,
          border-color 150ms ease;

        lucide-icon {
          width: 12px;
          height: 12px;
        }
      }
      .custom-checkbox-label.checked .checkbox-circle {
        border-color: var(--app-ink-dark);
        background: var(--app-ink-dark);
      }
    `,
  ],
})
export class BankAccountDialogComponent {
  readonly isEdit: boolean;
  readonly isFirstCard: boolean;
  readonly currentBalance: number;

  readonly cardTypes: CardType[] = ['debit', 'credit', 'savings', 'current', 'prepaid'];
  readonly paymentNetworks: PaymentNetwork[] = ['visa', 'mastercard', 'rupay', 'amex', 'discover'];
  readonly months: string[] = [
    '01',
    '02',
    '03',
    '04',
    '05',
    '06',
    '07',
    '08',
    '09',
    '10',
    '11',
    '12',
  ];
  readonly years: string[] = Array.from({ length: 12 }, (_, i) =>
    String((new Date().getFullYear() + i) % 100).padStart(2, '0'),
  );

  readonly themes: { id: CardTheme; name: string }[] = [
    { id: 'blue', name: 'Royal Blue' },
    { id: 'purple', name: 'Purple' },
    { id: 'dark', name: 'Slate Dark' },
    { id: 'emerald', name: 'Emerald' },
    { id: 'sunset', name: 'Sunset' },
    { id: 'gold', name: 'Gold' },
    { id: 'rose', name: 'Rose' },
  ];

  bankName = signal('');
  accountName = signal('');
  cardType = signal<CardType>('debit');
  paymentNetwork = signal<PaymentNetwork>('visa');
  last4Digits = signal('4329');
  expiryDate = signal('09/28');
  cardholderName = signal('');
  balance = signal<number | undefined>(undefined);
  creditLimit = signal<number | undefined>(undefined);
  theme = signal<CardTheme>('blue');
  isPrimary = signal(false);
  touched = signal(false);

  readonly bankNameValid = computed(() => this.bankName().trim().length > 0);
  readonly currentThemeName = computed(
    () => this.themes.find((t) => t.id === this.theme())?.name ?? 'Royal Blue',
  );

  readonly last4Valid = computed(() => {
    const v = this.last4Digits().trim();
    return /^\d{4}$/.test(v);
  });

  readonly expiryMonth = computed(() => this.expiryDate().split('/')[0] || '09');
  readonly expiryYear = computed(() => this.expiryDate().split('/')[1] || this.years[2]);

  readonly expiryValid = computed(() => {
    const v = this.expiryDate().trim();
    return /^(0[1-9]|1[0-2])\/\d{2}$/.test(v);
  });

  readonly previewBalance = computed(
    () => this.balance() ?? (this.isFirstCard ? this.currentBalance : 0),
  );

  readonly canSave = computed(() => {
    return this.bankNameValid() && this.last4Valid() && this.expiryValid();
  });

  constructor(
    private dialogRef: MatBottomSheetRef<BankAccountDialogComponent>,
    @Inject(MAT_BOTTOM_SHEET_DATA) public data: BankAccountDialogData,
  ) {
    this.isEdit = !!data?.account;
    this.isFirstCard = !!data?.isFirstCard;
    this.currentBalance = data?.currentBalance ?? 0;

    if (data?.account) {
      const a = data.account;
      this.bankName.set(a.bank_name);
      this.accountName.set(a.account_name);
      this.cardType.set(a.card_type);
      this.paymentNetwork.set(a.payment_network);
      this.last4Digits.set(a.card_number_masked);
      this.expiryDate.set(a.expiry_date);
      this.cardholderName.set(a.cardholder_name);
      this.balance.set(a.balance);
      this.creditLimit.set(a.credit_limit);
      this.theme.set(a.theme);
      this.isPrimary.set(!!a.is_primary);
    } else if (this.isFirstCard) {
      this.isPrimary.set(true);
      if (this.currentBalance > 0) {
        this.balance.set(this.currentBalance);
      }
    }
  }

  cycleTheme(): void {
    const idx = this.themes.findIndex((t) => t.id === this.theme());
    const next = this.themes[(idx + 1) % this.themes.length];
    this.theme.set(next.id);
  }

  cycleNetwork(): void {
    const idx = this.paymentNetworks.indexOf(this.paymentNetwork());
    this.paymentNetwork.set(this.paymentNetworks[(idx + 1) % this.paymentNetworks.length]);
  }

  cycleCardType(): void {
    const idx = this.cardTypes.indexOf(this.cardType());
    this.cardType.set(this.cardTypes[(idx + 1) % this.cardTypes.length]);
  }

  onBankNameInput(event: Event): void {
    this.bankName.set((event.target as HTMLInputElement).value);
  }

  onCardholderInput(event: Event): void {
    this.cardholderName.set((event.target as HTMLInputElement).value);
  }

  onLast4Input(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 4);
    input.value = digits;
    this.last4Digits.set(digits);
  }

  pickExpiryMonth(month: string): void {
    this.expiryDate.set(`${month}/${this.expiryYear()}`);
  }

  pickExpiryYear(year: string): void {
    this.expiryDate.set(`${this.expiryMonth()}/${year}`);
  }

  onBalanceChange(val: string | number | null): void {
    if (val == null || val === '') {
      this.balance.set(undefined);
    } else {
      this.balance.set(Number(val));
    }
  }

  onCreditLimitChange(val: string | number | null): void {
    if (val == null || val === '') {
      this.creditLimit.set(undefined);
    } else {
      this.creditLimit.set(Number(val));
    }
  }

  save(): void {
    this.touched.set(true);
    if (!this.canSave()) return;

    const result: Partial<BankAccount> = {
      bank_name: this.bankName().trim(),
      account_name: this.accountName().trim() || `${this.bankName().trim()} Card`,
      card_type: this.cardType(),
      payment_network: this.paymentNetwork(),
      card_number_masked: this.last4Digits().trim(),
      expiry_date: this.expiryDate().trim(),
      cardholder_name: this.cardholderName().trim().toUpperCase() || 'PRIMARY HOLDER',
      balance: this.balance() ?? (this.isFirstCard ? this.currentBalance : 0),
      credit_limit: this.cardType() === 'credit' ? (this.creditLimit() ?? 100000) : undefined,
      theme: this.theme(),
      is_primary: this.isFirstCard ? true : this.isPrimary(),
    };

    this.dialogRef.dismiss(result);
  }

  close(): void {
    this.dialogRef.dismiss();
  }
}
