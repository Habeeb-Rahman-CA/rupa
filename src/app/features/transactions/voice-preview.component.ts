import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatButtonModule } from '@angular/material/button';
import { LucideAngularModule } from 'lucide-angular';

import { AppSpinnerComponent } from '@shared/ui/app-spinner.component';
import { AppNoticeComponent } from '@shared/ui/app-notice.component';
import { IconActionButtonComponent } from '@shared/ui/icon-action-button.component';
import { OverlayShellComponent } from '@shared/overlays/overlay-shell.component';

import { TextFieldComponent } from '@shared/forms/text-field.component';
import { SelectFieldComponent, SelectOption } from '@shared/forms/select-field.component';
import { SignedMoneyPipe } from '@shared/pipes/signed-money.pipe';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { Category, PaymentMode } from '@core/models/domain.models';
import { VoiceEntry } from '@core/ai/voice-expense-parser.service';
import { matchCategoryName } from '@shared/utils/category-utils';

export interface VoicePreviewData {
  rawText: string;
  entries: VoiceEntry[];
  categories: Category[];
  /**
   * Optional escape hatch to the Bank Accounts screen. Supplied by the caller
   * (the quick-add sheet) because only it owns the sheet dismissal + router
   * navigation — the dialog itself stays free of Router/overlay concerns.
   */
  onAddBankAccount?: () => void;
}

/**
 * Bottom sheet for reviewing parsed voice entries before saving.
 */
