import { Injectable, computed, effect, inject, signal } from '@angular/core';

import {
  MoneyHeldDirection,
  MoneyHeldPerson,
  MoneyHeldTransaction,
  PaymentMode,
} from '@core/models/domain.models';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';
import { PeopleService } from './people.service';
import { BankAccountsService } from './bank-accounts.service';
import { roundCurrency, formatInr } from '@shared/utils/currency-utils';
import { todayIso } from '@shared/utils/budget-utils';

/** Amounts at or above this threshold require explicit confirmation (E.164-style
 *  sanity check to catch data-entry errors such as an extra zero). */
const MAX_AMOUNT_WARNING_THRESHOLD = 100000;

export interface RecordMoneyHeldInput {
  /**
   * Client-generated id for the ledger row. A caller that may retry (the
   * record sheet) must reuse the same id for every attempt, so a request that
   * reached the database but lost its response is recorded exactly once.
   */
  id?: string;
  held_person_id: string;
  direction: MoneyHeldDirection;
  amount: number;
  occurred_on?: string;
  payment_mode?: PaymentMode;
  bank_account_id?: string | null;
  notes?: string | null;
}

/** The exact row shape sent to `money_held_transactions`. */
interface MoneyHeldInsertPayload {
  id: string;
  owner_id: string;
  held_person_id: string;
  direction: MoneyHeldDirection;
  amount: number;
  occurred_on: string;
  payment_mode: PaymentMode;
  bank_account_id: string | null;
  notes: string | null;
}

export interface MoneyHeldBalance {
  id: string;
  personId: string;
  name: string;
  received: number;
  returned: number;
  outstanding: number;
  records: MoneyHeldTransaction[];
}

/** What `record_money_held` returns: the ledger row plus the card balance it moved. */
interface MoneyHeldRpcResult {
  transaction: MoneyHeldTransaction;
  bank_balance: number | null;
}

/** What `delete_money_held` returns: whether a row was removed, plus the card balance. */
interface MoneyHeldDeleteRpcResult {
  deleted: boolean;
  bank_balance: number | null;
}

