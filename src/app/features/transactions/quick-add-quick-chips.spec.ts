import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';

import { QuickAddSheetComponent } from './quick-add-sheet.component';
import { CategoriesService } from '../../core/services/categories.service';
import { TransactionsService } from '../../core/services/transactions.service';
import { BankAccountsService } from '../../core/services/bank-accounts.service';
import { AuthService } from '../../core/services/auth.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { BillScannerService } from '../../core/services/bill-scanner.service';
import { AiConsentService } from '../../core/services/ai-consent.service';
import { Category, Transaction } from '../../core/models/domain.models';

/**
 * Regression test for: adding the same transaction meaning several taps
 * (amount, category search, category, Save). The sheet now offers a Quick add
 * row built from the latest entries — one chip per category, scoped to the
 * current Expense/Income/Savings tab.
 */
describe('QuickAddSheet quick-add chips', () => {
  const baseCategories: Category[] = [
    {
      id: 'c-groceries',
      owner_id: 'u1',
      name: 'Groceries',
      kind: 'expense',
      created_at: '2026-01-01',
    },
    {
      id: 'c-food',
      owner_id: 'u1',
      name: 'Food & Dining',
      kind: 'expense',
      created_at: '2026-01-02',
    },
    { id: 'c-salary', owner_id: 'u1', name: 'Salary', kind: 'income', created_at: '2026-01-03' },
    {
      id: 'c-gold',
      owner_id: 'u1',
      name: 'Gold Reserve',
      kind: 'savings',
      created_at: '2026-01-04',
    },
  ];

  function tx(
    id: string,
    source: Transaction['source'],
    direction: Transaction['direction'],
    categoryId: string | null,
    amount: number,
  ): Transaction {
    return {
      id,
      owner_id: 'u1',
      occurred_on: '2026-11-19',
      amount,
      direction,
      category_id: categoryId,
      notes: null,
      source,
      source_ref_id: null,
      created_at: `2026-11-19T00:00:${id.slice(1)}.000Z`,
    };
  }

  /** Newest first — the order TransactionsService keeps its display list in. */
  const baseTransactions: Transaction[] = [
    tx('t1', 'manual', 'out', 'c-groceries', 450),
    tx('t2', 'voice', 'in', 'c-salary', 500),
    // Linked/system entries are not repeatable from here.
    tx('t3', 'transfer', 'out', 'c-food', 100),
    tx('t4', 'manual', 'out', null, 90),
    // Older rows for categories already offered above → deduped away.
    tx('t5', 'manual', 'out', 'c-groceries', 300),
    tx('t6', 'manual', 'in', 'c-salary', 480),
    tx('t7', 'manual', 'out', 'c-food', 200),
    // Savings only ever shows on the Savings tab.
    tx('t8', 'manual', 'out', 'c-gold', 1000),
  ];

  /** Any chainable Supabase query builder — root services issue reads on init. */
  function chainableQuery(): Record<string, jasmine.Spy> {
    const builder: Record<string, jasmine.Spy> = {};
    for (const method of [
      'select',
      'insert',
      'update',
      'delete',
      'upsert',
      'eq',
      'neq',
      'is',
      'in',
      'order',
      'limit',
      'range',
    ]) {
      builder[method] = jasmine.createSpy(method).and.callFake(() => builder);
    }
    builder['single'] = jasmine.createSpy('single').and.resolveTo({ data: null, error: null });
    builder['maybeSingle'] = jasmine
      .createSpy('maybeSingle')
      .and.resolveTo({ data: null, error: null });
    return builder;
  }

  function build(
    txList: Transaction[] = baseTransactions,
    catList: Category[] = baseCategories,
  ): QuickAddSheetComponent {
    TestBed.configureTestingModule({
      imports: [QuickAddSheetComponent],
      providers: [
        QuickAddSheetComponent,
        { provide: CategoriesService, useValue: { categories: signal(catList) } },
        { provide: TransactionsService, useValue: { transactions: signal(txList) } },
        {
          provide: BankAccountsService,
          useValue: { bankAccounts: signal([]), primaryAccount: signal(null) },
        },
        {
          provide: SupabaseService,
          useValue: {
            client: {
              from: jasmine.createSpy('from').and.callFake(() => chainableQuery()),
              rpc: jasmine.createSpy('rpc').and.resolveTo({ data: null, error: null }),
            },
          },
        },
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: signal(true),
            user: signal({ id: 'u1' }),
            refreshOnClockSkew: jasmine.createSpy('refreshOnClockSkew').and.resolveTo(false),
          },
        },
        { provide: MatBottomSheetRef, useValue: { dismiss: jasmine.createSpy('dismiss') } },
        { provide: MatSnackBar, useValue: { open: jasmine.createSpy('open') } },
        { provide: Router, useValue: { navigate: jasmine.createSpy('navigate') } },
        { provide: MatDialog, useValue: { open: jasmine.createSpy('open') } },
        { provide: BillScannerService, useValue: {} },
        {
          provide: AiConsentService,
          useValue: { granted: signal(true), grant: () => {}, deny: () => {} },
        },
      ],
    });
    return TestBed.inject(QuickAddSheetComponent);
  }

  it('offers the latest amount per repeatable category on the Expense tab', () => {
    const comp = build();

    expect(comp.quickChips().map((c) => `${c.label}:${c.amount}`)).toEqual([
      'Groceries:450',
      'Food & Dining:200',
    ]);
  });

  it('excludes linked entries, uncategorized rows and other tabs’ categories', () => {
    const comp = build();

    const ids = comp.quickChips().map((c) => c.categoryId);
    expect(ids).not.toContain('c-salary'); // income, while on Expense
    expect(ids).not.toContain('c-gold'); // savings
    expect(ids.length).toBe(2); // transfer (t3) and uncategorized (t4) dropped
  });

  it('follows the Expense/Income/Savings toggle', () => {
    const comp = build();

    comp.setTxKind('income');
    expect(comp.quickChips().map((c) => `${c.label}:${c.amount}`)).toEqual(['Salary:500']);

    comp.setTxKind('savings');
    expect(comp.quickChips().map((c) => `${c.label}:${c.amount}`)).toEqual(['Gold Reserve:1000']);
  });

  it('orders chips by usage frequency, recency breaking ties', () => {
    // Groceries holds the newest row, but Food & Dining is repeated more
    // often — the entry you repeat most should be the nearest tap.
    const usageTx = [
      tx('t1', 'manual', 'out', 'c-groceries', 450),
      tx('t2', 'manual', 'out', 'c-food', 250),
      tx('t3', 'manual', 'out', 'c-food', 200),
      tx('t4', 'manual', 'out', 'c-food', 150),
      tx('t5', 'manual', 'out', 'c-groceries', 300),
    ];

    const comp = build(usageTx, baseCategories);

    expect(comp.quickChips().map((c) => `${c.label}:${c.amount}`)).toEqual([
      'Food & Dining:250',
      'Groceries:450',
    ]);
  });

  it('caps the row at two chips, letting the most-used categories win', () => {
    const manyCategories: Category[] = Array.from({ length: 9 }, (_, i) => ({
      id: `c-${i}`,
      owner_id: 'u1',
      name: `Category ${i}`,
      kind: 'expense' as const,
      created_at: '2026-01-05',
    }));
    const manyTx = manyCategories.map((c, i) => tx(`m${i}`, 'manual', 'out', c.id, 100 + i));
    // c-8 is the oldest category here, so recency alone would drop it — its
    // second use must lift it into the two.
    manyTx.push(tx('m9', 'manual', 'out', 'c-8', 999));

    const comp = build(manyTx, [...baseCategories, ...manyCategories]);

    expect(comp.quickChips().length).toBe(2);
    expect(comp.quickChips().map((c) => c.categoryId)).toContain('c-8');
  });

  it('fills amount and category on tap, leaving notes and payment mode alone', () => {
    const comp = build();
    comp.notes.set('keep me');
    comp.paymentMode.set('cash');
    comp.amount.set(null);
    comp.newCategoryName.set('Half-typed');
    comp.categoryFilter.set('groc');

    const chip = comp.quickChips()[0];
    comp.applyQuickChip(chip);

    expect(comp.amount()).toBe(450);
    expect(comp.selectedCategoryId()).toBe('c-groceries');
    expect(comp.newCategoryName()).toBe('');
    expect(comp.categoryFilter()).toBe('');
    expect(comp.notes()).toBe('keep me');
    expect(comp.paymentMode()).toBe('cash');
    expect(comp.isChipActive(chip)).toBeTrue();
    expect(comp.canSave()).toBeTrue();
  });

  it('keeps the Cancel/Save row sticky so it never scrolls out of the sheet', () => {
    const def = (QuickAddSheetComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp;
    const actionsCss = def.styles
      .join('\n')
      .replace(/\s+/g, ' ')
      .match(/\.actions[^{]*\{[^}]*\}/)?.[0];

    expect(actionsCss).toBeTruthy();
    expect(actionsCss).toContain('position: sticky');
    expect(actionsCss).toContain('bottom: 0');
    expect(actionsCss).toContain('background: var(--app-surface)');
    expect(actionsCss).toContain('border-top: 1px solid var(--app-hairline)');
  });

  it('fits two chips on a phone-width row without any horizontal scroll', () => {
    const def = (QuickAddSheetComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp;
    // Strip the emulated-encapsulation attribute so the compiled rules match
    // plain elements created below.
    const css = def.styles.join('\n').replace(/\[_ngcontent-%COMP%\]/g, '');

    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    // Narrowest layout the sheet lives in: a 360px phone minus the sheet's
    // 20px side padding on each edge.
    const row = document.createElement('div');
    row.className = 'quick-chip-row';
    row.style.width = '320px';
    for (const label of ['Household Groceries & Daily Needs', 'Dining Out & Food Delivery']) {
      const chip = document.createElement('button');
      chip.className = 'quick-chip';
      chip.innerHTML =
        '<span class="quick-chip-amount">₹12,345.00</span>' +
        `<span class="quick-chip-label">${label}</span>`;
      row.appendChild(chip);
    }
    document.body.appendChild(row);

    try {
      expect(row.childElementCount).toBe(2);
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);

      // The amount must stay fully readable — only the label may ellipsize.
      const amount = row.querySelector('.quick-chip-amount') as HTMLElement;
      const chip = amount.closest('.quick-chip') as HTMLElement;
      expect(amount.scrollWidth).toBeLessThanOrEqual(amount.clientWidth);
      expect(amount.getBoundingClientRect().right).toBeLessThanOrEqual(
        chip.getBoundingClientRect().right,
      );
    } finally {
      row.remove();
      style.remove();
    }
  });
});