@Component({
  selector: 'app-voice-preview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    AppSpinnerComponent,
    AppNoticeComponent,
    IconActionButtonComponent,
    OverlayShellComponent,
    FormsModule,
    LucideAngularModule,
    TextFieldComponent,
    SelectFieldComponent,
    SignedMoneyPipe,
  ],
  template: `
    <app-overlay-shell
      mode="sheet"
      title="Voice entries"
      subtitle="Review each entry before saving"
      maxWidth="520px"
      [customFooter]="true"
    >
      @if (rawText()) {
        <div class="vp-transcript">
          <lucide-icon name="mic" class="vp-transcript-icon" aria-hidden="true" />
          <p class="vp-transcript-text">{{ rawText() }}</p>
        </div>
      }

      @if (error(); as err) {
        <app-notice type="error" icon="alert-circle" [message]="err" />
      }

      <!-- Payment details apply to every entry being saved — the same
             single Cash / Bank row the quick-add sheet and the pay-debt
             dialog use, so the flow reads identically everywhere. -->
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

      <div class="entries-block">
        <div class="entries-head">
          <span class="micro-label">Entries</span>
          <span class="entries-total">
            {{ selectedEntries().size }} of {{ entries().length }} selected •
            {{ totalOut() | signedMoney: 'out' }} spent • {{ totalIn() | signedMoney: 'in' }} income
          </span>
        </div>

        @if (entries().length === 0) {
          <p class="empty-hint">No entries parsed yet. Try speaking again.</p>
        }

        @for (entry of entries(); track entryIdx(entry, $index); let i = $index) {
          <div class="entry-card">
            <div class="entry-head">
              <input
                type="checkbox"
                [checked]="selectedEntries().has(i)"
                (change)="toggleEntry(i)"
                [attr.aria-label]="'Include entry ' + (i + 1)"
              />
              <span class="micro-label">Entry {{ i + 1 }}</span>
              <app-icon-action
                icon="trash-2"
                tone="danger"
                tooltip="Remove entry"
                [ariaLabel]="'Remove entry ' + (i + 1)"
                (clicked)="removeEntry(i)"
              />
            </div>

            <div class="vp-fields">
              <div class="vp-amount-type-row">
                <app-text-field
                  label="Amount"
                  type="number"
                  inputmode="decimal"
                  [min]="0"
                  [step]="0.01"
                  [value]="entryAmount(i)"
                  (valueChange)="setAmount(i, $event)"
                  ><span prefix>₹</span></app-text-field
                >

                <div class="field-group">
                  <span class="ft-label">Type</span>
                  <button
                    type="button"
                    class="vp-type-btn"
                    [class.is-income]="selectedDirection(i) === 'in'"
                    [class.is-expense]="selectedDirection(i) !== 'in'"
                    (click)="toggleDirection(i)"
                    [attr.aria-label]="
                      selectedDirection(i) === 'in'
                        ? 'Type: Income. Tap to switch to Expense.'
                        : 'Type: Expense. Tap to switch to Income.'
                    "
                    title="Tap to switch between Expense and Income"
                  >
                    <lucide-icon
                      [name]="selectedDirection(i) === 'in' ? 'plus' : 'minus'"
                      class="vp-type-icon"
                      aria-hidden="true"
                    />
                    <span class="vp-type-label">{{
                      selectedDirection(i) === 'in' ? 'In' : 'Ex'
                    }}</span>
                    <lucide-icon name="refresh-cw" class="vp-type-hint" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <app-select-field
                label="Category"
                [options]="categoryOptions()"
                [value]="selectedCategory(i)"
                (valueChange)="setCategory(i, $event)"
              />

              <app-text-field
                label="Note (optional)"
                placeholder="e.g. Rashif bill share"
                [value]="entry.notes ?? ''"
                (valueChange)="setNotes(i, $event)"
              />
            </div>
          </div>
        }

        <button type="button" class="add-entry-btn" (click)="addEntry()">
          <lucide-icon name="plus" />
          <span>Add entry</span>
        </button>
      </div>
      <ng-container overlay-actions>
        <button mat-button type="button" class="cancel-btn" (click)="close()">Cancel</button>
        <button
          mat-flat-button
          color="primary"
          type="button"
          [disabled]="busy() || selectedEntries().size === 0 || !valid()"
          (click)="confirm()"
        >
          @if (busy()) {
            <app-spinner size="button" />
          } @else {
            <lucide-icon name="check" />
          }
          <span
            >Add {{ selectedEntries().size }} entr{{
              selectedEntries().size === 1 ? 'y' : 'ies'
            }}</span
          >
        </button>
      </ng-container>
    </app-overlay-shell>
  `,
  styles: [
    `
      .vp-transcript {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 10px 12px;
        border-radius: var(--app-radius-sm);
        background: var(--app-input-bg);
        color: var(--app-ink-muted);
      }
      .vp-transcript-icon {
        width: 14px;
        height: 14px;
        margin-top: 2px;
        flex: 0 0 auto;
        color: var(--app-ink-subtle);
      }
      .vp-transcript-text {
        margin: 0;
        font-size: 13px;
        line-height: 1.45;
        color: var(--app-ink);
        word-break: break-word;
      }
      /* Entries list — one card per parsed row; fields align on the same
         global 2-column grid every other form dialog uses. */
      .entries-block {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .entries-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 4px 8px;
      }
      .entries-total {
        color: var(--app-ink-muted);
        font-size: 11.5px;
        font-weight: 500;
      }
      .entry-card {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 12px;
        border: 1px solid var(--app-hairline);
        border-radius: var(--app-radius-md);
        background: var(--app-surface);
      }
      .entry-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 28px;
      }
      .entry-head input[type='checkbox'] {
        width: 18px;
        height: 18px;
        flex: 0 0 auto;
        accent-color: var(--app-accent);
        margin: 0;
      }
      .remove-btn {
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        flex: 0 0 auto;
        border: none;
        background: transparent;
        color: var(--app-ink-muted);
        cursor: pointer;
        border-radius: 8px;
        transition:
          background 0.15s ease,
          color 0.15s ease;
      }
      .remove-btn:hover {
        background: var(--app-negative-soft);
        color: var(--app-negative);
      }
      .remove-btn lucide-icon {
        width: 15px;
        height: 15px;
      }
      .vp-fields {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .vp-amount-type-row {
        display: grid;
        grid-template-columns: minmax(0, 68fr) minmax(0, 32fr);
        gap: 10px;
        align-items: end;
      }
      .vp-type-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        width: 100%;
        height: 48px;
        padding: 0 10px;
        border: 1px solid var(--app-hairline);
        border-radius: 14px;
        background: var(--app-input-bg);
        color: var(--app-ink);
        font: inherit;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          border-color 140ms ease,
          color 140ms ease,
          transform 120ms ease;
      }
      .vp-type-btn.is-expense {
        background: var(--app-negative-soft);
        border-color: color-mix(in srgb, var(--app-negative) 28%, transparent);
        color: var(--app-negative);
      }
      .vp-type-btn.is-income {
        background: var(--app-positive-soft);
        border-color: color-mix(in srgb, var(--app-positive) 28%, transparent);
        color: var(--app-positive);
      }
      .vp-type-btn:active {
        transform: scale(0.97);
      }
      .vp-type-btn:focus-visible {
        outline: 2px solid var(--app-accent);
        outline-offset: 2px;
      }
      .vp-type-icon {
        width: 14px;
        height: 14px;
        flex: 0 0 auto;
      }
      .vp-type-label {
        letter-spacing: 0.01em;
      }
      .vp-type-hint {
        width: 12px;
        height: 12px;
        opacity: 0.65;
        flex: 0 0 auto;
      }
      .empty-hint {
        margin: 0;
        color: var(--app-ink-muted);
        font-size: 12.5px;
        text-align: center;
      }
      .add-entry-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        width: 100%;
        padding: 11px 14px;
        border: 1px solid var(--app-hairline);
        border-radius: var(--app-radius-sm);
        background: var(--app-surface);
        color: var(--app-accent);
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition:
          background 0.15s ease,
          border-color 0.15s ease;
      }
      .add-entry-btn:hover {
        background: var(--app-accent-soft);
        border-color: var(--app-accent);
      }
      .add-entry-btn lucide-icon {
        width: 15px;
        height: 15px;
      }

      /* Finger-sized targets on touch devices (the PWA case). */
      @media (pointer: coarse) {
        .remove-btn {
          width: 40px;
          height: 40px;
        }
        .add-entry-btn {
          min-height: 46px;
        }
      }
    `,
  ],
})
export class VoicePreviewComponent {
  readonly ref =
    inject<MatBottomSheetRef<VoicePreviewComponent, VoiceEntry[] | null>>(MatBottomSheetRef);
  readonly data = inject<VoicePreviewData>(MAT_BOTTOM_SHEET_DATA);

