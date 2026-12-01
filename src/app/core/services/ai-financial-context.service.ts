import { Injectable, inject, signal } from '@angular/core';

import { BankAccountsService } from './bank-accounts.service';
import { AuthService } from './auth.service';
import { BudgetsService } from './budgets.service';
import { CategoriesService } from './categories.service';
import { DebtsService } from './debts.service';
import { SubscriptionsService, monthlyEquivalent } from './subscriptions.service';
import { TransactionsService } from './transactions.service';
import { WalletsService } from './wallets.service';
import { CategoryKind, StatsTransaction, isSavingsCategory } from '../models/domain.models';
import { roundCurrency } from '../../shared/utils/currency-utils';
import { todayIso, toIsoDate } from '../../shared/utils/budget-utils';

/** One calendar month's cash-flow totals (local month of `occurred_on`). */
export interface MonthTotals {
  /** `YYYY-MM` key of the month these totals belong to. */
  month: string;
  income: number;
  expenses: number;
  savings: number;
  /** income − expenses; negative when the month spent more than it earned. */
  netCashFlow: number;
}

export interface CategorySpend {
  category: string;
  amount: number;
  /** Share of the current month's expenses, 0–100 (0 when nothing spent). */
  percent: number;
}

/** Every category that exists, with what went out to it this month. */
export interface CategoryRosterEntry {
  name: string;
  kind: CategoryKind;
  /** 0 = the category exists but nothing was spent on it this month. */
  spentThisMonth: number;
}

export interface TrendPoint {
  month: string;
  income: number;
  expenses: number;
}

export interface MerchantSpend {
  merchant: string;
  amount: number;
  count: number;
}

export interface SubscriptionSnapshot {
  name: string;
  category: string;
  amount: number;
  cycle: string;
  monthlyEquivalent: number;
  nextRenewal: string;
  status: string;
}

export interface DebtSnapshot {
  direction: 'i_owe' | 'they_owe';
  outstanding: number;
  reason: string | null;
}

export interface BudgetSnapshot {
  name: string;
  limit: number;
  spent: number;
  remaining: number;
  percent: number;
}

export interface AnomalySnapshot {
  date: string;
  merchant: string | null;
  amount: number;
  category: string;
  /** Average spend of that category — the transaction must exceed 2× it. */
  average: number;
}

/** Compact, aggregated view of the user's finances — the ONLY thing sent to the LLM. */
export interface FinancialSnapshot {
  generatedAt: string;
  currentMonth: MonthTotals;
  previousMonth: MonthTotals;
  balance: { wallets: number; bankAccounts: number; total: number };
  categorySpending: CategorySpend[];
  /**
   * Every category that exists (name, kind, spend this month) — so the model
   * can answer questions about any category, not just this month's top 8.
   */
  categories: CategoryRosterEntry[];
  /** Last 6 months, oldest first — includes the current (partial) month. */
  trend: TrendPoint[];
  topMerchants: MerchantSpend[];
  subscriptions: SubscriptionSnapshot[];
  debts: { iOwe: number; theyOwe: number; open: DebtSnapshot[] };
  budgets: BudgetSnapshot[];
  anomalies: AnomalySnapshot[];
  transactionCount: number;
}

const EMPTY_MONTH: MonthTotals = {
  month: '',
  income: 0,
  expenses: 0,
  savings: 0,
  netCashFlow: 0,
};

export const EMPTY_SNAPSHOT: FinancialSnapshot = {
  generatedAt: '',
  currentMonth: EMPTY_MONTH,
  previousMonth: EMPTY_MONTH,
  balance: { wallets: 0, bankAccounts: 0, total: 0 },
  categorySpending: [],
  categories: [],
  trend: [],
  topMerchants: [],
  subscriptions: [],
  debts: { iOwe: 0, theyOwe: 0, open: [] },
  budgets: [],
  anomalies: [],
  transactionCount: 0,
};

/**
 * Sources that move money without being income or spending (mirrors
 * `budget-utils.NON_SPEND_SOURCES` — opening balance rows and both legs of a
 * transfer / wallet recharge must never show up as expenses).
 */
const NON_SPEND_SOURCES = new Set(['opening', 'transfer', 'wallet_recharge']);

/** How far back "recent" data (merchants, anomalies) is considered. */
const RECENT_WINDOW_DAYS = 90;

/** Top-N caps so the prompt stays small and token usage predictable. */
const TOP_CATEGORIES = 8;
const TOP_MERCHANTS = 5;
const TOP_ANOMALIES = 8;
const TREND_MONTHS = 6;

