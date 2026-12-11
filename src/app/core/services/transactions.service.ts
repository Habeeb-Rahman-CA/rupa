import { Injectable, Injector, computed, effect, inject, signal } from '@angular/core';
import {
  Transaction,
  StatsTransaction,
  TxDirection,
  PaymentMode,
  isSavingsCategory,
} from '../models/domain.models';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';
import { CategoriesService } from './categories.service';
import { DebtsService } from './debts.service';
import { BankAccountsService } from './bank-accounts.service';
import { todayIso } from '../../shared/utils/budget-utils';

export interface CreateTransactionInput {
  amount: number;
  direction: TxDirection;
  occurred_on?: string; // ISO date; defaults to today
  category_id?: string | null;
  notes?: string | null;
  payment_mode?: PaymentMode;
  bank_account_id?: string | null;
  source?: 'manual' | 'debt' | 'opening' | 'subscription' | 'voice';
  source_ref_id?: string | null;
  /**
   * Client-generated idempotency key. A retry of the same logical save must
   * reuse it: the RPC returns the row that already committed instead of
   * creating a duplicate (and moving the bank balance twice). Omitting it
   * disables idempotency — each call creates a fresh row, as before.
   */
  idempotency_key?: string;
}

export interface MonthlyStats {
  spent: number;
  received: number;
  saved: number;
}

const emptyStats: MonthlyStats = { spent: 0, received: 0, saved: 0 };

