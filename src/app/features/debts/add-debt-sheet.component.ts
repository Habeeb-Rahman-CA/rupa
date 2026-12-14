import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';

import { DebtTransactionImpact, DebtsService } from '../../core/services/debts.service';
import { PeopleService } from '../../core/services/people.service';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { DebtDirection, PaymentMode } from '../../core/models/domain.models';
import { TextFieldComponent } from '../../shared/components/text-field.component';
import { SelectFieldComponent, SelectOption } from '../../shared/components/select-field.component';
import { SheetDragCloseDirective } from '../../shared/directives/sheet-drag-close.directive';
import { errorText } from '../../shared/utils/error-utils';

const NEW_PERSON = '__new__';

@Component({
  selector: 'app-add-debt-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SheetDragCloseDirective,
    MatButtonModule,
    MatButtonToggleModule,
    LucideAngularModule,
    TextFieldComponent,
    SelectFieldComponent,
  ],
  template: `
    <div class="sheet">
      <div appSheetDragClose></div>
      <header class="sheet-header">
        <h2>Record a debt</h2>
        <mat-button-toggle-group
          [value]="direction()"
          (change)="direction.set($event.value)"
          hideSingleSelectionIndicator
          class="direction-toggle"
        >
          <mat-button-toggle value="they_owe">They owe you</mat-button-toggle>
          <mat-button-toggle value="i_owe">You owe</mat-button-toggle>
        </mat-button-toggle-group>
      </header>

      <app-select-field
        label="Person"
        placeholder="Pick or add"
        [options]="personOptions()"
        [value]="personId()"
        (valueChange)="personId.set($any($event))"
      />

      @if (personId() === NEW_PERSON) {
        <app-text-field
          #newPersonField
          label="New person"
          placeholder="e.g. Ahmed"
          [maxlength]="60"
          [value]="newPersonName()"
          (valueChange)="newPersonName.set($any($event) ?? '')"
        />
      }

      <app-text-field
        label="Amount"
        placeholder="0.00"
        type="number"
        inputmode="decimal"
        [min]="0"
        [step]="0.01"
        [value]="amount()"
        (valueChange)="amount.set(toNum($event))"
        (enter)="save()"
      >
        <span prefix>₹</span>
      </app-text-field>

      @if (impact() !== 'none') {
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
      }

      <app-text-field
        label="Reason (optional)"
        placeholder="e.g. Bike loan, dinner IOU"
        [maxlength]="120"
        [value]="reason()"
        (valueChange)="reason.set($any($event) ?? '')"
      />

      <app-select-field
        label="Income / Expense impact"
        placeholder="Choose impact"
        [options]="impactOptions()"
        [value]="impact()"
        (valueChange)="impact.set($any($event))"
      />

      <div class="hint">
        @if (impact() === 'none') {
          This debt will only be tracked under your owed balances and will
          <strong>not</strong> change your monthly Income, Expense, or Total Balance.
        } @else if (
          impact() === 'expense' || (impact() === 'default' && direction() === 'they_owe')
        ) {
          Will log an <strong>Expense</strong> transaction for today.
        } @else {
          Will log an <strong>Income</strong> transaction for today.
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
          {{ submitting() ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      .sheet {
        padding: 16px 20px 0px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .sheet-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      h2 {
        margin: 0;
        font-size: 16px;
        font-weight: 600;
      }
      .full {
        width: 100%;
      }
      .ft-label {
        font-size: 13px;
        font-weight: 500;
        color: var(--app-ink);
      }
      .hint {
        font-size: 12px;
        color: var(--app-ink-muted);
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
      .direction-toggle {
        transform: scale(0.9);
        transform-origin: right center;
      }
    `,
  ],
})
export class AddDebtSheetComponent {
  protected readonly NEW_PERSON = NEW_PERSON;

  private readonly ref = inject(MatBottomSheetRef<AddDebtSheetComponent>);
  private readonly debtsService = inject(DebtsService);
  private readonly peopleService = inject(PeopleService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly people = this.peopleService.people;
  readonly personOptions = computed<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = this.people().map((p) => ({
      label: p.name,
      value: p.id,
      icon: 'user',
    }));
    opts.push({ label: 'Other — add new person', value: NEW_PERSON, icon: 'plus' });
    return opts;
  });
  readonly direction = signal<DebtDirection>('they_owe');
  readonly impact = signal<DebtTransactionImpact>('default');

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

  readonly impactOptions = computed<SelectOption<DebtTransactionImpact>[]>(() => {
    const dir = this.direction();
    return [
      {
        value: 'default',
        label: dir === 'they_owe' ? 'Cash Out' : 'Cash In',
      },
      {
        value: 'none',
        label: 'Opening balance',
      },
      {
        value: dir === 'they_owe' ? 'income' : 'expense',
        label: dir === 'they_owe' ? 'Cash In' : 'Cash Out',
      },
    ];
  });

  readonly submitting = signal(false);

  readonly personId = signal<string | null>(null);
  readonly newPersonName = signal('');
  readonly amount = signal<number | null>(null);
  readonly reason = signal('');

  @ViewChild('newPersonField')
  private newPersonField?: TextFieldComponent;

  readonly canSave = computed(() => {
    const amt = this.amount();
    if (!amt || amt <= 0) return false;
    const pid = this.personId();
    if (pid === NEW_PERSON) return this.newPersonName().trim().length > 0;
    if (
      this.impact() !== 'none' &&
      this.paymentMode() === 'bank' &&
      this.bankAccountOptions().length > 0 &&
      !this.selectedBankAccountId()
    ) {
      return false;
    }
    return !!pid;
  });

  constructor() {
    effect(() => {
      if (this.personId() === NEW_PERSON) {
        queueMicrotask(() => this.newPersonField?.focus());
      }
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

  toNum(v: string | number | null): number | null {
    return typeof v === 'number' ? v : v ? Number(v) : null;
  }

  async save(): Promise<void> {
    if (!this.canSave() || this.submitting()) return;
    this.submitting.set(true);
    try {
      let personId = this.personId();
      if (personId === NEW_PERSON) {
        const created = await this.peopleService.create(this.newPersonName());
        personId = created.id;
      }

      const mode = this.paymentMode();
      const bankId = mode === 'bank' ? this.selectedBankAccountId() : null;

      await this.debtsService.create({
        person_id: personId!,
        direction: this.direction(),
        amount: Number(this.amount()),
        reason: this.reason() || null,
        impact: this.impact(),
        payment_mode: mode,
        bank_account_id: bankId,
      });
      this.snack.open('Debt saved to your ledger.', undefined, { duration: 2000 });
      this.ref.dismiss({ saved: true });
    } catch (e: unknown) {
      this.snack.open(errorText(e, 'Couldn’t save — please try again.'), 'Dismiss', {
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