/**
 * Owner-scoping guard for the snapshot.
 *
 * Every source service already reads through RLS (owner-only rows), but the
 * snapshot is what leaves the device — so rows that carry an `owner_id` are
 * filtered against the signed-in user as a second line of defence. Rows
 * without an `owner_id` (narrow stats rows) are kept: they only exist because
 * RLS already scoped them.
 */
function scoped<T>(rows: readonly T[] | null | undefined, ownerId: string | null): T[] {
  if (!ownerId || !rows) return [];
  return rows.filter((row) => {
    const owner = (row as unknown as { owner_id?: unknown } | null)?.owner_id;
    return typeof owner !== 'string' || owner === ownerId;
  });
}

/**
 * Builds the aggregated `FinancialSnapshot` the AI assistant is allowed to
 * see. ALL of the maths lives here (application code): the model only ever
 * receives this compact summary — never raw transactions, notes or ids.
 */
@Injectable({ providedIn: 'root' })
export class AiFinancialContextService {
  private readonly transactionsService = inject(TransactionsService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly budgetsService = inject(BudgetsService);
  private readonly subscriptionsService = inject(SubscriptionsService);
  private readonly debtsService = inject(DebtsService);
  private readonly walletsService = inject(WalletsService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly auth = inject(AuthService);

  private readonly _snapshot = signal<FinancialSnapshot | null>(null);
  private readonly _isLoading = signal(false);
  private readonly _error = signal<string | null>(null);

  readonly snapshot = this._snapshot.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly error = this._error.asReadonly();

  /**
   * (Re)builds the snapshot from the live services.
   *
   * `force = false` reuses the cached snapshot when one exists, so repeated
   * assistant calls in a session don't re-fetch everything. `force = true`
   * refreshes the underlying services first — used after a failed/stale read.
   */
  async build(force = false): Promise<FinancialSnapshot | null> {
    if (!force && this._snapshot()) return this._snapshot();

    const ownerId = this.auth.user()?.id ?? null;
    if (!ownerId) {
      // Signed out: never build a snapshot from a session we can't verify.
      this._error.set('Sign in to use the financial assistant.');
      this._snapshot.set(null);
      return null;
    }

    this._isLoading.set(true);
    this._error.set(null);
    try {
      // Best-effort refresh: a slow/failing service must not block the whole
      // snapshot — the already-loaded signals still produce useful numbers.
      await Promise.all([
        safe(this.transactionsService.refresh()),
        safe(this.categoriesService.load()),
        safe(this.budgetsService.load()),
        safe(this.subscriptionsService.load()),
        safe(this.debtsService.load()),
        safe(this.walletsService.load()),
        safe(this.bankAccountsService.load()),
      ]);

      const snapshot = this.aggregate(ownerId);
      this._snapshot.set(snapshot);
      return snapshot;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not build your financial snapshot.';
      this._error.set(message);
      return this._snapshot();
    } finally {
      this._isLoading.set(false);
    }
  }

  /** Pure aggregation over the already-loaded signals — unit-testable directly. */
  aggregate(ownerId: string | null): FinancialSnapshot {
    const categories = scoped(this.categoriesService.categories(), ownerId);
    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const isSavings = (categoryId: string | null): boolean => {
      if (!categoryId) return false;
      const category = categoryById.get(categoryId);
      return category ? isSavingsCategory(category) : false;
    };
    const categoryLabel = (categoryId: string | null): string =>
      (categoryId && categoryById.get(categoryId)?.name) || 'Uncategorized';

    const txs = scoped(this.transactionsService.statsTransactions(), ownerId);
    const today = todayIso();
    const [year, month] = today.split('-').map(Number);
    const currentKey = monthKey(year, month);
    const previousDate = new Date(year, month - 2, 1);
    const previousKey = monthKey(previousDate.getFullYear(), previousDate.getMonth() + 1);

    const currentMonth = monthTotals(txs, currentKey, isSavings);
    const previousMonth = monthTotals(txs, previousKey, isSavings);

    // ---- category spending (current month) --------------------------------
    const categoryTotals = new Map<string, number>();
    let monthExpenseTotal = 0;
    for (const tx of txs) {
      if (!belongsOfMonth(tx, currentKey) || tx.direction !== 'out') continue;
      if (isSpendSourceExcluded(tx.source) || isSavings(tx.category_id)) continue;
      const amount = Number(tx.amount);
      const label = categoryLabel(tx.category_id);
      categoryTotals.set(label, (categoryTotals.get(label) ?? 0) + amount);
      monthExpenseTotal += amount;
    }
    const categorySpending: CategorySpend[] = [...categoryTotals.entries()]
      .map(([category, amount]) => ({
        category,
        amount: roundCurrency(amount),
        percent: monthExpenseTotal > 0 ? Math.round((amount / monthExpenseTotal) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, TOP_CATEGORIES);

    // ---- full category roster ---------------------------------------------
    // `categorySpending` only holds this month's top spenders. Without a full
    // roster the model cannot see smaller (or zero-spend / savings) categories
    // and wrongly claims they do not exist when asked about them.
    const monthOutflow = new Map<string, number>();
    for (const tx of txs) {
      if (!belongsOfMonth(tx, currentKey) || tx.direction !== 'out') continue;
      if (isSpendSourceExcluded(tx.source)) continue;
      const label = categoryLabel(tx.category_id);
      monthOutflow.set(label, (monthOutflow.get(label) ?? 0) + Number(tx.amount));
    }
    const categoryRoster: CategoryRosterEntry[] = categories.map((c) => ({
      name: c.name,
      kind: c.kind,
      spentThisMonth: roundCurrency(monthOutflow.get(c.name) ?? 0),
    }));
    const uncategorized = monthOutflow.get('Uncategorized');
    if (uncategorized && !categoryRoster.some((c) => c.name === 'Uncategorized')) {
      categoryRoster.push({
        name: 'Uncategorized',
        kind: 'expense',
        spentThisMonth: roundCurrency(uncategorized),
      });
    }
    categoryRoster.sort(
      (a, b) => b.spentThisMonth - a.spentThisMonth || a.name.localeCompare(b.name),
    );

    // ---- 6-month trend (oldest first) -------------------------------------
    const trend: TrendPoint[] = [];
    for (let i = TREND_MONTHS - 1; i >= 0; i--) {
      const d = new Date(year, month - 1 - i, 1);
      const key = monthKey(d.getFullYear(), d.getMonth() + 1);
      const totals = monthTotals(txs, key, isSavings);
      trend.push({ month: key, income: totals.income, expenses: totals.expenses });
    }

    // ---- balance -----------------------------------------------------------
    const wallets = scoped(this.walletsService.wallets(), ownerId).reduce(
      (sum, w) => sum + Number(w.balance ?? 0),
      0,
    );
    const bankAccounts = scoped(this.bankAccountsService.bankAccounts(), ownerId).reduce(
      (sum, a) => sum + Number(a.balance ?? 0),
      0,
    );

    // ---- top merchants from transaction notes ------------------------------
    const cutoff = isoDaysAgo(RECENT_WINDOW_DAYS);
    const merchantTotals = new Map<string, { amount: number; count: number }>();
    for (const tx of txs) {
      if (tx.direction !== 'out' || isSpendSourceExcluded(tx.source)) continue;
      if (!tx.occurred_on || tx.occurred_on < cutoff) continue;
      const merchant = (tx.notes ?? '').trim();
      if (!merchant) continue;
      const bucket = merchantTotals.get(merchant) ?? { amount: 0, count: 0 };
      bucket.amount += Number(tx.amount);
      bucket.count += 1;
      merchantTotals.set(merchant, bucket);
    }
    const topMerchants: MerchantSpend[] = [...merchantTotals.entries()]
      .map(([merchant, bucket]) => ({
        merchant,
        amount: roundCurrency(bucket.amount),
        count: bucket.count,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, TOP_MERCHANTS);

    // ---- anomalies: spend > 2× the category average ------------------------
    const categoryStats = new Map<string, { total: number; count: number }>();
    for (const tx of txs) {
      if (tx.direction !== 'out' || isSpendSourceExcluded(tx.source)) continue;
      if (isSavings(tx.category_id)) continue;
      const label = categoryLabel(tx.category_id);
      const bucket = categoryStats.get(label) ?? { total: 0, count: 0 };
      bucket.total += Number(tx.amount);
      bucket.count += 1;
      categoryStats.set(label, bucket);
    }
    const anomalies: AnomalySnapshot[] = [];
    for (const tx of txs) {
      if (tx.direction !== 'out' || isSpendSourceExcluded(tx.source)) continue;
      if (isSavings(tx.category_id)) continue;
      if (!tx.occurred_on || tx.occurred_on < cutoff) continue;
      const label = categoryLabel(tx.category_id);
      const stats = categoryStats.get(label);
      if (!stats || stats.count < 2) continue;
      const average = stats.total / stats.count;
      const amount = Number(tx.amount);
      if (average > 0 && amount > 2 * average) {
        anomalies.push({
          date: tx.occurred_on,
          merchant: (tx.notes ?? '').trim() || null,
          amount: roundCurrency(amount),
          category: label,
          average: roundCurrency(average),
        });
      }
    }
    anomalies.sort((a, b) => b.amount - a.amount);

    // ---- subscriptions -----------------------------------------------------
    const subscriptions: SubscriptionSnapshot[] = scoped(
      this.subscriptionsService.subscriptions(),
      ownerId,
    )
      .filter((s) => s.status === 'active')
      .map((s) => ({
        name: s.name,
        category: s.category,
        amount: roundCurrency(Number(s.amount)),
        cycle: s.billing_cycle,
        monthlyEquivalent: monthlyEquivalent(Number(s.amount), s.billing_cycle),
        nextRenewal: s.next_renewal_date,
        status: s.status,
      }))
      .sort((a, b) => b.monthlyEquivalent - a.monthlyEquivalent);

    // ---- debts -------------------------------------------------------------
    const openDebts = scoped(this.debtsService.debts(), ownerId).filter(
      (d) => Number(d.outstanding) > 0,
    );
    const iOwe = roundCurrency(
      openDebts
        .filter((d) => d.direction === 'i_owe')
        .reduce((sum, d) => sum + Number(d.outstanding), 0),
    );
    const theyOwe = roundCurrency(
      openDebts
        .filter((d) => d.direction === 'they_owe')
        .reduce((sum, d) => sum + Number(d.outstanding), 0),
    );

    // ---- active budgets ----------------------------------------------------
    const budgets: BudgetSnapshot[] = this.budgetsService.activeRows().map((row) => ({
      name: row.budget.name,
      limit: roundCurrency(Number(row.budget.amount)),
      spent: roundCurrency(row.spent),
      remaining: roundCurrency(row.remaining),
      percent: Math.round(row.percent),
    }));

    return {
      generatedAt: new Date().toISOString(),
      currentMonth,
      previousMonth,
      balance: {
        wallets: roundCurrency(wallets),
        bankAccounts: roundCurrency(bankAccounts),
        total: roundCurrency(wallets + bankAccounts),
      },
      categorySpending,
      categories: categoryRoster,
      trend,
      topMerchants,
      subscriptions,
      debts: {
        iOwe,
        theyOwe,
        open: openDebts.map((d) => ({
          direction: d.direction,
          outstanding: roundCurrency(Number(d.outstanding)),
          reason: d.reason,
        })),
      },
      budgets,
      anomalies: anomalies.slice(0, TOP_ANOMALIES),
      transactionCount: txs.length,
    };
  }

  /** Clears the cached snapshot (used on sign-out). */
  reset(): void {
    this._snapshot.set(null);
    this._error.set(null);
  }
}

// ----------------------------------------------------------------- helpers

function safe(promise: Promise<unknown>): Promise<void> {
  return promise.then(
    () => undefined,
    () => undefined,
  );
}

function isSpendSourceExcluded(source: string | null | undefined): boolean {
  return NON_SPEND_SOURCES.has(String(source ?? ''));
}

function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function belongsOfMonth(tx: StatsTransaction, key: string): boolean {
  if (!tx.occurred_on) return false;
  return tx.occurred_on.slice(0, 7) === key;
}

/** `YYYY-MM-DD` for `days` before today (local time — matches `todayIso`). */
function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toIsoDate(d);
}

/**
 * Income / expenses / savings for one `YYYY-MM` month, using the same
 * accounting rules as `TransactionsService.monthly`:
 *  - opening / transfer / wallet-recharge rows are not cash flow;
 *  - savings-category flows are tracked as `savings`, not expenses.
 */
function monthTotals(
  txs: readonly StatsTransaction[],
  key: string,
  isSavings: (categoryId: string | null) => boolean,
): MonthTotals {
  let income = 0;
  let expenses = 0;
  let savings = 0;

  for (const tx of txs) {
    if (!belongsOfMonth(tx, key)) continue;
    if (isSpendSourceExcluded(tx.source)) continue;

    const amount = Number(tx.amount);
    if (!Number.isFinite(amount)) continue;

    if (isSavings(tx.category_id)) {
      if (tx.direction === 'out') savings += amount;
      else if (tx.direction === 'in') savings -= amount;
    } else if (tx.direction === 'out') {
      expenses += amount;
    } else if (tx.direction === 'in') {
      income += amount;
    }
  }

  return {
    month: key,
    income: roundCurrency(income),
    expenses: roundCurrency(expenses),
    savings: roundCurrency(savings),
    netCashFlow: roundCurrency(income - expenses),
  };
}
