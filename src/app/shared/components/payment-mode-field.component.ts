import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
} from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';

import { PaymentMode } from '../../core/models/domain.models';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { SelectFieldComponent, SelectOption } from './select-field.component';

/**
 * Shared Cash ↔ Bank payment-mode row used across all transaction, debt,
 * wallet, money-held, subscription, and voice-preview overlays.
 *
 * Tap the left segment to flip Cash ↔ Bank; the right half picks the bank
 * account (or offers an "Add" shortcut when no accounts exist yet).
 */
@Component({
  selector: 'app-payment-mode-field',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule, SelectFieldComponent],
  template: `
    <div class="field-group">
      @if (label()) {
        <div class="ft-label">{{ label() }}</div>
      }
      <div class="pay-row" role="group" [attr.aria-label]="label() || 'Payment mode'">
        <button
          type="button"
          class="pay-mode"
          (click)="toggleMode()"
          [attr.aria-label]="modeToggleAria()"
        >
          <lucide-icon
            class="pay-mode-icon"
            [name]="mode() === 'bank' ? 'landmark' : 'wallet'"
            aria-hidden="true"
          />
          <span>{{ mode() === 'bank' ? 'Bank' : 'Cash' }}</span>
        </button>

        <div class="pay-detail">
          @if (mode() === 'bank') {
            @if (accountOptions().length > 0) {
              <app-select-field
                class="pay-select"
                [placeholder]="placeholder()"
                [options]="accountOptions()"
                [value]="bankAccountId()"
                [invalid]="invalid()"
                (valueChange)="bankAccountId.set($any($event))"
              />
            } @else {
              <button type="button" class="pay-empty" (click)="addAccount.emit()">
                <span>No accounts yet</span>
                <span class="pay-empty-cta">Add</span>
              </button>
            }
          } @else {
            <span class="pay-static">{{ cashLabel() }}</span>
          }
        </div>
      </div>
    </div>
  `,
})
export class PaymentModeFieldComponent {
  private readonly bankAccountsService = inject(BankAccountsService);

  readonly label = input('Payment Mode');
  readonly placeholder = input('Select account');
  readonly cashLabel = input('Paid as cash');
  readonly invalid = input(false);
  /** When true, defaults to primary bank account if accounts exist and user hasn't picked cash. */
  readonly autoSelectPrimary = input(true);

  readonly mode = model<PaymentMode>('cash');
  readonly bankAccountId = model<string | null>(null);
  readonly addAccount = output<void>();

  private userExplicitlySetCash = false;

  readonly accountOptions = computed<SelectOption<string>[]>(() =>
    this.bankAccountsService.bankAccounts().map((acc) => ({
      value: acc.id,
      label: acc.is_primary
        ? `${acc.bank_name} (${acc.account_name}) ★`
        : `${acc.bank_name} (${acc.account_name})`,
      icon: acc.card_type === 'credit' ? 'credit-card' : 'landmark',
    })),
  );

  readonly modeToggleAria = computed(() =>
    this.mode() === 'bank'
      ? 'Payment mode: bank account. Tap to switch to cash.'
      : 'Payment mode: cash. Tap to switch to a bank account.',
  );

  constructor() {
    effect(() => {
      if (!this.autoSelectPrimary()) return;
      const primary = this.bankAccountsService.primaryAccount();
      const accounts = this.bankAccountsService.bankAccounts();
      if (primary && !this.bankAccountId()) {
        this.bankAccountId.set(primary.id);
      }
      if (accounts.length > 0 && this.mode() === 'cash' && !this.userExplicitlySetCash) {
        this.mode.set('bank');
        if (primary) {
          this.bankAccountId.set(primary.id);
        }
      }
    });
  }

  toggleMode(): void {
    const next: PaymentMode = this.mode() === 'bank' ? 'cash' : 'bank';
    this.userExplicitlySetCash = next === 'cash';
    this.mode.set(next);
    if (next === 'bank' && !this.bankAccountId()) {
      const primary = this.bankAccountsService.primaryAccount();
      if (primary) {
        this.bankAccountId.set(primary.id);
      }
    }
  }
}
