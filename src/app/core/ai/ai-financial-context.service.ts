import { Injectable, inject, signal } from '@angular/core';

import { BankAccountsService } from '@core/data/bank-accounts.service';
import { AuthService } from '@core/platform/auth.service';
import { BudgetsService } from '@core/data/budgets.service';
import { CategoriesService } from '@core/data/categories.service';
import { DebtsService } from '@core/data/debts.service';
import { InterestService } from '@core/data/interest.service';
import { MoneyHeldService } from '@core/data/money-held.service';
import { PeopleService } from '@core/data/people.service';
import { SubscriptionsService, monthlyEquivalent } from '@core/data/subscriptions.service';
import { TransactionsService } from '@core/data/transactions.service';
import { TransfersService } from '@core/data/transfers.service';
import { WalletsService } from '@core/data/wallets.service';
import {
  CategoryKind,
  StatsTransaction,
  TxDirection,
  isSavingsCategory,
} from '@core/models/domain.models';
import { roundCurrency } from '@shared/utils/currency-utils';
import { todayIso } from '@shared/utils/budget-utils';
import { toIsoDate } from '@shared/utils/date-utils';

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
  /** Id the assistant's tools need when the user names this category. */
  id: string;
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
  id: string;
  name: string;
  category: string;
  amount: number;
  cycle: string;
  monthlyEquivalent: number;
  nextRenewal: string;
  status: string;
}

export interface DebtSnapshot {
  id: string;
  person: string;
  direction: 'i_owe' | 'they_owe';
  outstanding: number;
  reason: string | null;
}

export interface BudgetSnapshot {
  id: string;
  name: string;
  category: string | null;
  limit: number;
  spent: number;
  remaining: number;
  percent: number;
}

/** One recent ledger row — lets the assistant target an update or delete. */
export interface RecentTransactionSnapshot {
  id: string;
  date: string;
  amount: number;
  direction: TxDirection;
  category: string | null;
  notes: string | null;
  source: string;
}

export interface WalletSnapshot {
  id: string;
  name: string;
  balance: number;
}

export interface PersonSnapshot {
  id: string;
  name: string;
  phone: string | null;
}

export interface BankAccountSnapshot {
  id: string;
  label: string;
}

export interface MoneyHeldPersonSnapshot {
  name: string;
  outstanding: number;
}

export interface MoneyHeldRecordSnapshot {
  id: string;
  person: string;
  direction: string;
  amount: number;
  date: string;
  notes: string | null;
}

export interface TransferSnapshot {
  id: string;
  from: string;
  to: string;
  amount: number;
  date: string;
}

export interface InterestEntrySnapshot {
  id: string;
  account: string;
  amount: number;
  date: string;
  stage: string;
  notes: string | null;
}

export interface InterestDisposalSnapshot {
  id: string;
  amount: number;
  date: string;
  notes: string | null;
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
   * Every category that exists (id, name, kind, spend this month) — so the
   * model can answer questions about any category AND resolve the id its
   * tools need when the user asks to record spending.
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
  /** Newest-first ledger rows the assistant may update or delete (cap 15). */
  recentTransactions: RecentTransactionSnapshot[];
  wallets: WalletSnapshot[];
  people: PersonSnapshot[];
  /** Reference only — the assistant has no tools that change bank accounts. */
  bankAccounts: BankAccountSnapshot[];
  moneyHeld: { people: MoneyHeldPersonSnapshot[]; recent: MoneyHeldRecordSnapshot[] };
  transfers: TransferSnapshot[];
  interest: {
    entries: InterestEntrySnapshot[];
    disposals: InterestDisposalSnapshot[];
    /** Received but not yet given away. */
    pending: number;
  };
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
  recentTransactions: [],
  wallets: [],
  people: [],
  bankAccounts: [],
  moneyHeld: { people: [], recent: [] },
  transfers: [],
  interest: { entries: [], disposals: [], pending: 0 },
};

/**
 * Sources that move money without being income or spending (mirrors
 * `budget-utils.NON_SPEND_SOURCES` — opening balance rows and both legs of a
 * transfer / wallet recharge must never show up as expenses).
 */
const NON_SPEND_SOURCES = new Set(['opening', 'transfer', 'wallet_recharge']);

/** How far back "recent" data (merchants, anomalies) is considered. */
const RECENT_WINDOW_DAYS = 90;