@Injectable({ providedIn: 'root' })
export class TransactionsService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly injector = inject(Injector);

  private readonly _transactions = signal<Transaction[]>([]);
  private readonly _stats = signal<StatsTransaction[]>([]);
  private readonly _balance = signal<number>(0);
  private readonly _openingBalance = signal<number | null>(null);
  private readonly _isLoading = signal(false);
  private readonly _hasMore = signal(false);
  private readonly _lastCursor = signal<{ occurred_on: string; created_at: string } | null>(null);
  private readonly _loadingMore = signal(false);

  readonly transactions = this._transactions.asReadonly();
  readonly balance = this._balance.asReadonly();
  readonly openingBalance = this._openingBalance.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly hasMore = this._hasMore.asReadonly();
  readonly loadingMore = this._loadingMore.asReadonly();

  /** Clear all sensitive in-memory data when the app locks. Reload via `refresh()`/`load()`. */
  clear(): void {
    this._transactions.set([]);
    this._stats.set([]);
    this._balance.set(0);
    this._openingBalance.set(null);
    this._hasMore.set(false);
    this._lastCursor.set(null);
  }

  /**
   * Every transaction, narrow columns only — no pagination.
   *
   * `_transactions` above is the paginated *display* list; reading totals from
   * it made figures change as the user scrolled. All aggregates read this
   * instead.
   */
  readonly statsTransactions = this._stats.asReadonly();

  readonly monthly = computed<MonthlyStats>(() => {
    const txs = this._stats();
    const categories = this.categoriesService.categories();
    const savingsCatIds = new Set<string>(
      categories.filter((c) => isSavingsCategory(c)).map((c) => c.id),
    );

    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;

    let spent = 0;
    let received = 0;
    let saved = 0;

    for (const t of txs) {
      if (
        t.source === 'opening' ||
        t.source === 'transfer' ||
        t.source === 'wallet_recharge' ||
        !t.occurred_on
      )
        continue;
      const [ty, tm] = t.occurred_on.split('-').map(Number);
      if (ty !== y || tm !== m) continue;

      const amt = Number(t.amount);
      const isSavings = t.category_id ? savingsCatIds.has(t.category_id) : false;

      if (isSavings) {
        if (t.direction === 'out') saved += amt;
        else if (t.direction === 'in') saved -= amt;
      } else if (t.direction === 'out') {
        spent += amt;
      } else if (t.direction === 'in') {
        received += amt;
      }
    }

    return { spent, received, saved };
  });

  readonly totalSavings = computed<number>(() => {
    const txs = this._stats();
    const categories = this.categoriesService.categories();
    const savingsCatIds = new Set<string>(
      categories.filter((c) => isSavingsCategory(c)).map((c) => c.id),
    );

    let total = 0;
    for (const t of txs) {
      if (t.source === 'transfer' || t.source === 'wallet_recharge') continue;
      if (t.category_id && savingsCatIds.has(t.category_id)) {
        if (t.direction === 'out') total += Number(t.amount);
        else if (t.direction === 'in') total -= Number(t.amount);
      }
    }
    return total;
  });

  constructor() {
    this.auth.registerOnSignOut(() => this.clear());
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.refresh();
      } else {
        this._transactions.set([]);
        this._stats.set([]);
        this._balance.set(0);
        this._openingBalance.set(null);
      }
    });

    effect(() => {
      try {
        const bankAccountsService = this.injector.get(BankAccountsService);
        const primary = bankAccountsService.primaryAccount();
        if (primary && this._transactions().length > 0) {
          void this.mapUnassignedTransactionsToPrimary(primary.id, primary.created_at);
        }
      } catch {}
    });
  }

  async mapUnassignedTransactionsToPrimary(
    bankAccountId: string,
    primaryCreatedAt: string,
  ): Promise<void> {
    // Both datasets are checked: the stats load and the display load resolve
    // independently, so either may be populated first.
    const unassignedIds = new Set<string>();
    const isUnassigned = (t: Transaction | StatsTransaction): boolean =>
      t.payment_mode === 'bank' && !t.bank_account_id && t.created_at >= primaryCreatedAt;
    for (const t of this._transactions()) if (isUnassigned(t)) unassignedIds.add(t.id);
    for (const t of this._stats()) if (isUnassigned(t)) unassignedIds.add(t.id);
    if (unassignedIds.size === 0) return;

    // Only bank-mode transactions created after the primary account existed are
    // eligible for migration. Older cash transactions (created before any primary
    // account existed) have no bank_account_id by design and must not be silently
    // reassigned to a newly-created primary account.
    const claimPrimary = <T extends Transaction | StatsTransaction>(t: T): T =>
      isUnassigned(t) ? { ...t, bank_account_id: bankAccountId } : t;

    this._transactions.update((list) => list.map(claimPrimary));
    this._stats.update((list) => list.map(claimPrimary));

    try {
      const { error: mapErr } = await this.supabase.client.rpc('assign_transactions_to_account', {
        p_account_id: bankAccountId,
        p_transaction_ids: [...unassignedIds],
      });
      if (mapErr) {
        console.error('Failed to map bank transactions to the primary account', mapErr);
      }
    } catch {
      console.error('Failed to map bank transactions to the primary account');
    }
  }

  /**
   * Bumped after every local write to the transaction lists or totals.
   *
   * `refresh()` records it before issuing its SELECTs and drops any
   * response that moved on in the meantime. Without that guard a
   * refresh already in flight (navigation-triggered or pull-to-refresh)
   * would resolve after a create/delete and restore the pre-write
   * snapshot. Mirrors BankAccountsService.writeVersion.
   */
  private writeVersion = 0;

  private refreshPromise: Promise<void> | null = null;

  async refresh(): Promise<void> {
    if (!this.auth.isAuthenticated()) {
      this._transactions.set([]);
      this._stats.set([]);
      this._balance.set(0);
      this._openingBalance.set(null);
      return;
    }
    if (this.refreshPromise) return this.refreshPromise;

    const guard = this.writeVersion;
    this._isLoading.set(true);
    this.refreshPromise = (async () => {
      try {
        // Reset pagination state on full refresh
        this._hasMore.set(false);
        this._lastCursor.set(null);
        await Promise.all([
          this.loadTransactions(50, undefined, guard),
          this.loadStats(guard),
          this.loadBalance(guard),
          this.loadOpeningBalance(),
        ]);
        try {
          const bankAccountsService = this.injector.get(BankAccountsService);
          const primary = bankAccountsService.primaryAccount();
          if (primary) {
            void this.mapUnassignedTransactionsToPrimary(primary.id, primary.created_at);
          }
        } catch {}
      } finally {
        this._isLoading.set(false);
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  async loadTransactions(
    limit = 50,
    cursor?: { occurred_on: string; created_at: string },
    guardVersion?: number,
  ): Promise<void> {
    const ownerId = this.auth.user()?.id;
    if (!ownerId) return;

    let rows: Transaction[] = [];

    if (cursor) {
      // Seek pagination across the (occurred_on, created_at) tuple.
      // PostgREST's `or` filter doesn't support nested `and()`, so we run two
      // disjoint queries and merge them in sort order:
      //   1. occurred_on < cursor.occurred_on   (earlier dates)
      //   2. occurred_on = cursor.occurred_on AND created_at < cursor.created_at
      //      (same date, earlier creation)
      const [earlierResult, sameDateResult] = await Promise.all([
        this.supabase.client
          .from('transactions')
          .select('*', { count: 'exact' })
          .eq('owner_id', ownerId)
          .filter('occurred_on', 'lt', cursor.occurred_on)
          .order('occurred_on', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(limit + 1),
        this.supabase.client
          .from('transactions')
          .select('*', { count: 'exact' })
          .eq('owner_id', ownerId)
          .eq('occurred_on', cursor.occurred_on)
          .filter('created_at', 'lt', cursor.created_at)
          .order('occurred_on', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(limit + 1),
      ]);

      if (earlierResult.error) {
        console.error('Failed to load transactions', earlierResult.error);
        return;
      }
      if (sameDateResult.error) {
        console.error('Failed to load transactions', sameDateResult.error);
        return;
      }

      rows = [...(earlierResult.data ?? []), ...(sameDateResult.data ?? [])].sort((a, b) => {
        if (a.occurred_on !== b.occurred_on) return b.occurred_on.localeCompare(a.occurred_on);
        if (a.created_at !== b.created_at) return b.created_at.localeCompare(a.created_at);
        return b.id.localeCompare(a.id);
      });
    } else {
      const { data, error } = await this.supabase.client
        .from('transactions')
        .select('*', { count: 'exact' })
        .eq('owner_id', ownerId)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit + 1);

      if (error) {
        console.error('Failed to load transactions', error);
        return;
      }
      rows = (data ?? []) as Transaction[];
    }

    // A local write landed while this SELECT was in flight, so the
    // snapshot predates it. Publishing would revert the new/removed
    // row — drop it and let the next refresh reconcile instead
    // (same guard bank-accounts and money-held use for load()).
    if (guardVersion !== undefined && guardVersion !== this.writeVersion) return;

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;

    if (cursor) {
      this._transactions.update((list) => {
        const existingIds = new Set(list.map((t) => t.id));
        const newItems = page.filter((t) => !existingIds.has(t.id));
        return [...list, ...newItems];
      });
    } else {
      this._transactions.set(page);
    }

    this._hasMore.set(hasMore);
    const last = page[page.length - 1];
    this._lastCursor.set(
      last ? { occurred_on: last.occurred_on, created_at: last.created_at } : null,
    );
  }

  async loadMoreTransactions(): Promise<void> {
    if (this._loadingMore()) return;
    const cursor = this._lastCursor();
    if (!cursor || !this._hasMore()) return;
    this._loadingMore.set(true);
    try {
      await this.loadTransactions(50, cursor);
    } finally {
      this._loadingMore.set(false);
    }
  }

  /**
   * Loads every transaction (narrow columns) for aggregate math.
   *
   * Paged explicitly because PostgREST applies a default row cap — an
   * unbounded select would silently truncate and put us back to wrong totals.
   */
  async loadStats(guardVersion?: number): Promise<void> {
    const ownerId = this.auth.user()?.id;
    if (!ownerId) {
      this._stats.set([]);
      return;
    }

    const pageSize = 1000;
    const all: StatsTransaction[] = [];

    for (let from = 0; ; from += pageSize) {
      const { data, error } = await this.supabase.client
        .from('transactions')
        .select(
          'id, occurred_on, amount, direction, category_id, notes, source, payment_mode, bank_account_id, created_at',
        )
        .eq('owner_id', ownerId)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1);

      if (error) {
        // Never publish a partial dataset — a truncated total is worse than
        // a stale one. Matches loadTransactions(), which also keeps prior data.
        console.error('Failed to load transaction stats', error);
        return;
      }

      const rows = (data ?? []) as StatsTransaction[];
      all.push(...rows);
      if (rows.length < pageSize) break;
    }

    // Discard a snapshot that predates a local write — publishing it
    // would revert the create/delete that landed while we were paging.
    if (guardVersion !== undefined && guardVersion !== this.writeVersion) return;
    this._stats.set(all);
  }

  async loadBalance(guardVersion?: number): Promise<void> {
    let { data, error } = await this.supabase.client
      .from('account_balance')
      .select('balance')
      .maybeSingle();
    if (error && (await this.auth.refreshOnClockSkew(error))) {
      ({ data, error } = await this.supabase.client
        .from('account_balance')
        .select('balance')
        .maybeSingle());
    }
    if (error) {
      console.error('Failed to load balance', error);
      return;
    }
    // Same stale-snapshot guard as loadStats: a local write that moved
    // the totals must win over a SELECT issued before it.
    if (guardVersion !== undefined && guardVersion !== this.writeVersion) return;
    this._balance.set(Number(data?.balance ?? 0));
  }

  async create(input: CreateTransactionInput): Promise<Transaction> {
    if (!(input.amount > 0)) throw new Error('Amount must be greater than zero.');

    const ownerId = this.auth.user()?.id;
    if (!ownerId) throw new Error('Not signed in.');

    let targetBankAccountId = input.bank_account_id ?? null;
    let mode = input.payment_mode ?? 'bank';

    // Default to bank mode with the primary account when no mode is specified.
    // Fall back to cash if no bank accounts exist.
    if (mode === 'bank' && !targetBankAccountId) {
      try {
        const bankAccountsService = this.injector.get(BankAccountsService);
        const primary = bankAccountsService.primaryAccount();
        if (primary) {
          targetBankAccountId = primary.id;
        } else {
          mode = 'cash';
        }
      } catch {
        mode = 'cash';
      }
    }

    // A cash transaction must not carry a bank account. Clearing it here
    // prevents an inconsistent cash + bank_account_id payload from reaching
    // the RPC (which a DB trigger may reject).
    if (mode === 'cash') targetBankAccountId = null;

    const occurredOn = input.occurred_on ?? todayIso();

    const { data, error } = await this.supabase.client.rpc(
      'create_transaction_with_balance_update',
      {
        p_owner_id: ownerId,
        p_amount: input.amount,
        p_direction: input.direction,
        p_occurred_on: occurredOn,
        p_category_id: input.category_id ?? null,
        p_notes: input.notes?.trim() || null,
        p_source: input.source ?? ('manual' as const),
        p_source_ref_id: input.source_ref_id ?? null,
        p_payment_mode: mode,
        p_bank_account_id: targetBankAccountId,
        p_request_id: input.idempotency_key ?? null,
      },
    );

    if (error) {
      console.error('Failed to create transaction', error);
      throw error;
    }

    const created = (data as Transaction[])?.[0];
    if (!created) {
      throw new Error('Transaction was not returned after creation.');
    }

    this._transactions.update((list) => [created, ...list]);
    this._stats.update((list) => [created, ...list]);
    this.applyToTotals(created, +1);
    this.writeVersion += 1;
    this.applyCardDeltaFor(created, +1);
    return created;
  }

  async delete(id: string): Promise<void> {
    const removed = this._transactions().find((t) => t.id === id);
    if (!removed) return;
    if (
      removed.source === 'transfer' ||
      removed.source === 'wallet_recharge' ||
      removed.source === 'wallet_spend' ||
      removed.source === 'subscription' ||
      removed.source === 'debt'
    ) {
      throw new Error('Linked entries must be managed from their dedicated screen.');
    }

    // Block deletion if any wallet transaction references this transaction as
    // its debit or credit leg — the FK uses ON DELETE RESTRICT so the DB will
    // reject it anyway. Surface a friendly message pointing to the wallet
    // screen instead of a raw SQL violation.
    const ownerId = this.auth.user()?.id;
    if (ownerId) {
      const { data: walletLinks, error: linkErr } = await this.supabase.client
        .from('wallet_transactions')
        .select('id')
        .eq('owner_id', ownerId)
        .or(`debit_transaction_id.eq.${id},credit_transaction_id.eq.${id}`)
        .limit(1);
      if (linkErr) throw linkErr;
      if (walletLinks?.length > 0) {
        throw new Error(
          'Cannot delete this transaction — it is linked to a wallet transaction. Manage it from the wallet screen first.',
        );
      }

      // Block deletion if any subscription payment references this transaction
      // — transaction_id is ON DELETE SET NULL, so the DB will allow it but the
      // payment record loses its link. Surface a friendly message before hitting
      // the database.
      const { data: subLinks, error: subErr } = await this.supabase.client
        .from('subscription_payments')
        .select('id')
        .eq('owner_id', ownerId)
        .eq('transaction_id', id)
        .limit(1);
      if (subErr) throw subErr;
      if (subLinks?.length > 0) {
        throw new Error(
          'Cannot delete this transaction — it is linked to a subscription payment. Remove that payment first.',
        );
      }

      // Block deletion if any event expense references this transaction —
      // transaction_id uses ON DELETE RESTRICT so the DB will reject it anyway.
      // Surface a friendly message pointing to the events screen instead.
      const { data: eventLinks, error: eventErr } = await this.supabase.client
        .from('event_expenses')
        .select('id')
        .eq('transaction_id', id)
        .limit(1);
      if (eventErr) throw eventErr;
      if (eventLinks?.length > 0) {
        throw new Error(
          'Cannot delete this transaction — it is linked to an event expense. Manage it from the events screen first.',
        );
      }

      // Block deletion if any debt payment references this transaction as its
      // linked ledger row — transaction_id uses ON DELETE RESTRICT so the DB
      // will reject it anyway. Surface a friendly message pointing to the debts
      // screen instead.
      const { data: debtLinks, error: debtErr } = await this.supabase.client
        .from('debt_payments')
        .select('id')
        .eq('transaction_id', id)
        .limit(1);
      if (debtErr) throw debtErr;
      if (debtLinks?.length > 0) {
        throw new Error(
          'Cannot delete this transaction — it is linked to a debt payment. Manage it from the debts screen first.',
        );
      }

      // Block deletion if any transfer references this transaction as its debit
      // or credit ledger leg — transaction_id uses ON DELETE SET NULL so the DB
      // will allow it but the transfer loses its link. Surface a friendly
      // message before hitting the database.
      const { data: transferLinks, error: transferErr } = await this.supabase.client
        .from('transfers')
        .select('id')
        .eq('owner_id', ownerId)
        .or(`debit_transaction_id.eq.${id},credit_transaction_id.eq.${id}`)
        .limit(1);
      if (transferErr) throw transferErr;
      if (transferLinks?.length > 0) {
        throw new Error(
          'Cannot delete this transaction — it is linked to a transfer. Manage it from the transfers screen first.',
        );
      }
    }

    // 1. Optimistic removal from state for immediate UI feedback
    this._transactions.update((list) => list.filter((t) => t.id !== id));
    this._stats.update((list) => list.filter((t) => t.id !== id));
    this.applyToTotals(removed, -1);
    this.writeVersion += 1;

    try {
      // Read-only lookup captured BEFORE the delete: the debt_payments rows
      // themselves are removed by the database (ON DELETE CASCADE) inside the
      // atomic RPC below, so we must learn which debts are affected first.
      // A failed read is not fatal — the cascade and
      // trg_debt_payment_deleted still restore debt data correctly; we only
      // lose the optional ground-truth reconciliation afterwards.
      const { data: debtPayments, error: debtPaymentsErr } = await this.supabase.client
        .from('debt_payments')
        .select('debt_id')
        .eq('transaction_id', id);
      if (debtPaymentsErr) {
        console.error('Failed to look up debt payments before delete', debtPaymentsErr);
      }

      // Atomic delete FIRST: reverts the bank balance and removes the
      // transaction row in the same database transaction. Linked
      // debt_payments rows are removed by ON DELETE CASCADE and
      // trg_debt_payment_deleted restores each debt's outstanding within that
      // same transaction, so a failure here rolls back everything at once and
      // leaves no partial debt state behind.
      const { error: delErr } = await this.supabase.client.rpc(
        'delete_transaction_with_balance_update',
        { p_transaction_id: id },
      );

      if (delErr) throw delErr;

      // The RPC reverted the card balance server-side; mirror it locally
      // so the cards section is correct without waiting for a reload.
      this.applyCardDeltaFor(removed, -1);

      // Post-delete reconciliation (best effort): the DB trigger already
      // restored outstanding by adding the payment back; this re-derives it
      // from ground truth (principal minus remaining payments) to correct any
      // pre-existing drift. The transaction is already gone at this point, so
      // a failure here must not fail the delete.
      const affectedDebtIds = [...new Set((debtPayments ?? []).map((dp) => dp.debt_id))];
      for (const debtId of affectedDebtIds) {
        try {
          await this.reconcileDebtOutstanding(debtId);
        } catch (err) {
          console.error('Failed to reconcile debt outstanding after delete', debtId, err);
        }
      }

      // Refresh DebtsService if present
      try {
        const debtsService = this.injector.get(DebtsService);
        void debtsService.load();
      } catch {}
    } catch (error) {
      console.error('Failed to delete transaction', error);
      // Revert local state if the backend request fails. Safe to do so: the
      // atomic RPC guarantees nothing was written (and the debt_payments
      // lookup above is read-only), so the database still holds the
      // pre-delete state.
      this._transactions.update((list) => [removed, ...list]);
      this._stats.update((list) => [removed, ...list]);
      this.applyToTotals(removed, +1);
      this.writeVersion += 1;
      throw error;
    }
  }

  /**
   * Recomputes a debt's outstanding from ground truth (principal minus the
   * payments still recorded) and reopens the debt when a balance comes back.
   */
  private async reconcileDebtOutstanding(debtId: string): Promise<void> {
    const { data: debt, error: debtErr } = await this.supabase.client
      .from('debts')
      .select('principal')
      .eq('id', debtId)
      .maybeSingle();

    // A failed read must abort (not fall through to principal with no
    // payments, which would wipe out the payment credits).
    if (debtErr) throw debtErr;
    if (!debt) return;

    const { data: remainingPayments, error: paymentsErr } = await this.supabase.client
      .from('debt_payments')
      .select('amount')
      .eq('debt_id', debtId);
    if (paymentsErr) throw paymentsErr;

    const totalPaid = (remainingPayments ?? []).reduce((sum, p) => sum + Number(p.amount), 0);
    const restoredOutstanding = Math.max(
      0,
      Math.round((Number(debt.principal) - totalPaid + Number.EPSILON) * 100) / 100,
    );
    const patch: Record<string, unknown> = { outstanding: restoredOutstanding };
    if (restoredOutstanding > 0) {
      patch['closed_on'] = null;
    }

    await this.supabase.client.from('debts').update(patch).eq('id', debtId);
  }

  async loadOpeningBalance(): Promise<void> {
    const ownerId = this.auth.user()?.id;
    if (!ownerId) {
      this._openingBalance.set(null);
      return;
    }

    const { data, error } = await this.supabase.client
      .from('transactions')
      .select('amount, direction')
      .eq('owner_id', ownerId)
      .or('source.eq.opening,notes.eq.Opening balance')
      .order('created_at', { ascending: false });

    if (!error && data && data.length > 0) {
      const primary = data[0];
      const amt = Number(primary.amount);
      this._openingBalance.set(primary.direction === 'in' ? amt : -amt);
    } else {
      this._openingBalance.set(null);
    }
  }

  async setOpeningBalance(amount: number): Promise<void> {
    const ownerId = this.auth.user()?.id;
    if (!ownerId) throw new Error('Not signed in.');

    // Query all matching opening balance transactions without .maybeSingle() to prevent PGRST116 exceptions
    const { data: matches, error: findErr } = await this.supabase.client
      .from('transactions')
      .select('id')
      .eq('owner_id', ownerId)
      .or('source.eq.opening,notes.eq.Opening balance')
      .order('created_at', { ascending: false });

    if (findErr) throw findErr;

    const direction: TxDirection = amount >= 0 ? 'in' : 'out';
    const absAmount = Math.abs(amount);
    const existingList = matches ?? [];

    if (existingList.length > 0) {
      const primaryId = existingList[0].id;

      // Clean up any extra duplicate opening balance records if user rapidly clicked or previous duplicates existed
      if (existingList.length > 1) {
        const extraIds = existingList.slice(1).map((r) => r.id);
        await this.supabase.client.from('transactions').delete().in('id', extraIds);
      }

      if (absAmount === 0 && amount === 0) {
        await this.supabase.client.from('transactions').delete().eq('id', primaryId);
      } else {
        const { error: updErr } = await this.supabase.client
          .from('transactions')
          .update({
            amount: absAmount,
            direction,
            occurred_on: todayIso(),
            source: 'opening',
            notes: 'Opening balance',
          })
          .eq('id', primaryId);
        if (updErr) throw updErr;
      }
    } else if (absAmount > 0) {
      const { error: insErr } = await this.supabase.client.from('transactions').insert({
        owner_id: ownerId,
        amount: absAmount,
        direction,
        occurred_on: todayIso(),
        notes: 'Opening balance',
        source: 'opening',
      });
      if (insErr) throw insErr;
    }

    await this.refresh();
  }

  private applyToTotals(tx: Transaction, sign: 1 | -1): void {
    const amt = Number(tx.amount) * sign;
    this._balance.update((b) => (tx.direction === 'in' ? b + amt : b - amt));
  }

  /**
   * Mirrors the card-balance movement the atomic create/delete RPC just
   * made server-side (migration 0021: bank-mode rows move the linked
   * account by exactly the amount, signed by direction). `sign` is +1
   * after create and −1 after delete (the exact inverse). Cash rows and
   * unknown cards are no-ops; the next load() adopts server truth.
   */
  private applyCardDeltaFor(tx: Transaction, sign: 1 | -1): void {
    if (tx.payment_mode !== 'bank' || !tx.bank_account_id) return;
    const delta = Number(tx.amount) * sign * (tx.direction === 'in' ? 1 : -1);
    if (!Number.isFinite(delta) || delta === 0) return;
    try {
      const bankAccountsService = this.injector.get(BankAccountsService);
      bankAccountsService.applyBalanceDelta(tx.bank_account_id, delta);
    } catch {
      // Cards section not wired (e.g. isolated test) — the next load()
      // still adopts the server-side balance.
    }
  }
}

// -------- helpers -----------------------------------------------------------
