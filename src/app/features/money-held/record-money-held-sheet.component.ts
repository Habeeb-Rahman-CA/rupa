import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';

import { MoneyHeldDirection, PaymentMode } from '../../core/models/domain.models';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { MoneyHeldService, newRecordId } from '../../core/services/money-held.service';
import { DateFieldComponent } from '../../shared/components/date-field.component';
import { SelectFieldComponent, SelectOption } from '../../shared/components/select-field.component';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { SheetDragCloseDirective } from '../../shared/directives/sheet-drag-close.directive';
import { errorText } from '../../shared/utils/error-utils';
import { isLessOrEqualCurrency } from '../../shared/utils/currency-utils';

export interface RecordMoneyHeldSheetData {
  heldPersonId: string;
  personName: string;
  direction?: MoneyHeldDirection;
}

@Component({
  selector: 'app-record-money-held-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SheetDragCloseDirective,
    MatButtonModule,
    MatButtonToggleModule,
    LucideAngularModule,
    DateFieldComponent,
    SelectFieldComponent,
    TextFieldComponent,
  ],
  template: `
    <div class="sheet">
      <div appSheetDragClose></div>
      <header class="sheet-header">
        <div>
          <h2>Money held</h2>
        </div>
        <mat-button-toggle-group
          [value]="direction()"
          (change)="direction.set($event.value)"
          hideSingleSelectionIndicator
          class="direction-toggle"
        >
          <mat-button-toggle value="received">Received</mat-button-toggle>
          <mat-button-toggle value="returned" [disabled]="outstanding() <= 0"
            >Returned</mat-button-toggle
          >
        </mat-button-toggle-group>
      </header>

      @if (direction() === 'returned') {
        <div class="balance-hint">
          Outstanding for {{ data.personName }}: <strong>₹{{ outstanding().toFixed(2) }}</strong>
        </div>
      }

      <app-text-field
        label="Amount"
        placeholder="0.00"
        type="number"
        inputmode="decimal"
        [min]="0"
        [max]="direction() === 'returned' ? outstanding() : null"
        [step]="0.01"
        [value]="amount()"
        (valueChange)="amount.set(toNum($event))"
        (enter)="save()"
        [autofocus]="true"
      >
        <span prefix>₹</span>
      </app-text-field>

      <app-date-field
        label="Date"
        placeholder="Choose date"
        [value]="occurredOn()"
        (valueChange)="occurredOn.set($event)"
      />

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
                  placeholder="Select account"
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
        placeholder="e.g. Held for the apartment deposit"
        [maxlength]="120"
        [value]="notes()"
        (valueChange)="notes.set($any($event) ?? '')"
      />

      <div class="hint">
        @if (direction() === 'received') {
          This will increase money held for {{ data.personName }}. It will not be counted as income.
        } @else {
          This will reduce money held for {{ data.personName }}. It will not be counted as an
          expense.
        }
      </div>

      <div class="actions">
        <button mat-button (click)="close()" [disabled]="submitting()">Cancel</button>
        <button
          mat-flat-button
          color="primary"
          (click)="save()"
          [disabled]="!canSave() || submitting()"
        >
          {{ submitting() ? 'Saving…' : 'Save record' }}
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      .sheet {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 16px 20px 0px;
      }
      .sheet-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
      }
      h2 {
        margin: 0;
        font-size: 17px;
        font-weight: 700;
      }
      .sheet-header p {
        margin: 4px 0 0;
        color: var(--app-ink-muted);
        font-size: 12px;
      }
      .direction-toggle {
        flex: 0 0 auto;
        transform: scale(0.9);
        transform-origin: right top;
      }
      .balance-hint {
        padding: 10px 12px;
        border-radius: var(--app-radius-md);
        background: var(--app-accent-soft);
        color: var(--app-ink-muted);
        font-size: 13px;
      }
      .balance-hint strong {
        color: var(--app-ink);
      }
      .ft-label {
        color: var(--app-ink);
        font-size: 13px;
        font-weight: 500;
      }
      .hint {
        color: var(--app-ink-muted);
        font-size: 12px;
        line-height: 1.35;
      }
      /* Actions stay reachable: the bottom-sheet container is what scrolls
         (max-height 80vh), so the row pins to its bottom while long forms
         pass underneath. The surface fill keeps the buttons legible over the
         scrolling content and the hairline marks the bar; sticky offsets are
         measured against the container's content box, so its safe-area
         padding stays clear. Full-bleed via the sheet's 20px side padding. */
      .actions {
        position: sticky;
        bottom: 0;
        z-index: 1;
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin: 4px -20px 0;
        padding: 12px 20px;
        background: var(--app-surface);
        border-top: 1px solid var(--app-hairline);
      }
    `,
  ],
})
export class RecordMoneyHeldSheetComponent {
  readonly data = inject<RecordMoneyHeldSheetData>(MAT_BOTTOM_SHEET_DATA);
  private readonly ref = inject(MatBottomSheetRef<RecordMoneyHeldSheetComponent>);
  private readonly moneyHeldService = inject(MoneyHeldService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly direction = signal<MoneyHeldDirection>(this.data.direction ?? 'received');
  readonly amount = signal<number | null>(null);
  readonly occurredOn = signal<Date | null>(new Date());
  readonly paymentMode = signal<PaymentMode>('cash');
  readonly selectedBankAccountId = signal<string | null>(null);
  readonly notes = signal('');
  readonly submitting = signal(false);
  readonly outstanding = computed(() => this.moneyHeldService.balanceFor(this.data.heldPersonId));

  readonly bankAccountOptions = computed<SelectOption[]>(() =>
    this.bankAccountsService.bankAccounts().map((account) => ({
      value: account.id,
      label: account.is_primary
        ? `${account.bank_name} (${account.account_name}) ★`
        : `${account.bank_name} (${account.account_name})`,
      icon: 'landmark',
    })),
  );

  readonly canSave = computed(() => {
    const value = this.amount();
    if (!value || value <= 0 || !this.occurredOn()) return false;
    if (this.direction() === 'returned' && !isLessOrEqualCurrency(value, this.outstanding())) {
      return false;
    }
    return !(
      this.paymentMode() === 'bank' &&
      this.bankAccountOptions().length > 0 &&
      !this.selectedBankAccountId()
    );
  });

  constructor() {
    effect(() => {
      const primary = this.bankAccountsService.primaryAccount();
      const accounts = this.bankAccountsService.bankAccounts();
      if (primary && !this.selectedBankAccountId()) this.selectedBankAccountId.set(primary.id);
      if (accounts.length > 0 && this.paymentMode() === 'cash' && !this.userExplicitlySetCash) {
        this.paymentMode.set('bank');
        if (primary) this.selectedBankAccountId.set(primary.id);
      }
    });
  }

  private userExplicitlySetCash = false;

  /**
   * Id for the row this sheet is creating. Kept across failed attempts so a
   * save that reached the database but lost its response is recorded exactly
   * once when the user taps Save again.
   */
  private recordId: string | null = null;

  setPaymentMode(mode: PaymentMode): void {
    this.userExplicitlySetCash = mode === 'cash';
    this.paymentMode.set(mode);
    if (mode === 'bank' && !this.selectedBankAccountId()) {
      this.selectedBankAccountId.set(this.bankAccountsService.primaryAccount()?.id ?? null);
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

  toNum(value: string | number | null): number | null {
    return typeof value === 'number' ? value : value ? Number(value) : null;
  }

  async save(): Promise<void> {
    if (!this.canSave() || this.submitting()) return;
    this.submitting.set(true);
    try {
      await this.moneyHeldService.record({
        id: (this.recordId ??= newRecordId()),
        held_person_id: this.data.heldPersonId,
        direction: this.direction(),
        amount: Number(this.amount()),
        occurred_on: toIsoDate(this.occurredOn())!,
        payment_mode: this.paymentMode(),
        bank_account_id: this.paymentMode() === 'bank' ? this.selectedBankAccountId() : null,
        notes: this.notes() || null,
      });
      this.recordId = null;
      this.snack.open('Money-held record saved.', undefined, { duration: 2000 });
      this.ref.dismiss({ saved: true });
    } catch (error: unknown) {
      this.snack.open(errorText(error, 'Couldn’t save — please try again.'), 'Dismiss', {
        duration: 4000,
      });
      this.submitting.set(false);
    }
  }

  close(): void {
    this.ref.dismiss();
  }

  openBankAccounts(): void {
    this.ref.dismiss();
    void this.router.navigate(['/bank-accounts']);
  }
}

function toIsoDate(date: Date | null): string | null {
  if (!date) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