@Injectable({ providedIn: 'root' })
export class MoneyHeldService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);
  private readonly peopleService = inject(PeopleService);
  private readonly bankAccountsService = inject(BankAccountsService);

  private readonly _heldPeople = signal<MoneyHeldPerson[]>([]);
  private readonly _transactions = signal<MoneyHeldTransaction[]>([]);
  private readonly _isLoading = signal(false);
  private readonly _isAvailable = signal(true);

  /**
   * Bumped before every local mutation of the money-held ledger.
   *
   * `load()` records it before issuing its SELECTs and throws the response
   * away if it moved on while the request was in flight. Without that guard a
   * slow refresh resolves after a write and reverts it with a pre-write
   * snapshot — the saved row disappears and the balance jumps back.
   */
  private writeVersion = 0;

  readonly heldPeople = this._heldPeople.asReadonly();
  readonly transactions = this._transactions.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly isAvailable = this._isAvailable.asReadonly();

  /** Clear all sensitive in-memory data when the app locks. Reload via `load()`. */
  clear(): void {
    this._heldPeople.set([]);
    this._transactions.set([]);
  }

  readonly balances = computed<MoneyHeldBalance[]>(() => {
    const people = this.peopleService.people();
    const records = this._transactions();
    return this._heldPeople().map((heldPerson) => {
      const person = people.find((p) => p.id === heldPerson.person_id);
      const personRecords = records.filter((record) => record.held_person_id === heldPerson.id);
      const received = sumByDirection(personRecords, 'received');
      const returned = sumByDirection(personRecords, 'returned');
      return {
        id: heldPerson.id,
        personId: heldPerson.person_id,
        name: person?.name ?? 'Unknown person',
        received,
        returned,
        outstanding: roundCurrency(received - returned),
        records: personRecords,
      };
    });
  });

  readonly totalHeld = computed(() =>
    roundCurrency(this.balances().reduce((sum, balance) => sum + balance.outstanding, 0)),
  );

  readonly peopleCount = computed(() => this.balances().length);

  constructor() {
    this.auth.registerOnSignOut(() => this.clear());
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.load();
      } else {
        this._heldPeople.set([]);
        this._transactions.set([]);
        this._isAvailable.set(true);
      }
    });
  }

  private loadPromise: Promise<void> | null = null;

  async load(): Promise<void> {
    if (!this.auth.isAuthenticated()) {
      this._heldPeople.set([]);
      this._transactions.set([]);
      return;
    }
    if (!this._isAvailable()) return;
    if (this.loadPromise) return this.loadPromise;

    const versionAtStart = this.writeVersion;
    this._isLoading.set(true);
    this.loadPromise = (async () => {
      try {
        const peopleResult = await this.supabase.client
          .from('money_held_people')
          .select('id, owner_id, person_id, created_at')
          .order('created_at', { ascending: true });

        if (peopleResult.error) {
          if (this.handleMissingSchema(peopleResult.error)) return;
          console.error('Failed to load money-held people', peopleResult.error);
          return;
        }

        const transactionResult = await this.supabase.client
          .from('money_held_transactions')
          .select(
            'id, owner_id, held_person_id, direction, amount, occurred_on, payment_mode, bank_account_id, notes, created_at',
          )
          .order('occurred_on', { ascending: false })
          .order('created_at', { ascending: false });

        if (transactionResult.error) {
          if (this.handleMissingSchema(transactionResult.error)) return;
          console.error('Failed to load money-held transactions', transactionResult.error);
          return;
        }

        // A record was written while these SELECTs were in flight, so this
        // snapshot predates it. Applying it would make the saved record
        // disappear; drop it and let the next sync reconcile instead.
        if (versionAtStart !== this.writeVersion) return;

        this._heldPeople.set((peopleResult.data ?? []) as MoneyHeldPerson[]);
        this._transactions.set((transactionResult.data ?? []) as MoneyHeldTransaction[]);
      } finally {
        this._isLoading.set(false);
        this.loadPromise = null;
      }
    })();

    return this.loadPromise;
  }

  async addPerson(personId: string): Promise<MoneyHeldPerson> {
    this.ensureAvailable();
    const existing = this._heldPeople().find((person) => person.person_id === personId);
    if (existing) return existing;

    const ownerId = this.requireUserId();
    const { data, error } = await this.supabase.client
      .from('money_held_people')
      .insert({ owner_id: ownerId, person_id: personId })
      .select()
      .single();
    if (error) {
      console.error('Failed to add money-held person', error);
      throw error;
    }

    const created = data as MoneyHeldPerson;
    this._heldPeople.update((list) => [...list, created]);
    this.writeVersion += 1;
    return created;
  }

  balanceFor(heldPersonId: string): number {
    return this.balances().find((balance) => balance.id === heldPersonId)?.outstanding ?? 0;
  }

  async record(input: RecordMoneyHeldInput): Promise<MoneyHeldTransaction> {
    this.ensureAvailable();
    if (!(input.amount > 0)) throw new Error('Amount must be greater than zero.');
    if (input.amount >= MAX_AMOUNT_WARNING_THRESHOLD) {
      throw new Error(
        `Amount ${formatInr(input.amount)} is unusually large. Confirm before proceeding.`,
      );
    }
    if (!this._heldPeople().some((person) => person.id === input.held_person_id)) {
      throw new Error('Held-money person not found.');
    }

    const outstanding = this.balanceFor(input.held_person_id);
    if (input.direction === 'returned' && input.amount > outstanding + 0.000001) {
      throw new Error('Return amount cannot exceed the outstanding balance.');
    }

    const ownerId = this.requireUserId();
    const payload: MoneyHeldInsertPayload = {
      id: input.id ?? newRecordId(),
      owner_id: ownerId,
      held_person_id: input.held_person_id,
      direction: input.direction,
      amount: input.amount,
      occurred_on: input.occurred_on ?? todayIso(),
      payment_mode: input.payment_mode ?? 'cash',
      bank_account_id: input.bank_account_id ?? null,
      notes: input.notes?.trim() || null,
    };

    return this.insertWithOverReturnRecovery(payload);
  }

  /**
   * Saves the ledger row, recovering from the database's over-return guard.
   *
   * The pre-check above reads this tab's snapshot, which another tab may
   * already have invalidated: both tabs can pass it, and the loser is then
   * rejected by the `prevent_over_returned_money` trigger as a raw database
   * error — long after the input was accepted. Without a re-read, the stale
   * pre-check would let that tab retry the same doomed save forever. So this
   * refreshes server truth first, retries once if the amount fits again (the
   * conflicting write may itself have been removed), and otherwise surfaces
   * a message that says what actually happened.
   */
  private async insertWithOverReturnRecovery(
    payload: MoneyHeldInsertPayload,
  ): Promise<MoneyHeldTransaction> {
    const MAX_ATTEMPTS = 2; // the initial attempt plus one retry.

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.insertAndAdjust(payload);
      } catch (error) {
        if (!isOverReturnGuardError(error)) throw error;

        // Re-read server truth before deciding. Best effort: if this refresh
        // fails the stale snapshot may still look valid, but the attempt cap
        // below keeps the outcome a clear message rather than a loop.
        await this.reloadQuietly();

        const stillFits =
          payload.direction !== 'returned' ||
          payload.amount <= this.balanceFor(payload.held_person_id) + 0.000001;

        if (attempt >= MAX_ATTEMPTS || !stillFits) {
          throw new Error(
            'The outstanding balance changed — please check the amount and try again.',
          );
        }
        // The amount fits again: retry with the same id. A replay of a row
        // that somehow committed is idempotent — the RPC does not move the
        // balance a second time — so this cannot double-record.
      }
    }
  }

  /** Best-effort refresh of the local snapshot from the database. */
  private async reloadQuietly(): Promise<void> {
    try {
      await this.load();
    } catch (error) {
      console.error('Failed to refresh money-held state after a rejected save', error);
    }
  }

  /**
   * Persist a ledger row and move the linked card balance — in ONE database
   * transaction via the `record_money_held` RPC.
   *
   * Because the row and the balance commit together, a replay that finds the
   * row already present (a previous attempt that committed but lost its
   * response) knows the balance was already moved and must not move it
   * again. The RPC applies the delta server-side under a row lock, so two
   * tabs recording against the same card can no longer overwrite each
   * other's stale absolute value.
   */
  private async insertAndAdjust(payload: MoneyHeldInsertPayload): Promise<MoneyHeldTransaction> {
    const { data, error } = await this.supabase.client.rpc('record_money_held', {
      p_id: payload.id,
      p_owner_id: payload.owner_id,
      p_held_person_id: payload.held_person_id,
      p_direction: payload.direction,
      p_amount: payload.amount,
      p_occurred_on: payload.occurred_on,
      p_payment_mode: payload.payment_mode,
      p_bank_account_id: payload.bank_account_id,
      p_notes: payload.notes,
    });

    if (error) {
      if (isMissingRpc(error)) {
        console.error('money-held record RPC is missing — apply db/migrations/0033 first', error);
      } else {
        console.error('Failed to record money held', error);
      }
      throw error;
    }

    const result = data as MoneyHeldRpcResult | null;
    const created = result?.transaction;
    if (!created) {
      throw new Error('Record was not returned after saving.');
    }

    this._transactions.update((list) => {
      const index = list.findIndex((item) => item.id === created.id);
      if (index === -1) return [created, ...list];
      const next = [...list];
      next[index] = created;
      return next;
    });
    this.writeVersion += 1;

    this.adoptBankBalance(
      payload.payment_mode,
      payload.bank_account_id,
      result?.bank_balance ?? null,
    );
    return created;
  }

  async delete(record: MoneyHeldTransaction): Promise<void> {
    const current = this._transactions().find((item) => item.id === record.id);
    if (!current) return;

    if (current.direction === 'received') {
      const balance = this.balances().find((item) => item.id === current.held_person_id);
      const remainingReceived = (balance?.received ?? 0) - Number(current.amount);
      if (remainingReceived + 0.000001 < (balance?.returned ?? 0)) {
        throw new Error('Delete returned records first before deleting this receipt.');
      }
    }

    this._transactions.update((list) => list.filter((item) => item.id !== record.id));
    this.writeVersion += 1;

    // One atomic RPC: reverses the card balance and removes the ledger row in
    // the same database transaction (the over-return guard runs inside it
    // too). A failure therefore leaves both untouched — nothing to
    // compensate for — and a replay of an already-deleted row is a no-op.
    const { data, error } = await this.supabase.client.rpc('delete_money_held', {
      p_id: record.id,
    });

    if (error) {
      // Reconcile from server truth rather than blindly restoring the old
      // record — the balance may have changed even though the row delete
      // failed (or vice versa), so the optimistic removal must not be
      // reverted without checking what the database actually holds.
      await this.load().catch(() => {
        this._transactions.update((list) => [record, ...list]);
        this.writeVersion += 1;
      });
      if (isMissingRpc(error)) {
        console.error('money-held delete RPC is missing — apply db/migrations/0033 first', error);
      } else {
        console.error('Failed to delete money-held transaction', error);
      }
      throw error;
    }

    const result = data as MoneyHeldDeleteRpcResult | null;
    this.adoptBankBalance(
      record.payment_mode,
      record.bank_account_id,
      result?.bank_balance ?? null,
    );
  }

  /**
   * Points the local card snapshot at the balance the database just wrote.
   *
   * The RPC returns the post-update balance, so the display adopts server
   * truth instead of re-deriving it from a possibly stale local read.
   */
  private adoptBankBalance(
    paymentMode: PaymentMode | undefined,
    bankAccountId: string | null | undefined,
    balance: number | null,
  ): void {
    if (paymentMode !== 'bank' || !bankAccountId || balance === null) return;
    this.bankAccountsService.applyServerBalance(bankAccountId, balance);
  }

  private requireUserId(): string {
    const id = this.auth.user()?.id;
    if (!id) throw new Error('Not signed in.');
    return id;
  }

  private ensureAvailable(): void {
    if (!this._isAvailable()) {
      throw new Error('Money Held setup is unavailable. Apply database migration 0008 first.');
    }
  }

  private handleMissingSchema(error: { code?: string; message?: string }): boolean {
    const message = error.message?.toLowerCase() ?? '';
    if (
      error.code !== 'PGRST205' &&
      error.code !== '42P01' &&
      !message.includes('could not find the table')
    ) {
      return false;
    }
    this._isAvailable.set(false);
    return true;
  }
}

