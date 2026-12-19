import { TestBed } from '@angular/core/testing';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';

import { VoicePreviewComponent, VoicePreviewData } from './voice-preview.component';
import { VoiceEntry } from '@core/ai/voice-expense-parser.service';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { Category } from '@core/models/domain.models';

/**
 * Regression test for: voice preview mapping amount + direction but leaving
 * Category blank. The select is keyed by category *name* while the lookup
 * compared against id-keyed options (and parser suggestions were dropped on
 * anything but an exact match), so a mapped category still rendered blank.
 */
describe('VoicePreviewComponent category mapping', () => {
  const categories: Category[] = [
    { id: 'c1', owner_id: 'u1', name: 'Food & Dining', kind: 'expense', created_at: '2026-01-01' },
    { id: 'c2', owner_id: 'u1', name: 'Groceries', kind: 'expense', created_at: '2026-01-02' },
  ];

  function build(entries: VoiceEntry[], text = 'add expense 200 for food'): VoicePreviewComponent {
    const data: VoicePreviewData = { rawText: text, entries, categories };
    TestBed.configureTestingModule({
      providers: [
        { provide: MatBottomSheetRef, useValue: { dismiss: () => undefined } },
        { provide: MAT_BOTTOM_SHEET_DATA, useValue: data },
        {
          provide: BankAccountsService,
          useValue: { bankAccounts: () => [], primaryAccount: () => null },
        },
      ],
    });
    return TestBed.runInInjectionContext(() => new VoicePreviewComponent());
  }

  it('selects the category the model matched', () => {
    const comp = build([{ amount: 200, direction: 'out', category: 'Food & Dining', notes: null }]);

    expect(comp.selectedCategory(0)).toBe('Food & Dining');
    expect(comp.categoryOptions().find((o) => o.value === 'Food & Dining')?.label).toBe(
      'Food & Dining',
    );
  });

  it('resolves a loosely spoken label to the configured category', () => {
    const comp = build([{ amount: 200, direction: 'out', category: 'food', notes: null }]);

    expect(comp.selectedCategory(0)).toBe('Food & Dining');
    expect(comp.entries()[0].category).toBe('Food & Dining');
  });

  it('keeps an unmatched suggestion visible as a "+ new" option instead of blank', () => {
    const comp = build([{ amount: 200, direction: 'out', category: 'Pet Supplies', notes: null }]);

    const opt = comp.categoryOptions().find((o) => o.value === 'Pet Supplies');
    expect(opt?.label).toBe('+ Pet Supplies');
    expect(comp.selectedCategory(0)).toBe('Pet Supplies');
  });

  it('shows no selection when nothing was suggested', () => {
    const comp = build([{ amount: 200, direction: 'out', category: null, notes: null }]);

    expect(comp.selectedCategory(0)).toBeNull();
  });

  it('stores the chosen category name so saving matches the existing one', () => {
    const comp = build([{ amount: 200, direction: 'out', category: null, notes: null }]);

    comp.setCategory(0, 'Groceries');

    expect(comp.entries()[0].category).toBe('Groceries');
    expect(comp.selectedCategory(0)).toBe('Groceries');
  });
});

/**
 * Regression test for: voice entries always saving as cash, with no way to
 * pick the bank account. The preview now offers the quick-add sheet's Payment
 * Mode control and stamps the choice onto every entry it returns.
 */
describe('VoicePreviewComponent payment mode', () => {
  const categories: Category[] = [
    { id: 'c1', owner_id: 'u1', name: 'Food & Dining', kind: 'expense', created_at: '2026-01-01' },
  ];

  function buildWithAccounts(
    accounts: { id: string; bank_name: string; account_name: string; is_primary: boolean }[],
  ): { comp: VoicePreviewComponent; closed: () => VoiceEntry[] | null | undefined } {
    const data: VoicePreviewData = {
      rawText: 'spent 200 on food',
      entries: [{ amount: 200, direction: 'out', category: 'Food & Dining', notes: null }],
      categories,
    };
    let closed: VoiceEntry[] | null | undefined;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MatBottomSheetRef,
          useValue: { dismiss: (v: VoiceEntry[] | null) => (closed = v) },
        },
        { provide: MAT_BOTTOM_SHEET_DATA, useValue: data },
        {
          provide: BankAccountsService,
          useValue: {
            bankAccounts: () => accounts,
            primaryAccount: () => accounts.find((a) => a.is_primary) ?? null,
          },
        },
      ],
    });
    return {
      comp: TestBed.runInInjectionContext(() => new VoicePreviewComponent()),
      closed: () => closed,
    };
  }

  const accounts = [
    { id: 'b1', bank_name: 'HDFC', account_name: 'Savings', is_primary: true },
    { id: 'b2', bank_name: 'ICICI', account_name: 'Credit Card', is_primary: false },
  ];

  it('defaults to the primary bank account and stamps it on saved entries', async () => {
    const { comp, closed } = buildWithAccounts(accounts);

    expect(comp.paymentMode()).toBe('bank');
    expect(comp.bankAccountOptions().length).toBe(2);

    comp.setPaymentMode('bank');
    expect(comp.selectedBankAccountId()).toBe('b1');

    await comp.confirm();

    const saved = closed() ?? [];
    expect(saved.length).toBe(1);
    expect(saved[0].payment_mode).toBe('bank');
    expect(saved[0].bank_account_id).toBe('b1');
  });

  it('saves as cash with no bank account when cash is chosen', async () => {
    const { comp, closed } = buildWithAccounts(accounts);

    comp.setPaymentMode('cash');

    await comp.confirm();

    const saved = closed() ?? [];
    expect(saved[0].payment_mode).toBe('cash');
    expect(saved[0].bank_account_id).toBeNull();
  });

  it('blocks saving while bank mode has no account picked', async () => {
    const { comp, closed } = buildWithAccounts(accounts);

    comp.setPaymentMode('bank');
    comp.selectedBankAccountId.set(null);

    expect(comp.valid()).toBe(false);

    await comp.confirm();

    expect(closed()).toBeUndefined();
  });
});
