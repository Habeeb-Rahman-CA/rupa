import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';

import { DebtsService } from '../../core/services/debts.service';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { Debt, PaymentMode } from '../../core/models/domain.models';
import { SignedMoneyPipe } from '../../shared/pipes/signed-money.pipe';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { SelectFieldComponent, SelectOption } from '../../shared/components/select-field.component';
import { errorText } from '../../shared/utils/error-utils';
import { isLessOrEqualCurrency } from '../../shared/utils/currency-utils';

export interface PayDebtDialogData {
  debt: Debt;
  personName: string;
}

@Component({
  selector: 'app-pay-debt-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatDialogModule,
    MatButtonModule,
    LucideAngularModule,
    SignedMoneyPipe,
    TextFieldComponent,
    SelectFieldComponent,
  ],
  template: `
    <div class="dialog-container">
      <!-- Header -->
      <div class="dialog-header">
        <div class="header-text-group">
          <h2 mat-dialog-title class="dialog-title">
            @if (data.debt.direction === 'i_owe') {
              Pay {{ data.personName }} back
            } @else {
              {{ data.personName }} paid you
            }
          </h2>
          <p class="dialog-subtitle">Record a settlement transaction for this debt</p>
        </div>
      </div>

      <mat-dialog-content class="dialog-content">
        <p class="outstanding">
          Outstanding balance: <strong>{{ +data.debt.outstanding | signedMoney }}</strong>
        </p>

        <app-text-field
          label="Amount"
          placeholder="0.00"
          type="number"
          inputmode="decimal"
          [min]="0"
          [max]="+data.debt.outstanding"
          [step]="0.01"
          [value]="amount()"
          (valueChange)="amount.set(toNum($event))"
          (enter)="save()"
          [autofocus]="true"
        >
          <span prefix>₹</span>
        </app-text-field>

        <!-- One row for mode and account: tap the segment to flip
             Cash ↔ Bank, the right half carries the choice itself — the
             same control the quick-add sheet and voice preview use. -->
        <div class="field-group">
          <div class="ft-label">Payment Mode</div>
          <div class="pay-row" role="group" aria-label="Payment mode">
            <button
              type="button"
              class="pay-mode"
              (click)="togglePaymentMode()"
              [attr.aria-label]="modeToggleAria()"
            >
              <lucide-icon
                class="pay-mode-icon"
                [name]="paymentMode() === 'bank' ? 'landmark' : 'wallet'"
                aria-hidden="true"
              />
              <span>{{ paymentMode() === 'bank' ? 'Bank' : 'Cash' }}</span>
            </button>

            <div class="pay-detail">
              @if (paymentMode() === 'bank') {
                @if (bankAccountOptions().length > 0) {
                  <app-select-field
                    class="pay-select"
                    placeholder="Select Bank Account"
                    [options]="bankAccountOptions()"
                    [value]="selectedBankAccountId()"
                    (valueChange)="selectedBankAccountId.set($any($event))"
                  />
                } @else {
                  <button type="button" class="pay-empty" (click)="openBankAccounts()">
                    <span>No accounts yet</span>
                    <span class="pay-empty-cta">Add</span>
                  </button>
                }
              } @else {
                <span class="pay-static">Paid as cash</span>
              }
            </div>
          </div>
        </div>

        <app-text-field
          label="Note (optional)"
          placeholder="e.g. Paid via UPI"
          [maxlength]="120"
          [value]="notes()"
          (valueChange)="notes.set($any($event) ?? '')"
        />
      </mat-dialog-content>

      <!-- Actions Footer -->
      <mat-dialog-actions align="end" class="dialog-actions">
        <button
          mat-button
          type="button"
          (click)="close()"
          [disabled]="submitting()"
          class="cancel-btn"
        >
          Cancel
        </button>
        <button
          mat-flat-button
          color="primary"
          type="button"
          (click)="save()"
          [disabled]="!canSave() || submitting()"
          class="save-btn"
        >
          {{ submitting() ? 'Saving…' : 'Save Payment' }}
        </button>
      </mat-dialog-actions>
    </div>
  `,
  styles: [
    `
      .dialog-container {
        padding: 4px;
        max-width: 480px;
        background: var(--app-surface);
        color: var(--app-ink);
        font-family: inherit;
      }

      /* Header */
      .dialog-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        padding: 0 16px 12px 16px;
        border-bottom: 1px solid var(--app-hairline);
      }
      .dialog-title {
        font-size: 18px !important;
        font-weight: 700 !important;
        color: var(--app-ink) !important;
        margin: 0 !important;
        line-height: 1.2 !important;
        padding: 0 !important;
      }
      .dialog-subtitle {
        font-size: 12px;
        color: var(--app-ink-muted);
        margin: 3px 0 0;
      }

      .dialog-content {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-top: 16px !important;
        padding-bottom: 16px !important;
        min-width: 300px;
      }
      .outstanding {
        margin: 0 0 2px;
        font-size: 13px;
        color: var(--app-ink-muted);
      }
      .ft-label {
        display: block;
        font-size: 13px;
        font-weight: 500;
        color: var(--app-ink);
      }
      .dialog-actions {
        padding-top: 12px;
      }
      .cancel-btn {
        border-radius: var(--app-radius-md) !important;
        color: var(--app-ink-muted) !important;
      }
    `,
  ],
})
export class PayDebtDialogComponent {
  private readonly ref = inject(MatDialogRef<PayDebtDialogComponent>);
  private readonly debtsService = inject(DebtsService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly data = inject<PayDebtDialogData>(MAT_DIALOG_DATA);
  readonly submitting = signal(false);
  readonly amount = signal<number | null>(Number(this.data.debt.outstanding));
  readonly notes = signal('');

  readonly paymentMode = signal<PaymentMode>('cash');
  readonly selectedBankAccountId = signal<string | null>(null);

  readonly bankAccountOptions = computed<SelectOption[]>(() => {
    return this.bankAccountsService.bankAccounts().map((acc) => ({
      value: acc.id,
      label: acc.is_primary
        ? `${acc.bank_name} (${acc.account_name}) ★`
        : `${acc.bank_name} (${acc.account_name})`,
      icon: 'landmark',
    }));
  });

  constructor() {
    effect(() => {
      const primary = this.bankAccountsService.primaryAccount();
      const accounts = this.bankAccountsService.bankAccounts();
      if (primary && !this.selectedBankAccountId()) {
        this.selectedBankAccountId.set(primary.id);
      }
      if (accounts.length > 0 && this.paymentMode() === 'cash' && !this.userExplicitlySetCash) {
        this.paymentMode.set('bank');
        if (primary) {
          this.selectedBankAccountId.set(primary.id);
        }
      }
    });
  }

  private userExplicitlySetCash = false;

  setPaymentMode(mode: PaymentMode): void {
    this.userExplicitlySetCash = mode === 'cash';
    this.paymentMode.set(mode);
    if (mode === 'bank' && !this.selectedBankAccountId()) {
      const primary = this.bankAccountsService.primaryAccount();
      if (primary) {
        this.selectedBankAccountId.set(primary.id);
      }
    }
  }

  /** The mode segment flips Cash ↔ Bank in place — one tap, same row. */
  togglePaymentMode(): void {
    this.setPaymentMode(this.paymentMode() === 'bank' ? 'cash' : 'bank');
  }

  /**
   * Accessible name for the mode segment. Its visible text only shows the
   * current mode, so the name also has to say what a tap will do.
   */
  readonly modeToggleAria = computed(() =>
    this.paymentMode() === 'bank'
      ? 'Payment mode: bank account. Tap to switch to cash.'
      : 'Payment mode: cash. Tap to switch to a bank account.',
  );

  readonly canSave = computed(() => {
    const a = this.amount();
    if (!a || a <= 0) return false;
    if (
      this.paymentMode() === 'bank' &&
      this.bankAccountOptions().length > 0 &&
      !this.selectedBankAccountId()
    ) {
      return false;
    }
    return isLessOrEqualCurrency(a, Number(this.data.debt.outstanding));
  });

  toNum(v: string | number | null): number | null {
    return typeof v === 'number' ? v : v ? Number(v) : null;
  }

  async save(): Promise<void> {
    if (!this.canSave() || this.submitting()) return;
    this.submitting.set(true);
    try {
      const mode = this.paymentMode();
      const bankId = mode === 'bank' ? this.selectedBankAccountId() : null;

      await this.debtsService.addPayment({
        debt_id: this.data.debt.id,
        amount: Number(this.amount()),
        notes: this.notes() || null,
        payment_mode: mode,
        bank_account_id: bankId,
      });
      this.snack.open('Payment recorded.', undefined, { duration: 2000 });
      this.ref.close({ saved: true });
    } catch (e: unknown) {
      this.snack.open(errorText(e, 'Couldn’t save — please try again.'), 'Dismiss', {
        duration: 4000,
      });
      this.submitting.set(false);
    }
  }

  close(): void {
    this.ref.close();
  }

  openBankAccounts(): void {
    this.ref.close();
    void this.router.navigate(['/bank-accounts']);
  }
}