/** How many recent ledger rows travel with the snapshot for update/delete. */
const RECENT_TX_LIMIT = 15;
const RECENT_MONEY_HELD_LIMIT = 10;
const RECENT_TRANSFERS_LIMIT = 10;
const RECENT_INTEREST_LIMIT = 10;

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
  private readonly peopleService = inject(PeopleService);
  private readonly moneyHeldService = inject(MoneyHeldService);
  private readonly transfersService = inject(TransfersService);
  private readonly interestService = inject(InterestService);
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
        safe(this.peopleService.load()),
        safe(this.moneyHeldService.load()),
        safe(this.transfersService.load()),
        safe(this.interestService.load()),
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
    const people = scoped(this.peopleService.people(), ownerId);
    const peopleById = new Map(people.map((p) => [p.id, p.name]));
    const bankAccounts = scoped(this.bankAccountsService.bankAccounts(), ownerId);
    const accountLabel = (account: (typeof bankAccounts)[number]): string =>
      [account.bank_name, account.account_name].filter(Boolean).join(' ').trim() || 'Account';
    const accountsById = new Map(bankAccounts.map((a) => [a.id, accountLabel(a)]));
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
      id: c.id,
      name: c.name,
      kind: c.kind,
      spentThisMonth: roundCurrency(monthOutflow.get(c.name) ?? 0),
    }));
    const uncategorized = monthOutflow.get('Uncategorized');
    if (uncategorized && !categoryRoster.some((c) => c.name === 'Uncategorized')) {
      categoryRoster.push({
        id: 'uncategorized',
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
    const bankAccountTotal = bankAccounts.reduce((sum, a) => sum + Number(a.balance ?? 0), 0);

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
        id: s.id,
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
      id: row.budget.id,
      name: row.budget.name,
      category: row.budget.category_id
        ? (categories.find((c) => c.id === row.budget.category_id)?.name ?? null)
        : null,
      limit: roundCurrency(Number(row.budget.amount)),
      spent: roundCurrency(row.spent),
      remaining: roundCurrency(row.remaining),
      percent: Math.round(row.percent),
    }));

    // ---- ids for the assistant's tools (recent ledger, wallets, people) ----
    const recentTransactions: RecentTransactionSnapshot[] = txs
      .slice(0, RECENT_TX_LIMIT)
      .map((t) => ({
        id: t.id,
        date: t.occurred_on ?? '',
        amount: roundCurrency(Number(t.amount)),
        direction: t.direction,
        category: t.category_id
          ? (categories.find((c) => c.id === t.category_id)?.name ?? null)
          : null,
        notes: t.notes?.trim() || null,
        source: t.source ?? 'manual',
      }));

    const walletRoster: WalletSnapshot[] = scoped(this.walletsService.wallets(), ownerId)
      .map((w) => ({
        id: w.id,
        name: w.name,
        balance: roundCurrency(Number(w.balance ?? 0)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const peopleRoster: PersonSnapshot[] = people
      .map((p) => ({ id: p.id, name: p.name, phone: p.phone }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const bankAccountRoster: BankAccountSnapshot[] = bankAccounts.map((a) => ({
      id: a.id,
      label: accountLabel(a),
    }));

    // ---- money held --------------------------------------------------------
    const heldPeopleIds = new Set(
      scoped(this.moneyHeldService.heldPeople(), ownerId).map((held) => held.id),
    );
    const heldBalances = this.moneyHeldService
      .balances()
      .filter((balance) => heldPeopleIds.has(balance.id));
    const moneyHeldPeople: MoneyHeldPersonSnapshot[] = heldBalances
      .map((balance) => ({
        name: balance.name,
        outstanding: roundCurrency(Number(balance.outstanding)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const moneyHeldRecent: MoneyHeldRecordSnapshot[] = scoped(
      heldBalances.flatMap((balance) =>
        balance.records.map((record) => ({ ...record, person: balance.name })),
      ),
      ownerId,
    )
      .sort((a, b) =>
        a.occurred_on === b.occurred_on
          ? b.id.localeCompare(a.id)
          : b.occurred_on.localeCompare(a.occurred_on),
      )
      .slice(0, RECENT_MONEY_HELD_LIMIT)
      .map((record) => ({
        id: record.id,
        person: record.person,
        direction: record.direction,
        amount: roundCurrency(Number(record.amount)),
        date: record.occurred_on,
        notes: record.notes?.trim() || null,
      }));

    // ---- bank-account transfers -------------------------------------------
    const transfers: TransferSnapshot[] = scoped(this.transfersService.transfers(), ownerId)
      .slice(0, RECENT_TRANSFERS_LIMIT)
      .map((t) => ({
        id: t.id,
        from: accountsById.get(t.source_account_id) ?? 'Unknown account',
        to: accountsById.get(t.destination_account_id) ?? 'Unknown account',
        amount: roundCurrency(Number(t.amount)),
        date: t.occurred_on,
      }));

    // ---- interest (riba) — kept separate from cash flow --------------------
    const interestEntries = scoped(this.interestService.entries(), ownerId);
    const interestDisposals = scoped(this.interestService.disposals(), ownerId);
    const interestTotal = interestEntries.reduce((sum, e) => sum + Number(e.amount), 0);
    const interestDisposed = interestDisposals.reduce((sum, d) => sum + Number(d.amount), 0);
    const interest = {
      entries: interestEntries.slice(0, RECENT_INTEREST_LIMIT).map((e) => ({
        id: e.id,
        account: accountsById.get(e.bank_account_id) ?? 'Unknown account',
        amount: roundCurrency(Number(e.amount)),
        date: e.occurred_on,
        stage: e.stage,
        notes: e.notes?.trim() || null,
      })),
      disposals: interestDisposals.slice(0, RECENT_INTEREST_LIMIT).map((d) => ({
        id: d.id,
        amount: roundCurrency(Number(d.amount)),
        date: d.occurred_on,
        notes: d.notes?.trim() || null,
      })),
      pending: roundCurrency(Math.max(0, interestTotal - interestDisposed)),
    };

    return {
      generatedAt: new Date().toISOString(),
      currentMonth,
      previousMonth,
      balance: {
        wallets: roundCurrency(wallets),
        bankAccounts: roundCurrency(bankAccountTotal),
        total: roundCurrency(wallets + bankAccountTotal),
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
          id: d.id,
          person: peopleById.get(d.person_id) ?? 'Unknown person',
          direction: d.direction,
          outstanding: roundCurrency(Number(d.outstanding)),
          reason: d.reason,
        })),
      },
      budgets,
      anomalies: anomalies.slice(0, TOP_ANOMALIES),
      transactionCount: txs.length,
      recentTransactions,
      wallets: walletRoster,
      people: peopleRoster,
      bankAccounts: bankAccountRoster,
      moneyHeld: { people: moneyHeldPeople, recent: moneyHeldRecent },
      transfers,
      interest,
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