  private readonly bankAccountsService = inject(BankAccountsService);

  readonly rawText = signal(this.data.rawText);
  // Parsed entries carry a category *name* (or null). Resolve it once here the
  // way the bill scanner matches a suggestion: exact, then whole-word against
  // the user's categories — so a spoken "food" lands on "Food & Dining" and
  // the select below shows a selection instead of staying blank.
  readonly entries = signal<VoiceEntry[]>(this.normalizeCategories(this.data.entries));
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** Indices of entries the user has chosen to save. Starts with all selected. */
  readonly selectedEntries = signal(new Set<number>(this.data.entries.map((_, i) => i)));

  /**
   * Payment details cover the whole batch — one account for the spoken
   * entries — and follow the quick-add sheet's defaults: bank by default with
   * the primary account pre-selected, switchable to cash.
   */
  readonly paymentMode = signal<PaymentMode>('bank');
  readonly selectedBankAccountId = signal<string | null>(null);

  readonly bankAccountOptions = computed<SelectOption[]>(() =>
    this.bankAccountsService.bankAccounts().map((acc) => ({
      value: acc.id,
      label: acc.is_primary
        ? `${acc.bank_name} (${acc.account_name}) ★`
        : `${acc.bank_name} (${acc.account_name})`,
      icon: 'landmark',
    })),
  );

  constructor() {
    effect(() => {
      const primary = this.bankAccountsService.primaryAccount();
      // Default to the primary account only until the user picks one.
      if (primary && !this.selectedBankAccountId()) {
        this.selectedBankAccountId.set(primary.id);
      }
    });
  }

