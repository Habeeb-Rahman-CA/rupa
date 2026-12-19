import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { AiFinancialContextService, FinancialSnapshot } from './ai-financial-context.service';
import { AuthService } from '@core/platform/auth.service';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { BudgetsService } from '@core/data/budgets.service';
import { CategoriesService } from '@core/data/categories.service';
import { DebtsService } from '@core/data/debts.service';
import { InterestService } from '@core/data/interest.service';
import { MoneyHeldService } from '@core/data/money-held.service';
import { PeopleService } from '@core/data/people.service';
import { SubscriptionsService } from '@core/data/subscriptions.service';
import { TransactionsService } from '@core/data/transactions.service';
import { TransfersService } from '@core/data/transfers.service';
import { WalletsService } from '@core/data/wallets.service';
import {
  Budget,
  Category,
  CategoryKind,
  Debt,
  StatsTransaction,
  Subscription,
  Wallet,
} from '@core/models/domain.models';
import { todayIso } from '@shared/utils/budget-utils';
import { toIsoDate } from '@shared/utils/date-utils';

const OWNER = 'owner-1';

/** Stats rows may carry an owner_id in fixtures (to prove the scoping filter). */
type OwnedStats = StatsTransaction & { owner_id?: string };

interface Harness {
  service: AiFinancialContextService;
  refreshCalls: { transactions: number };
}

/** `day`-th of the month `monthsAgo` months back (local date, ISO). */
function monthDate(monthsAgo: number, day = 10): string {
  const now = new Date();
  return toIsoDate(new Date(now.getFullYear(), now.getMonth() - monthsAgo, day));
}

function tx(
  partial: Partial<OwnedStats> & { amount: number; direction: 'in' | 'out' },
): OwnedStats {
  return {
    id: `tx-${Math.random().toString(36).slice(2, 9)}`,
    occurred_on: todayIso(),
    category_id: null,
    notes: null,
    source: 'manual',
    payment_mode: 'cash',
    bank_account_id: null,
    created_at: todayIso(),
    ...partial,
  };
}

function category(id: string, name: string, kind: CategoryKind = 'expense'): Category {
  return { id, owner_id: OWNER, name, kind, created_at: '2026-01-01T00:00:00.000Z' };
}

function budgetRow(name: string, amount: number, spent: number) {
  const budget: Budget = {
    id: `budget-${name}`,
    owner_id: OWNER,
    name,
    category_id: null,
    amount,
    period: 'monthly',
    start_date: todayIso(),
    end_date: todayIso(),
    recurring: false,
    thresholds: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    is_historical: false,
  };
  return {
    budget,
    spent,
    remaining: amount - spent,
    percent: Math.round((spent / amount) * 100),
    tone: 'ok' as const,
    phase: 'current' as const,
  };
}

