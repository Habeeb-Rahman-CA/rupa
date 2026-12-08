import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DashboardPage } from './dashboard.page';
import { TransactionsService } from '../../core/services/transactions.service';
import { CategoriesService } from '../../core/services/categories.service';
import { DebtsService } from '../../core/services/debts.service';
import { AuthService } from '../../core/services/auth.service';
import { MatBottomSheet } from '@angular/material/bottom-sheet';

describe('DashboardPage periodStats', () => {
  let page: DashboardPage;
  let mockTxService: Partial<TransactionsService>;
  let mockCategoriesService: Partial<CategoriesService>;

  const createPage = (txs: any[], cats: any[], range: 'week' | 'month' | 'year' = 'month') => {
    mockTxService = {
      transactions: signal(txs),
      // Aggregates read the unpaginated stats dataset.
      statsTransactions: signal(txs),
      openingBalance: signal(null),
    } as unknown as Partial<TransactionsService>;

    mockCategoriesService = {
      categories: signal(cats),
    } as unknown as Partial<CategoriesService>;

    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        // The component class itself must be provided for TestBed.inject —
        // imports only makes it usable from templates.
        DashboardPage,
        { provide: TransactionsService, useValue: mockTxService },
        { provide: CategoriesService, useValue: mockCategoriesService },
        { provide: DebtsService, useValue: { theyOweYouTotal: signal(0), youOweTotal: signal(0) } },
        { provide: MatBottomSheet, useValue: { open: () => {} } },
        {
          provide: AuthService,
          useValue: { user: signal({ id: 'u1' }), isAuthenticated: signal(true) },
        },
      ],
    });

    page = TestBed.inject(DashboardPage);
    (page as any).range.set(range);
    return page;
  };

  describe('savings direction handling', () => {
    // Freeze time so the fixed transaction dates below stay meaningful —
    // without this the suite silently drifts out of range every month
    // rollover (the author's unused new Date('2026-11-16') below shows
    // the intent).
    beforeEach(() => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date('2026-11-16'));
    });

    afterEach(() => {
      jasmine.clock().uninstall();
    });

    it('treats savings outflows as positive savings and inflows as reductions', () => {
      const page = createPage(
        [
          {
            amount: 100,
            direction: 'out',
            category_id: 'savings-1',
            occurred_on: '2026-11-10',
            source: 'manual',
            notes: null,
          },
          {
            amount: 30,
            direction: 'in',
            category_id: 'savings-1',
            occurred_on: '2026-11-15',
            source: 'manual',
            notes: null,
          },
        ],
        [{ id: 'savings-1', kind: 'savings', name: 'Savings', owner_id: 'u1' }],
        'month',
      );

      expect(page.periodStats().saved).toBe(70);
      expect(page.periodStats().spent).toBe(0);
      expect(page.periodStats().received).toBe(0);
    });

    it('excludes transfer and wallet_recharge sources from totals', () => {
      const page = createPage(
        [
          {
            amount: 100,
            direction: 'out',
            category_id: 'cat-1',
            occurred_on: '2026-11-10',
            source: 'transfer',
            notes: null,
          },
          {
            amount: 50,
            direction: 'out',
            category_id: 'cat-1',
            occurred_on: '2026-11-10',
            source: 'manual',
            notes: null,
          },
        ],
        [{ id: 'cat-1', kind: 'expense', name: 'Food', owner_id: 'u1' }],
        'month',
      );

      expect(page.periodStats().spent).toBe(50);
    });

    it('current month fallback scans last 30 days when current month is empty', () => {
      // December has no transactions, so the November expense is only
      // reachable through the last-30-days fallback window.
      jasmine.clock().mockDate(new Date('2026-12-04'));
      const page = createPage(
        [
          {
            amount: 50,
            direction: 'out',
            category_id: 'cat-1',
            occurred_on: '2026-11-05',
            source: 'manual',
            notes: null,
          },
        ],
        [{ id: 'cat-1', kind: 'expense', name: 'Food', owner_id: 'u1' }],
        'month',
      );

      expect(page.periodStats().rangeUsed).toBe('last30');
      expect(page.periodStats().spent).toBe(50);
    });
  });

  describe('opening balance exclusion', () => {
    /** Today's date as the `occurred_on` ISO string, so tests never go stale. */
    const todayIso = () => {
      const now = new Date();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      return `${now.getFullYear()}-${mm}-${dd}`;
    };

    it('keeps the opening balance out of received like the monthly aggregate', () => {
      const page = createPage(
        [
          {
            amount: 10000,
            direction: 'in',
            category_id: null,
            occurred_on: todayIso(),
            source: 'opening',
            notes: 'Opening balance',
          },
          {
            amount: 2000,
            direction: 'in',
            category_id: 'cat-1',
            occurred_on: todayIso(),
            source: 'manual',
            notes: null,
          },
        ],
        [{ id: 'cat-1', kind: 'income', name: 'Salary', owner_id: 'u1' }],
        'month',
      );

      // Only the salary is income; the opening balance is a starting
      // position, not money earned this period.
      expect(page.periodStats().received).toBe(2000);
    });

    it('keeps the opening balance out of the last-30-days fallback too', () => {
      const page = createPage(
        [
          {
            amount: 10000,
            direction: 'in',
            category_id: null,
            occurred_on: todayIso(),
            source: 'opening',
            notes: null,
          },
        ],
        [],
        'month',
      );

      // An opening-only month counts as empty, so the fallback window runs —
      // and it must not surface the opening balance as income either.
      expect(page.periodStats().rangeUsed).toBe('last30');
      expect(page.periodStats().received).toBe(0);
    });
  });
});