  setPaymentMode(mode: PaymentMode): void {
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

  /** Hands off to the caller's account screen (it owns sheet + navigation). */
  openBankAccounts(): void {
    this.ref.dismiss(null);
    this.data.onAddBankAccount?.();
  }

  /**
   * Options are keyed by category *name* — the same identity VoiceEntry uses
   * (and the same one saveVoiceEntries matches on). Suggestions that match no
   * existing category are appended as "+ name" so the row still shows what the
   * model heard instead of a blank select; confirming creates them, exactly
   * like the bill scanner's "+ New category" pre-fill.
   */
  readonly categoryOptions = computed<SelectOption[]>(() => {
    const known = this.data.categories.map((c) => ({
      value: c.name,
      label: c.name,
      icon: 'tag',
    }));
    const knownKeys = new Set(known.map((o) => o.value.toLowerCase()));

    const unmatched: string[] = [];
    for (const entry of this.entries()) {
      const name = entry.category?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (!knownKeys.has(key) && !unmatched.some((u) => u.toLowerCase() === key)) {
        unmatched.push(name);
      }
    }

    return [
      { value: '', label: 'Uncategorized', icon: 'tag' },
      ...known,
      ...unmatched.map((name) => ({ value: name, label: `+ ${name}`, icon: 'tag' })),
    ];
  });

  entryIdx = (_entry: VoiceEntry, index: number) => index;

  entryAmount(index: number): string {
    return String(this.entries()[index]?.amount ?? '');
  }

  setAmount(index: number, value: string | number | null): void {
    const entries = this.entries();
    const parsed = value != null ? Number(String(value).replace(/[^0-9.]/g, '')) : null;
    entries[index] = {
      ...entries[index],
      amount: parsed ?? entries[index].amount,
    };
    this.entries.set([...entries]);
  }

  setDirection(index: number, value: string | null): void {
    const entries = this.entries();
    entries[index] = { ...entries[index], direction: value === 'in' ? 'in' : 'out' };
    this.entries.set([...entries]);
  }

  toggleDirection(index: number): void {
    const next = this.selectedDirection(index) === 'in' ? 'out' : 'in';
    this.setDirection(index, next);
  }

  selectedDirection(index: number): 'in' | 'out' | null {
    return this.entries()[index]?.direction ?? null;
  }

  selectedCategory(index: number): string | null {
    const entry = this.entries()[index];
    const name = entry?.category?.trim();
    if (!name) return null;
    // The select matches on option *value* (now the category name), so return
    // that canonical value rather than a label — this lookup used to compare a
    // name against id-keyed options and always fell through, which is why a
    // mapped category still rendered as blank.
    const opt = this.categoryOptions().find(
      (o) => o.value !== '' && o.value.toLowerCase() === name.toLowerCase(),
    );
    return opt ? opt.value : name;
  }

  /** Exact-then-whole-word resolution of every entry's suggested category. */
  private normalizeCategories(entries: VoiceEntry[]): VoiceEntry[] {
    return entries.map((entry) => ({
      ...entry,
      category: this.resolveCategory(entry.category),
    }));
  }

  private resolveCategory(suggested: string | null): string | null {
    const name = suggested?.trim();
    if (!name) return null;
    // Unmatched suggestions are kept verbatim so they show up as a "+ name"
    // option; saving then creates them, like the bill scanner's new-category
    // pre-fill.
    return matchCategoryName(name, this.data.categories) ?? name;
  }

  setCategory(index: number, value: string | null): void {
    const entries = this.entries();
    entries[index] = { ...entries[index], category: value || null };
    this.entries.set([...entries]);
  }

  setNotes(index: number, value: string | number | null): void {
    const entries = this.entries();
    const str = value == null ? null : String(value).trim();
    entries[index] = { ...entries[index], notes: str || null };
    this.entries.set([...entries]);
  }

  addEntry(): void {
    this.entries.set([
      ...this.entries(),
      { amount: 0, direction: 'out', category: null, notes: null },
    ]);
  }

  removeEntry(index: number): void {
    const entries = this.entries();
    entries.splice(index, 1);
    this.entries.set([...entries]);
    // Rebuild selection set with indices shifted down after removal.
    const next = new Set<number>();
    for (const idx of this.selectedEntries()) {
      if (idx < index) next.add(idx);
      else if (idx > index) next.add(idx - 1);
    }
    this.selectedEntries.set(next);
  }

  toggleEntry(index: number): void {
    this.selectedEntries.update((sel) => {
      const next = new Set(sel);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  readonly totalOut = computed(() =>
    this.entries().reduce((sum, e) => (e.direction === 'out' ? sum + e.amount : sum), 0),
  );
  readonly totalIn = computed(() =>
    this.entries().reduce((sum, e) => (e.direction === 'in' ? sum + e.amount : sum), 0),
  );

  readonly valid = computed(() => {
    const sel = this.selectedEntries();
    if (sel.size === 0 || ![...sel].every((i) => this.entries()[i]?.amount > 0)) return false;
    // Bank mode needs an account to debit, but only when accounts exist —
    // with none on file the save falls back to cash, exactly like quick-add.
    return !(
      this.paymentMode() === 'bank' &&
      this.bankAccountOptions().length > 0 &&
      !this.selectedBankAccountId()
    );
  });

  close(): void {
    this.ref.dismiss(null);
  }

  async confirm(): Promise<void> {
    if (this.busy() || !this.valid()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const selected = this.selectedEntries();
      const paymentMode = this.paymentMode();
      const bankAccountId = paymentMode === 'bank' ? this.selectedBankAccountId() : null;
      const entries = this.entries()
        .filter((_, i) => selected.has(i))
        .filter((e) => e.amount > 0)
        // Stamp the batch's payment details so saving debits the chosen card
        // instead of defaulting every voice entry to cash.
        .map((e) => ({ ...e, payment_mode: paymentMode, bank_account_id: bankAccountId }));
      if (entries.length === 0) {
        this.error.set('Select at least one valid entry with an amount greater than zero.');
        return;
      }
      this.ref.dismiss(entries);
    } finally {
      this.busy.set(false);
    }
  }
}
