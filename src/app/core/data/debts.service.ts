import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Debt, DebtDirection, PaymentMode, Transaction } from '@core/models/domain.models';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';
import { TransactionsService } from './transactions.service';
import { isGreaterCurrency } from '@shared/utils/currency-utils';
import { todayIso } from '@shared/utils/budget-utils';

export type DebtTransactionImpact = 'default' | 'income' | 'expense' | 'none';

/**
 * Every column the app reads onto a `Debt` row — kept in one place so a
 * read-back after a payment returns exactly what a load() would.
 */
const DEBT_SELECT =
  'id, owner_id, person_id, direction, principal, outstanding, reason, opened_on, closed_on, created_at';

export interface CreateDebtInput {
  person_id: string;
  direction: DebtDirection;
  amount: number;
  reason?: string | null;
  opened_on?: string; // ISO
  impact?: DebtTransactionImpact;
  payment_mode?: PaymentMode;
  bank_account_id?: string | null;
}

export interface AddPaymentInput {
  debt_id: string;
  amount: number;
  paid_on?: string; // ISO
  notes?: string | null;
  payment_mode?: PaymentMode;
  bank_account_id?: string | null;
}

@Injectable({ providedIn: 'root' })
export class DebtsService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);
  private readonly txService = inject(TransactionsService);

  private readonly _debts = signal<Debt[]>([]);
  private readonly _isLoading = signal(false);

  readonly debts = this._debts.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();

  /** Clear all sensitive in-memory data when the app locks. Reload via `load()`. */
  clear(): void {
    this._debts.set([]);
  }

  readonly openDebts = computed(() => this._debts().filter((d) => Number(d.outstanding) > 0));

  readonly theyOweYouTotal = computed(() =>
    this.openDebts()
      .filter((d) => d.direction === 'they_owe')
      .reduce((sum, d) => sum + Number(d.outstanding), 0),
  );

  readonly youOweTotal = computed(() =>
    this.openDebts()
      .filter((d) => d.direction === 'i_owe')
      .reduce((sum, d) => sum + Number(d.outstanding), 0),
  );

  constructor() {
    this.auth.registerOnSignOut(() => this.clear());
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.load();
      } else {
        this._debts.set([]);
      }
    });
  }

  private loadPromise: Promise<void> | null = null;

  async load(): Promise<void> {
    if (!this.auth.isAuthenticated()) {
      this._debts.set([]);
      return;
    }
    if (this.loadPromise) return this.loadPromise;

    this._isLoading.set(true);
    this.loadPromise = (async () => {
      try {
        const { data, error } = await this.supabase.client
          .from('debts')
          .select(DEBT_SELECT)
          .order('opened_on', { ascending: false });

        if (error) {
          console.error('Failed to load debts', error);
          return;
        }
        this._debts.set((data ?? []) as Debt[]);
      } finally {
        this._isLoading.set(false);
        this.loadPromise = null;
      }
    })();

    return this.loadPromise;
  }

  /**
   * Creates a debt with configurable income/expense transaction impact.
   * If impact is 'none', no cashflow transaction is created (opening balance).
   */
  async create(input: CreateDebtInput): Promise<Debt> {
    if (!(input.amount > 0)) throw new Error('Amount must be greater than zero.');
    const ownerId = this.requireUserId();
    const openedOn = input.opened_on ?? todayIso();

    const impact = input.impact ?? 'default';

    let txDirection: 'in' | 'out' | null = null;
    if (impact === 'income') {
      txDirection = 'in';
    } else if (impact === 'expense') {
      txDirection = 'out';
    } else if (impact === 'default') {
      txDirection = input.direction === 'i_owe' ? 'in' : 'out';
    } else if (impact === 'none') {
      txDirection = null;
    }

    // 1. Create initial transaction if required
    let tx: Transaction | null = null;
    if (txDirection) {
      tx = await this.txService.create({
        amount: input.amount,
        direction: txDirection,
        occurred_on: openedOn,
        notes: input.reason?.trim() || null,
        source: 'debt',
        payment_mode: input.payment_mode ?? 'cash',
        bank_account_id: input.bank_account_id ?? null,
      });
    }

    // 2. Create the debt row
    const { data, error } = await this.supabase.client
      .from('debts')
      .insert({
        owner_id: ownerId,
        person_id: input.person_id,
        direction: input.direction,
        principal: input.amount,
        outstanding: input.amount,
        reason: input.reason?.trim() || null,
        opened_on: openedOn,
      })
      .select()
      .single();
    if (error) {
      console.error('Failed to create debt', error);
      if (tx) {
        await this.safeDeleteTx(tx.id);
      }
      throw error;
    }

    const debt = data as Debt;
    // Link transaction back to debt if created
    if (tx) {
      const { error: linkErr } = await this.supabase.client
        .from('transactions')
        .update({ source_ref_id: debt.id })
        .eq('id', tx.id);
      if (linkErr) {
        console.error('Failed to link transaction to debt, rolling back', linkErr);
        try {
          await this.supabase.client.from('debts').delete().eq('id', debt.id);
        } catch {}
        await this.safeDeleteTx(tx.id);
        throw linkErr;
      }
    }

    this._debts.update((list) => [debt, ...list]);
    await this.txService.refresh();
    return debt;
  }

  /**
   * Add a payment against a debt.
   *   Paying an 'i_owe' debt    → 'out' transaction (YOU pay them back)
   *   Receiving on 'they_owe'   → 'in' transaction  (they pay YOU back)
   *
   * The balance movement happens INSIDE the database, in the same
   * transaction as the payment insert (migration 0034's trigger locks the
   * debt, re-reads the committed outstanding, rejects an overpayment and
   * decrements the balance). The client-side check below is only a fast
   * fail for the common case — it reads a local snapshot that another tab
   * may have already consumed.
   */
  async addPayment(input: AddPaymentInput): Promise<void> {
    if (!(input.amount > 0)) throw new Error('Payment must be greater than zero.');
    const debt = this._debts().find((d) => d.id === input.debt_id);
    if (!debt) throw new Error('Debt not found.');
    if (isGreaterCurrency(input.amount, Number(debt.outstanding))) {
      throw new Error('Payment is larger than the outstanding amount.');
    }

    const paidOn = input.paid_on ?? todayIso();

    // 1. Transaction
    const txDirection = debt.direction === 'i_owe' ? 'out' : 'in';
    const tx = await this.txService.create({
      amount: input.amount,
      direction: txDirection,
      occurred_on: paidOn,
      notes: input.notes?.trim() || null,
      source: 'debt',
      source_ref_id: debt.id,
      payment_mode: input.payment_mode ?? 'cash',
      bank_account_id: input.bank_account_id ?? null,
    });

    // 2. debt_payment row. The insert trigger validates the payment against
    // the locked debt and moves outstanding + closed_on in this same
    // database transaction, so the row and the balance commit together — or
    // neither does. A rejection (e.g. a concurrent tab already consumed the
    // balance) leaves nothing behind beyond the transaction above.
    const { error: payErr } = await this.supabase.client.from('debt_payments').insert({
      debt_id: debt.id,
      amount: input.amount,
      paid_on: paidOn,
      transaction_id: tx.id,
      notes: input.notes?.trim() || null,
    });
    if (payErr) {
      console.error('Failed to record debt payment, rolling back transaction', payErr);
      await this.safeDeleteTx(tx.id);
      throw payErr;
    }

    // 3. Read the balance the trigger just wrote. Writing it back from a
    // local snapshot is what raced before, so the database value is ground
    // truth.
    const { data, error: readErr } = await this.supabase.client
      .from('debts')
      .select(DEBT_SELECT)
      .eq('id', debt.id)
      .maybeSingle();

    let updated: Debt;
    if (!readErr && data) {
      updated = data as Debt;
    } else {
      // The payment IS committed: failing here would show the dialog an
      // error for a saved payment, and a retry would record it twice. Fall
      // back to an optimistic value — display-only, corrected by the next
      // load().
      console.error('Failed to read debt back after payment', readErr);
      const remaining = Math.max(0, round2(Number(debt.outstanding) - input.amount));
      updated = {
        ...debt,
        outstanding: remaining,
        closed_on: remaining <= 0 ? paidOn : debt.closed_on,
      };
    }

    this._debts.update((list) => list.map((d) => (d.id === debt.id ? updated : d)));
    await this.txService.refresh();
  }

  async delete(id: string): Promise<void> {
    const currentList = this._debts();
    const index = currentList.findIndex((d) => d.id === id);
    if (index === -1) return;
    const debt = currentList[index];

    // 1. Optimistic removal from signal for immediate UI update
    this._debts.update((list) => list.filter((d) => d.id !== id));

    // 2. Fetch linked transactions
    const { data: txRows } = await this.supabase.client
      .from('transactions')
      .select('id')
      .eq('source', 'debt')
      .eq('source_ref_id', id);

    // 3. Delete linked transactions first so we don't orphan transactions if deletion fails
    for (const row of txRows ?? []) {
      try {
        await this.txService.delete(row.id, { force: true });
      } catch (err) {
        console.error(`Failed to delete transaction ${row.id} linked to debt ${id}`, err);
        // Revert signal update on failure
        this._debts.update((list) => {
          if (list.some((d) => d.id === id)) return list;
          const restored = [...list];
          restored.splice(Math.min(index, restored.length), 0, debt);
          return restored;
        });
        throw err;
      }
    }

    // 4. Delete debt row
    const { error } = await this.supabase.client.from('debts').delete().eq('id', id);
    if (error) {
      console.error('Failed to delete debt', error);
      // Revert signal update on failure
      this._debts.update((list) => {
        if (list.some((d) => d.id === id)) return list;
        const restored = [...list];
        restored.splice(Math.min(index, restored.length), 0, debt);
        return restored;
      });
      throw error;
    }

    await this.txService.refresh();
  }

  private async safeDeleteTx(txId: string): Promise<void> {
    try {
      await this.txService.delete(txId);
    } catch (err) {
      console.error(
        `Rollback warning: Failed to delete transaction ${txId} via service, attempting direct DB cleanup`,
        err,
      );
      try {
        await this.supabase.client.from('transactions').delete().eq('id', txId);
        await this.txService.refresh();
      } catch (fallbackErr) {
        console.error(
          `Rollback error: Final fallback cleanup for transaction ${txId} failed`,
          fallbackErr,
        );
      }
    }
  }

  private requireUserId(): string {
    const id = this.auth.user()?.id;
    if (!id) throw new Error('Not signed in.');
    return id;
  }
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