function subscription(partial: Partial<Subscription> & { id: string; name: string }): Subscription {
  return {
    owner_id: OWNER,
    category: 'Entertainment',
    amount: 100,
    billing_cycle: 'monthly',
    start_date: '2026-01-01',
    next_renewal_date: todayIso(),
    end_date: null,
    payment_account_id: null,
    auto_renewal: true,
    status: 'active',
    theme: 'slate',
    cancelled_on: null,
    notes: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function debt(partial: Partial<Debt> & { id: string }): Debt {
  return {
    owner_id: OWNER,
    person_id: 'p1',
    direction: 'i_owe',
    principal: 500,
    outstanding: 500,
    reason: 'Trip',
    opened_on: '2026-01-01',
    closed_on: null,
    created_at: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function wallet(id: string, balance: number, ownerId: string = OWNER): Wallet {
  return {
    id,
    owner_id: ownerId,
    name: id,
    theme: 'dark',
    initial_balance: balance,
    balance,
    minimum_balance: 0,
    version: 1,
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

interface Fixture {
  transactions?: OwnedStats[];
  categories?: Category[];
  budgets?: ReturnType<typeof budgetRow>[];
  subscriptions?: Subscription[];
  debts?: Debt[];
  wallets?: Wallet[];
  bankAccounts?: Array<{ id: string; owner_id: string; balance?: number }>;
  signedIn?: boolean;
}

function configure(fixture: Fixture = {}): Harness {
  const refreshCalls = { transactions: 0 };

  TestBed.configureTestingModule({
    providers: [
      AiFinancialContextService,
      {
        provide: TransactionsService,
        useValue: {
          statsTransactions: signal(fixture.transactions ?? []),
          refresh: () => {
            refreshCalls.transactions += 1;
            return Promise.resolve();
          },
        },
      },
      {
        provide: CategoriesService,
        useValue: {
          categories: signal(fixture.categories ?? []),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: BudgetsService,
        useValue: {
          activeRows: signal(fixture.budgets ?? []),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: SubscriptionsService,
        useValue: {
          subscriptions: signal(fixture.subscriptions ?? []),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: DebtsService,
        useValue: { debts: signal(fixture.debts ?? []), load: () => Promise.resolve() },
      },
      {
        provide: WalletsService,
        useValue: {
          wallets: signal(fixture.wallets ?? []),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: BankAccountsService,
        useValue: {
          bankAccounts: signal(fixture.bankAccounts ?? []),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: PeopleService,
        useValue: { people: signal([]), load: () => Promise.resolve() },
      },
      {
        provide: MoneyHeldService,
        useValue: {
          heldPeople: signal([]),
          balances: signal([]),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: TransfersService,
        useValue: { transfers: signal([]), load: () => Promise.resolve() },
      },
      {
        provide: InterestService,
        useValue: {
          entries: signal([]),
          disposals: signal([]),
          pendingBalance: signal(0),
          load: () => Promise.resolve(),
        },
      },
      {
        provide: AuthService,
        useValue:
          fixture.signedIn === false
            ? { user: () => null, isAuthenticated: () => false }
            : { user: () => ({ id: OWNER }), isAuthenticated: () => true },
      },
    ],
  });

  return { service: TestBed.inject(AiFinancialContextService), refreshCalls };
}

describe('AiFinancialContextService snapshot aggregation', () => {
  it('sums the current month income, expenses, savings and net cash flow', () => {
    const { service } = configure({
      categories: [
        category('food', 'Food'),
        category('salary', 'Salary', 'income'),
        category('emergency', 'Emergency Fund', 'savings'),
      ],
      transactions: [
        tx({ amount: 5000, direction: 'in', category_id: 'salary' }),
        tx({ amount: 300, direction: 'out', category_id: 'food' }),
        tx({ amount: 200, direction: 'out', category_id: 'emergency' }),
        tx({ amount: 40, direction: 'out', category_id: 'food' }),
      ],
      wallets: [wallet('w1', 100)],
      bankAccounts: [{ id: 'b1', owner_id: OWNER, balance: 900 }],
    });

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.currentMonth.income).toBe(5000);
    expect(snapshot.currentMonth.expenses).toBe(340);
    expect(snapshot.currentMonth.savings).toBe(200);
    expect(snapshot.currentMonth.netCashFlow).toBe(4660);
    expect(snapshot.balance.total).toBe(1000);
    expect(snapshot.transactionCount).toBe(4);
  });

  it('compares against the previous month and keeps a 6-month trend', () => {
    const { service } = configure({
      categories: [category('food', 'Food')],
      transactions: [
        tx({ amount: 1000, direction: 'out', category_id: 'food', occurred_on: monthDate(1, 5) }),
        tx({ amount: 400, direction: 'in', occurred_on: monthDate(1, 6) }),
        tx({ amount: 250, direction: 'out', category_id: 'food' }),
      ],
    });

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.previousMonth.expenses).toBe(1000);
    expect(snapshot.previousMonth.income).toBe(400);
    expect(snapshot.trend).toHaveSize(6);
    expect(snapshot.trend[0].month).toBe(monthDate(5, 1).slice(0, 7));
    expect(snapshot.trend[5].month).toBe(snapshot.currentMonth.month);
    expect(snapshot.trend[5].expenses).toBe(250);
    expect(snapshot.trend[5].income).toBe(0);
  });

  it('computes category shares of the current month expenses', () => {
    const { service } = configure({
      categories: [
        category('food', 'Food'),
        category('rent', 'Rent'),
        category('emergency', 'Emergency Fund', 'savings'),
      ],
      transactions: [
        tx({ amount: 300, direction: 'out', category_id: 'food' }),
        tx({ amount: 100, direction: 'out', category_id: 'rent' }),
        tx({ amount: 50, direction: 'out', category_id: null }),
        // Savings categories never appear in the spending split …
        tx({ amount: 500, direction: 'out', category_id: 'emergency' }),
        // … nor do opening balances / transfer legs.
        tx({ amount: 700, direction: 'out', source: 'opening' }),
        tx({ amount: 900, direction: 'out', source: 'transfer' }),
      ],
    });

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.categorySpending[0]).toEqual({
      category: 'Food',
      amount: 300,
      percent: 66.7,
    });
    expect(snapshot.categorySpending[1].category).toBe('Rent');
    expect(snapshot.categorySpending[1].percent).toBe(22.2);

    const total = snapshot.categorySpending.reduce((sum, c) => sum + c.amount, 0);
    expect(total).toBe(450);
    expect(snapshot.currentMonth.expenses).toBe(450);
  });

  it('never produces NaN when there is nothing to average', () => {
    const { service } = configure({});

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.currentMonth.income).toBe(0);
    expect(snapshot.currentMonth.expenses).toBe(0);
    expect(snapshot.currentMonth.savings).toBe(0);
    expect(snapshot.currentMonth.netCashFlow).toBe(0);
    expect(snapshot.categorySpending).toEqual([]);
    expect(snapshot.trend).toHaveSize(6);
    expect(snapshot.trend.every((p) => p.income === 0 && p.expenses === 0)).toBeTrue();
    expect(snapshot.balance.total).toBe(0);
    expect(snapshot.anomalies).toEqual([]);
    expect(snapshot.debts).toEqual({ iOwe: 0, theyOwe: 0, open: [] });
    expect(snapshot.subscriptions).toEqual([]);
    expect(Number.isNaN(snapshot.currentMonth.netCashFlow)).toBeFalse();
  });

  it('aggregates subscriptions, debts and active budgets', () => {
    const { service } = configure({
      subscriptions: [
        subscription({ id: 's1', name: 'Netflix', amount: 120, billing_cycle: 'monthly' }),
        subscription({ id: 's2', name: 'Gym', amount: 1200, billing_cycle: 'yearly' }),
        subscription({ id: 's3', name: 'Old', status: 'cancelled', amount: 50 }),
      ],
      debts: [
        debt({ id: 'd1', direction: 'i_owe', outstanding: 400 }),
        debt({ id: 'd2', direction: 'they_owe', outstanding: 150 }),
        debt({ id: 'd3', direction: 'i_owe', outstanding: 0, closed_on: todayIso() }),
      ],
      budgets: [budgetRow('Food', 1000, 750)],
    });

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.subscriptions).toHaveSize(2);
    const gym = snapshot.subscriptions.find((s) => s.name === 'Gym');
    expect(gym?.monthlyEquivalent).toBe(100);
    expect(snapshot.debts.iOwe).toBe(400);
    expect(snapshot.debts.theyOwe).toBe(150);
    expect(snapshot.debts.open).toHaveSize(2);
    expect(snapshot.debts.open[0]).toEqual(
      jasmine.objectContaining({ id: 'd1', person: 'Unknown person', outstanding: 400 }),
    );
    expect(snapshot.budgets).toEqual([
      {
        id: 'budget-Food',
        name: 'Food',
        category: null,
        limit: 1000,
        spent: 750,
        remaining: 250,
        percent: 75,
      },
    ]);
  });

  it('flags only transactions above 2x their category average', () => {
    const { service } = configure({
      categories: [category('food', 'Food')],
      transactions: [
        tx({ amount: 100, direction: 'out', category_id: 'food' }),
        tx({ amount: 100, direction: 'out', category_id: 'food' }),
        tx({ amount: 600, direction: 'out', category_id: 'food', notes: 'Fancy dinner' }),
        tx({ amount: 200, direction: 'out', category_id: 'food' }),
      ],
    });

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.anomalies).toHaveSize(1);
    expect(snapshot.anomalies[0].amount).toBe(600);
    expect(snapshot.anomalies[0].merchant).toBe('Fancy dinner');
    expect(snapshot.anomalies[0].average).toBe(250);
  });

  it('lists every category with its monthly spend so none looks missing', () => {
    const expenseCats = Array.from({ length: 9 }, (_, i) => category(`c${i}`, `Cat${i}`));
    const { service } = configure({
      categories: [
        ...expenseCats,
        category('sadaqah', 'Sadaqah', 'savings'),
        category('travel', 'Travel'),
      ],
      transactions: [
        // Cat0 → 900 … Cat8 → 100 (nine spenders, so the top-8 cap bites).
        ...expenseCats.map((c, i) =>
          tx({ amount: (9 - i) * 100, direction: 'out', category_id: c.id }),
        ),
        tx({ amount: 20, direction: 'out', category_id: 'sadaqah' }),
      ],
    });

    const snapshot = service.aggregate(OWNER);

    // The spending split keeps its top-8 cap (smallest spender falls off) …
    expect(snapshot.categorySpending).toHaveSize(8);
    expect(snapshot.categorySpending.map((c) => c.category)).not.toContain('Cat8');

    // … but the roster lists every category — including zero-spend and
    // savings-kind ones, so "does X exist?" is always answerable.
    expect(snapshot.categories).toHaveSize(11);
    const byName = new Map(snapshot.categories.map((c) => [c.name, c]));
    expect(byName.get('Cat8')).toEqual({
      id: 'c8',
      name: 'Cat8',
      kind: 'expense',
      spentThisMonth: 100,
    });
    expect(byName.get('Travel')).toEqual({
      id: 'travel',
      name: 'Travel',
      kind: 'expense',
      spentThisMonth: 0,
    });
    expect(byName.get('Sadaqah')).toEqual({
      id: 'sadaqah',
      name: 'Sadaqah',
      kind: 'savings',
      spentThisMonth: 20,
    });
    expect(snapshot.categories[0].name).toBe('Cat0'); // largest spend first
  });

  it('lists the top merchants from recent transaction notes', () => {
    const { service } = configure({
      transactions: [
        tx({ amount: 500, direction: 'out', notes: 'Supermarket' }),
        tx({ amount: 200, direction: 'out', notes: 'Supermarket' }),
        tx({ amount: 300, direction: 'out', notes: 'Cafe' }),
        tx({ amount: 900, direction: 'out', notes: null }),
        tx({ amount: 5000, direction: 'out', notes: 'Opening balance', source: 'opening' }),
      ],
    });

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.topMerchants[0]).toEqual({ merchant: 'Supermarket', amount: 700, count: 2 });
    expect(snapshot.topMerchants[1]).toEqual({ merchant: 'Cafe', amount: 300, count: 1 });
    expect(snapshot.topMerchants.map((m) => m.merchant)).not.toContain('Opening balance');
  });
});

describe('AiFinancialContextService user scoping', () => {
  it('drops rows owned by somebody else', () => {
    const { service } = configure({
      transactions: [
        tx({ amount: 100, direction: 'out' }),
        tx({ amount: 9999, direction: 'out', owner_id: 'other-user' }),
      ],
      categories: [
        category('food', 'Food'),
        { ...category('other', 'Other'), owner_id: 'other-user' },
      ],
      wallets: [wallet('w1', 50), wallet('w2', 9999, 'other-user')],
      bankAccounts: [
        { id: 'b1', owner_id: OWNER, balance: 10 },
        { id: 'b2', owner_id: 'other-user', balance: 5000 },
      ],
      debts: [
        debt({ id: 'd1', outstanding: 100 }),
        { ...debt({ id: 'd2' }), owner_id: 'other-user' },
      ],
    });

    const snapshot = service.aggregate(OWNER);

    expect(snapshot.transactionCount).toBe(1);
    expect(snapshot.currentMonth.expenses).toBe(100);
    expect(snapshot.balance.total).toBe(60);
    expect(snapshot.debts.open).toHaveSize(1);
    expect(snapshot.debts.iOwe).toBe(100);
  });

  it('refuses to build a snapshot without a signed-in user', async () => {
    const { service } = configure({ signedIn: false });

    const snapshot = await service.build(true);

    expect(snapshot).toBeNull();
    expect(service.error()).toMatch(/sign in/i);
    expect(service.snapshot()).toBeNull();
  });
});

describe('AiFinancialContextService build', () => {
  it('refreshes the source services once and caches the snapshot', async () => {
    const { service, refreshCalls } = configure({
      transactions: [tx({ amount: 10, direction: 'out' })],
    });

    const first = await service.build();
    await service.build();

    expect(first).not.toBeNull();
    expect(refreshCalls.transactions).toBe(1);
    expect(service.isLoading()).toBeFalse();
    expect(service.error()).toBeNull();

    // force = true refreshes the sources again.
    await service.build(true);
    expect(refreshCalls.transactions).toBe(2);
    expect(service.snapshot()).not.toBeNull();
  });

  it('publishes an empty snapshot for a brand-new account', async () => {
    const { service } = configure({});

    const snapshot: FinancialSnapshot | null = await service.build(true);

    expect(snapshot).not.toBeNull();
    expect(snapshot!.currentMonth.income).toBe(0);
    expect(snapshot!.currentMonth.expenses).toBe(0);
    expect(snapshot!.subscriptions).toEqual([]);
    expect(snapshot!.categories).toEqual([]);
    expect(service.error()).toBeNull();
  });
});