function sumByDirection(records: MoneyHeldTransaction[], direction: MoneyHeldDirection): number {
  return roundCurrency(
    records
      .filter((record) => record.direction === direction)
      .reduce((sum, record) => sum + Number(record.amount), 0),
  );
}

/**
 * The `prevent_over_returned_money` trigger (migration 0010) rejects a
 * return that would take a person's returned total past what was received —
 * the losing side of two tabs returning the same balance at once. The
 * advisory lock inside it makes that rejection the database's atomic
 * verdict; the client's job is only to turn it into a human message.
 */
function isOverReturnGuardError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const message = (error as { message?: unknown }).message;
  return (
    typeof message === 'string' && message.includes('Returned amount cannot exceed money received')
  );
}

/**
 * PostgREST "function not found": the matching migration (0033) has not been
 * applied yet. Called out separately so the logs point at the fix.
 */
function isMissingRpc(error: { code?: string; message?: string }): boolean {
  return (
    error.code === 'PGRST202' ||
    (error.message ?? '').toLowerCase().includes('could not find the function')
  );
}

/**
 * A random UUID v4 for a ledger row id. The id is generated on the client so
 * that a retried request can be recognised as the same record instead of
 * being inserted twice.
 */
export function newRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Secure id generation is unavailable in this browser.');
}
