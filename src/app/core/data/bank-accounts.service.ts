import { Injectable, Injector, computed, effect, inject, signal } from '@angular/core';
import { BankAccount, CardType, PaymentNetwork, CardTheme } from '@core/models/domain.models';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';
import { TransactionsService } from './transactions.service';
import { USER_KEYS } from '@core/config/storage-keys';

function legacyStorageKey(userId: string): string {
  return USER_KEYS.BANK_ACCOUNTS(userId);
}

@Injectable({ providedIn: 'root' })
export class BankAccountsService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);

  private readonly _bankAccounts = signal<BankAccount[]>([]);
  private readonly _isLoading = signal(false);

  /**
   * Bumped after every local write to the card list.
   *
   * `load()` records it before issuing its SELECT and throws the response
   * away if it moved on in the meantime. Without that guard a refresh that
   * was already in flight resolves after a balance change and restores the
   * pre-write balance.
   */
  private writeVersion = 0;

  readonly bankAccounts = this._bankAccounts.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly isFirstCard = computed(() => this._bankAccounts().length === 0);
  readonly primaryAccount = computed(() => {
    const list = this._bankAccounts();
    return list.find((a) => a.is_primary) ?? list[0] ?? null;
  });

  /** Clear all sensitive in-memory data when the app locks. Reload via `load()`. */
  clear(): void {
    this._bankAccounts.set([]);
  }

  constructor() {
    this.auth.registerOnSignOut(() => this.clear());
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.load();
      } else {
        this._bankAccounts.set([]);
      }
    });
  }

  private loadPromise: Promise<void> | null = null;

  async load(): Promise<void> {
    if (!this.auth.isAuthenticated()) {
      this._bankAccounts.set([]);
      return;
    }
    if (this.loadPromise) return this.loadPromise;

    const versionAtStart = this.writeVersion;
    this._isLoading.set(true);
    this.loadPromise = (async () => {
      // A card write landed while this SELECT was in flight, so the snapshot
      // predates it. Applying it would restore the pre-write balance; drop it
      // and let the next sync reconcile instead.
      const applySnapshot = (list: BankAccount[]): void => {
        if (versionAtStart !== this.writeVersion) return;
        this._bankAccounts.set(list);
      };

      try {
        const ownerId = this.auth.user()?.id;
        if (!ownerId) return;

        const { data, error } = await this.supabase.client
          .from('bank_accounts')
          .select(
            'id, owner_id, bank_name, account_name, card_type, payment_network, card_number_masked, expiry_date, cardholder_name, account_number_masked, ifsc_code, balance, credit_limit, theme, is_primary, created_at',
          )
          .eq('owner_id', ownerId)
          .order('created_at', { ascending: false });

        if (error) {
          console.error('Failed to load bank accounts', error);
          return;
        }

        let remoteList = (data ?? []).filter(
          (c) => !c.id.startsWith('demo_card_') && !c.id.startsWith('sample_card_'),
        ) as BankAccount[];

        // One-time migration for cards created by older versions of the app.
        // Existing remote rows win when the same id already exists, so a
        // successful migration cannot overwrite newer database data.
        const legacyCards = this.getLegacyCards(ownerId);
        const cardsToMigrate = legacyCards
          .filter((card) => !remoteList.some((remote) => remote.id === card.id))
          .map((card) => ({ ...card, owner_id: ownerId }));

        if (cardsToMigrate.length > 0) {
          const { error: migrationError } = await this.supabase.client
            .from('bank_accounts')
            .upsert(cardsToMigrate, { onConflict: 'id' });

          if (migrationError) {
            console.error('Failed to migrate legacy bank accounts', migrationError);
            applySnapshot(remoteList);
            return;
          }

          const refreshed = await this.supabase.client
            .from('bank_accounts')
            .select(
              'id, owner_id, bank_name, account_name, card_type, payment_network, card_number_masked, expiry_date, cardholder_name, account_number_masked, ifsc_code, balance, credit_limit, theme, is_primary, created_at',
            )
            .eq('owner_id', ownerId)
            .order('created_at', { ascending: false });
          if (refreshed.error) {
            console.error('Failed to reload migrated bank accounts', refreshed.error);
            applySnapshot(remoteList);
            return;
          }
          const refreshedList = (refreshed.data ?? []) as BankAccount[];
          const missingIds = cardsToMigrate.filter(
            (card) => !refreshedList.some((remote) => remote.id === card.id),
          );
          if (missingIds.length > 0) {
            console.error('Migrated bank accounts were not readable after write', missingIds);
            applySnapshot(remoteList);
            return;
          }
          remoteList = refreshedList;
        }

        // Only clear the legacy storage after the database has accepted all
        // legacy records. If migration failed, the data remains available for
        // a later retry instead of being silently discarded.
        if (this.hasLegacyStorage(ownerId)) {
          this.clearLegacyCards(ownerId);
        }

        applySnapshot(remoteList);
      } catch (err) {
        console.error('Failed to load bank accounts', err);
      }
    })().finally(() => {
      this._isLoading.set(false);
      this.loadPromise = null;
    });

    return this.loadPromise;
  }

  async create(account: {
    bank_name: string;
    account_name: string;
    card_type: CardType;
    payment_network: PaymentNetwork;
    card_number_masked: string;
    expiry_date: string;
    cardholder_name: string;
    account_number_masked?: string;
    ifsc_code?: string;
    balance?: number;
    credit_limit?: number;
    theme: CardTheme;
    is_primary?: boolean;
  }): Promise<BankAccount> {
    const ownerId = this.auth.user()?.id;
    if (!ownerId) throw new Error('Not signed in.');
    const isFirst = this._bankAccounts().length === 0;

    const newCard: BankAccount = {
      id: generateUniqueId('card'),
      owner_id: ownerId,
      bank_name: account.bank_name.trim(),
      account_name: account.account_name.trim() || `${account.bank_name} Card`,
      card_type: account.card_type,
      payment_network: account.payment_network,
      card_number_masked: account.card_number_masked.trim() || '4329',
      expiry_date: account.expiry_date.trim() || '12/28',
      cardholder_name: account.cardholder_name.trim().toUpperCase() || 'PRIMARY HOLDER',
      account_number_masked: account.account_number_masked?.trim() || undefined,
      ifsc_code: account.ifsc_code?.trim() || undefined,
      balance: account.balance ?? 0,
      credit_limit: account.credit_limit,
      theme: account.theme || 'blue',
      is_primary: isFirst ? true : !!account.is_primary,
      created_at: new Date().toISOString(),
    };

    let updatedList = this._bankAccounts();
    if (newCard.is_primary) {
      updatedList = updatedList.map((c) => ({ ...c, is_primary: false }));
    }

    const { error } = await this.supabase.client.from('bank_accounts').insert(newCard);
    if (error) {
      console.error('Failed to save new bank account in Supabase', error);
      throw error;
    }

    if (newCard.is_primary) {
      const { error: othersError } = await this.supabase.client
        .from('bank_accounts')
        .update({ is_primary: false })
        .eq('owner_id', ownerId)
        .neq('id', newCard.id);
      if (othersError) {
        console.error('Failed to update existing primary bank account', othersError);
        throw othersError;
      }
    }

    updatedList = [newCard, ...updatedList];
    this._bankAccounts.set(updatedList);
    this.writeVersion += 1;

    if (newCard.is_primary) {
      try {
        const txService = this.injector.get(TransactionsService);
        await txService.mapUnassignedTransactionsToPrimary(newCard.id, newCard.created_at);
      } catch (err) {
        console.error('Failed to map bank transactions to new primary card', err);
      }
    }

    return newCard;
  }

  async update(id: string, changes: Partial<BankAccount>): Promise<BankAccount | null> {
    const current = this._bankAccounts().find((c) => c.id === id);
    if (!current) return null;

    const ownerId = this.auth.user()?.id;
    if (!ownerId) throw new Error('Not signed in.');

    const updatedList = this._bankAccounts().map((c) => {
      if (c.id === id) {
        return { ...c, ...changes };
      }
      if (changes.is_primary && c.id !== id) {
        return { ...c, is_primary: false };
      }
      return c;
    });

    const updatedCard = updatedList.find((c) => c.id === id) ?? null;

    if (changes.is_primary) {
      const targetQuery = this.supabase.client
        .from('bank_accounts')
        .update(changes)
        .eq('id', id)
        .eq('owner_id', ownerId);
      const { error: targetError } = await targetQuery;
      if (targetError) throw targetError;

      const { error: othersError } = await this.supabase.client
        .from('bank_accounts')
        .update({ is_primary: false })
        .eq('owner_id', ownerId)
        .neq('id', id);
      if (othersError) throw othersError;
    } else {
      const { error } = await this.supabase.client
        .from('bank_accounts')
        .update(changes)
        .eq('id', id)
        .eq('owner_id', ownerId);
      if (error) throw error;
    }

    this._bankAccounts.set(updatedList);
    this.writeVersion += 1;

    if (changes.is_primary) {
      try {
        const txService = this.injector.get(TransactionsService);
        await txService.mapUnassignedTransactionsToPrimary(id, current.created_at);
      } catch (err) {
        console.error('Failed to map bank transactions to primary card', err);
      }
    }

    return updatedCard;
  }

  /**
   * Adopts a balance the database has already written (via an atomic RPC).
   *
   * The server value is ground truth, so the local snapshot is replaced with
   * it rather than incremented — a stale local read can never drift the
   * display, and a concurrent writer's change is picked up as-is.
   */
  applyServerBalance(id: string, balance: number): void {
    if (!this._bankAccounts().some((c) => c.id === id)) return;
    this._bankAccounts.update((list) => list.map((c) => (c.id === id ? { ...c, balance } : c)));
    this.writeVersion += 1;
  }

  /**
   * Applies the balance movement an atomic transaction RPC just made
   * server-side (create/delete move the card balance inside the same DB
   * transaction, per migration 0021). The delta is deterministic — the
   * card balance moves by exactly the amount, signed by direction — so
   * the local list can mirror it instantly without a round-trip; the
   * next `load()` still adopts absolute server truth.
   */
  applyBalanceDelta(id: string, delta: number): void {
    const card = this._bankAccounts().find((c) => c.id === id);
    if (!card) return;
    const next = Math.round((Number(card.balance ?? 0) + delta) * 100) / 100;
    this.applyServerBalance(id, next);
  }

  async delete(id: string): Promise<void> {
    const ownerId = this.auth.user()?.id;
    if (!ownerId) throw new Error('Not signed in.');

    const current = this._bankAccounts().find((c) => c.id === id);
    if (!current) return;

    // Block deletion if any transactions still reference this account —
    // otherwise they become orphaned or point at a non-existent account.
    const { data: linked, error: linkError } = await this.supabase.client
      .from('transactions')
      .select('id')
      .eq('owner_id', ownerId)
      .eq('bank_account_id', id)
      .limit(1);
    if (linkError) throw linkError;
    if (linked?.length > 0) {
      throw new Error(
        'Cannot delete this account — it still has linked transactions. Re-assign or delete them first.',
      );
    }

    // Block deletion if this account is the source or destination of any
    // transfer — the FK uses ON DELETE RESTRICT, so the DB will reject it
    // anyway. Surface a friendly message before hitting the database.
    const { data: linkedTransfers, error: transferError } = await this.supabase.client
      .from('transfers')
      .select('id')
      .eq('owner_id', ownerId)
      .or(`source_account_id.eq.${id},destination_account_id.eq.${id}`)
      .limit(1);
    if (transferError) throw transferError;
    if (linkedTransfers?.length > 0) {
      throw new Error(
        'Cannot delete this account — it is used by linked transfers. Remove those transfers first.',
      );
    }

    // Block deletion if any money-held records reference this account —
    // bank_account_id is ON DELETE SET NULL, so the DB will allow it but
    // the record loses its payment-mode context. Surface a friendly
    // message before hitting the database.
    const { data: linkedMoneyHeld, error: moneyHeldError } = await this.supabase.client
      .from('money_held_transactions')
      .select('id')
      .eq('owner_id', ownerId)
      .eq('bank_account_id', id)
      .limit(1);
    if (moneyHeldError) throw moneyHeldError;
    if (linkedMoneyHeld?.length > 0) {
      throw new Error(
        'Cannot delete this account — it is used by money-held records. Remove those records first.',
      );
    }

    let updatedList = this._bankAccounts().filter((c) => c.id !== id);

    // If deleted card was primary and remaining cards exist, make first remaining primary
    const replacement = updatedList.length > 0 && current.is_primary ? updatedList[0] : null;
    if (replacement) {
      updatedList = updatedList.map((c, idx) => (idx === 0 ? { ...c, is_primary: true } : c));
    }

    const { error } = await this.supabase.client
      .from('bank_accounts')
      .delete()
      .eq('id', id)
      .eq('owner_id', ownerId);
    if (error) {
      console.error('Failed to delete bank account in Supabase', error);
      throw error;
    }

    if (replacement) {
      const { error: replacementError } = await this.supabase.client
        .from('bank_accounts')
        .update({ is_primary: true })
        .eq('id', replacement.id)
        .eq('owner_id', ownerId);
      if (replacementError) throw replacementError;
    }

    this._bankAccounts.set(updatedList);
    this.writeVersion += 1;
  }

  async setPrimary(id: string): Promise<void> {
    const ownerId = this.auth.user()?.id;
    if (!ownerId) throw new Error('Not signed in.');

    const updatedList = this._bankAccounts().map((c) => ({
      ...c,
      is_primary: c.id === id,
    }));

    const { error: targetError } = await this.supabase.client
      .from('bank_accounts')
      .update({ is_primary: true })
      .eq('id', id)
      .eq('owner_id', ownerId);
    if (targetError) throw targetError;

    const { error: othersError } = await this.supabase.client
      .from('bank_accounts')
      .update({ is_primary: false })
      .eq('owner_id', ownerId)
      .neq('id', id);
    if (othersError) throw othersError;

    this._bankAccounts.set(updatedList);
    this.writeVersion += 1;

    try {
      const txService = this.injector.get(TransactionsService);
      const account = this._bankAccounts().find((a) => a.id === id);
      if (account) {
        await txService.mapUnassignedTransactionsToPrimary(id, account.created_at);
      }
    } catch (err) {
      console.error('Failed to map bank transactions to primary account', err);
    }
  }

  private getLegacyCards(userId: string): BankAccount[] {
    try {
      if (typeof localStorage === 'undefined') return [];
      const local = localStorage.getItem(legacyStorageKey(userId));
      if (local) {
        const parsed = JSON.parse(local) as BankAccount[];
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (c) => !!c?.id && !c.id.startsWith('demo_card_') && !c.id.startsWith('sample_card_'),
          );
        }
      }
    } catch (err) {
      console.warn('Could not read legacy bank accounts from localStorage', err);
    }
    return [];
  }

  private clearLegacyCards(userId: string): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(legacyStorageKey(userId));
      }
    } catch (err) {
      console.warn('Could not clear legacy bank accounts from localStorage', err);
    }
  }

  private hasLegacyStorage(userId: string): boolean {
    try {
      return (
        typeof localStorage !== 'undefined' &&
        localStorage.getItem(legacyStorageKey(userId)) !== null
      );
    } catch {
      return false;
    }
  }
}

function generateUniqueId(prefix = 'card'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  const ts = Date.now().toString(36);
  const perf =
    typeof performance !== 'undefined' ? performance.now().toString(36).replace('.', '') : '';
  const rand1 = Math.random().toString(36).substring(2, 10);
  const rand2 = Math.random().toString(36).substring(2, 10);
  return `${prefix}_${ts}_${perf}_${rand1}${rand2}`;
}
