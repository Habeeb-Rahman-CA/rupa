import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MoneyHeldPerson, MoneyHeldTransaction } from '@core/models/domain.models';
import { AuthService } from '@core/platform/auth.service';
import { BankAccountsService } from './bank-accounts.service';
import { MoneyHeldService } from './money-held.service';
import { PeopleService } from './people.service';
import { SupabaseService } from '@core/platform/supabase.service';

/**
 * Regression tests for "a Money Held return disappears and the card balance
 * reverts a few seconds later".
 *
 * Two independent failure modes are covered:
 *
 *  1. Lost updates — a `load()` whose SELECT was issued *before* a write
 *     resolves *after* it and overwrites the newer local state with a stale
 *     server snapshot, making the saved record vanish and the balance jump
 *     back.
 *  2. Duplicated writes — a record that reached the database but lost its
 *     response is retried (by the user tapping Save again) and inserted a
 *     second time.
 */

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

/** Drain every pending microtask (and one macrotask boundary). */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

type Row = Record<string, any>;

interface FakeDb {
  tables: Record<string, Row[]>;
  /**
   * Per-table gates. `select` delays the response *after* the row snapshot has
   * been taken (so the payload is stale); `rpc` delays the whole atomic
   * record/delete call (its writes land only once the gate opens).
   */
  gates: Record<string, { select?: Promise<void>; insert?: Promise<void> }>;
  /** Delays the `record_money_held` / `delete_money_held` RPC itself. */
  rpcGate?: Promise<void>;
  /**
   * Simulates an RPC that reached the database and committed (row + balance)
   * but lost its response — the client sees an error while the data is
   * already stored.
   */
  failRpcOnce?: boolean;
}

function createFakeSupabase(db: FakeDb) {
  const rowsOf = (table: string): Row[] => db.tables[table] ?? (db.tables[table] = []);

  const client = {
    from(table: string) {
      const q: any = {
        op: 'select' as 'select' | 'insert' | 'update' | 'delete',
        insertPayload: null as Row | null,
        patch: null as Row | null,
        filters: [] as Array<{ col: string; value: any; negate: boolean }>,

        select: () => q,
        order: () => q,
        insert(payload: Row) {
          q.op = 'insert';
          q.insertPayload = payload;
          return q;
        },
        update(patch: Row) {
          q.op = 'update';
          q.patch = patch;
          return q;
        },
        delete: () => {
          q.op = 'delete';
          return q;
        },
        eq(col: string, value: any) {
          q.filters.push({ col, value, negate: false });
          return q;
        },
        neq(col: string, value: any) {
          q.filters.push({ col, value, negate: true });
          return q;
        },

        // A query is "sent" when awaited — that is when PostgREST would
        // evaluate it, so the snapshot is taken here.
        then: (onOk: any, onErr: any) =>
          Promise.resolve()
            .then(() => run())
            .then(onOk, onErr),
        single: () => Promise.resolve().then(() => (q.op === 'insert' ? run() : singleRow())),
      };

      function matches(row: Row): boolean {
        return q.filters.every((f: any) => {
          const eq = row[f.col] === f.value;
          return f.negate ? !eq : eq;
        });
      }

      function applyInsert(): { data: Row | null; error: any } {
        const payload = { ...q.insertPayload };
        const existing = rowsOf(table).find((row) => row['id'] === payload['id']);
        if (existing) {
          return { data: null, error: { code: '23505', message: 'duplicate key value' } };
        }
        rowsOf(table).push(payload);
        return { data: { ...payload }, error: null };
      }

      function singleRow(): { data: Row | null; error: any } {
        const matched = rowsOf(table).filter(matches);
        if (matched.length === 0) {
          return { data: null, error: { code: 'PGRST116', message: 'No rows found' } };
        }
        return { data: { ...matched[0] }, error: null };
      }

      function run(): { data: any; error: any } | Promise<{ data: any; error: any }> {
        if (q.op === 'insert') {
          const gate = db.gates[table]?.insert;
          return gate ? gate.then(applyInsert) : applyInsert();
        }

        if (q.op === 'update') {
          rowsOf(table)
            .filter(matches)
            .forEach((row) => Object.assign(row, q.patch));
          return { data: null, error: null };
        }

        if (q.op === 'delete') {
          db.tables[table] = rowsOf(table).filter((row) => !matches(row));
          return { data: null, error: null };
        }

        // select: snapshot first, then wait — this is what makes the response
        // stale relative to a write that lands meanwhile.
        const snapshot = rowsOf(table)
          .filter(matches)
          .map((row) => ({ ...row }));
        const gate = db.gates[table]?.select;
        if (gate) {
          return gate.then(() => ({ data: snapshot, error: null }));
        }
        return { data: snapshot, error: null };
      }

      return q;
    },

    /**
     * Atomic money-held RPCs (migration 0033). The fake mirrors the SQL:
     * ledger row and card balance move together, a replayed row id returns
     * the stored row WITHOUT moving the balance again, and deleting reverses
     * the balance before removing the row.
     */
    rpc(name: string, args: Record<string, any>) {
      const bankBalanceFor = (row: Row): number | null => {
        if (row['payment_mode'] !== 'bank' || !row['bank_account_id']) return null;
        const account = rowsOf('bank_accounts').find((a) => a['id'] === row['bank_account_id']);
        return account ? Number(account['balance']) : null;
      };

      const moveBalance = (row: Row, sign: 1 | -1): number | null => {
        const balance = bankBalanceFor(row);
        if (balance === null) return null;
        const directionSign = row['direction'] === 'received' ? 1 : -1;
        const delta = directionSign * sign * Number(row['amount']);
        const account = rowsOf('bank_accounts').find((a) => a['id'] === row['bank_account_id'])!;
        account['balance'] = Math.round((balance + delta) * 100) / 100;
        return Number(account['balance']);
      };

      const run = (): { data: any; error: any } => {
        if (name === 'record_money_held') {
          const rows = rowsOf('money_held_transactions');
          const existing = rows.find((r) => r['id'] === args['p_id']);
          if (existing) {
            // Already committed: return it, do NOT move the balance again.
            return {
              data: { transaction: { ...existing }, bank_balance: bankBalanceFor(existing) },
              error: null,
            };
          }

          const row: Row = {
            id: args['p_id'],
            owner_id: args['p_owner_id'],
            held_person_id: args['p_held_person_id'],
            direction: args['p_direction'],
            amount: args['p_amount'],
            occurred_on: args['p_occurred_on'],
            payment_mode: args['p_payment_mode'],
            bank_account_id: args['p_bank_account_id'],
            notes: args['p_notes'],
            created_at: new Date().toISOString(),
          };
          rows.push(row);
          const bank_balance = moveBalance(row, 1);

          if (db.failRpcOnce) {
            // Committed, but the response is lost — the client sees an error.
            db.failRpcOnce = false;
            return { data: null, error: { message: 'TypeError: Failed to fetch' } };
          }
          return { data: { transaction: { ...row }, bank_balance }, error: null };
        }

        if (name === 'delete_money_held') {
          const rows = rowsOf('money_held_transactions');
          const index = rows.findIndex((r) => r['id'] === args['p_id']);
          if (index === -1) {
            return { data: { deleted: false, bank_balance: null }, error: null };
          }
          const row = rows[index];
          const bank_balance = moveBalance(row, -1);
          rows.splice(index, 1);
          return { data: { deleted: true, bank_balance }, error: null };
        }

        return {
          data: null,
          error: { code: 'PGRST202', message: `Could not find the function ${name}` },
        };
      };

      return db.rpcGate ? db.rpcGate.then(run) : Promise.resolve(run());
    },
  };

  return { client };
}

const HELD_PERSON: MoneyHeldPerson = {
  id: 'held-1',
  owner_id: 'u1',
  person_id: 'person-1',
  created_at: '2026-11-01T00:00:00.000Z',
};

const RECEIVED: MoneyHeldTransaction = {
  id: 'received-1',
  owner_id: 'u1',
  held_person_id: 'held-1',
  direction: 'received',
  amount: 200,
  occurred_on: '2026-11-01',
  payment_mode: 'cash',
  bank_account_id: null,
  notes: null,
  created_at: '2026-11-01T00:00:00.000Z',
};

const RETURN_ID = '11111111-1111-4111-8111-111111111111';

describe('money-held returns persist correctly', () => {
  describe('MoneyHeldService', () => {
    let service: MoneyHeldService;
    let db: FakeDb;
    let bankAccounts: any;
    let bankUpdates: number;

    beforeEach(() => {
      db = { tables: {}, gates: {} };
      db.tables['money_held_people'] = [{ ...HELD_PERSON }];
      db.tables['money_held_transactions'] = [{ ...RECEIVED }];
      // The card as the database sees it (what the atomic RPC moves).
      db.tables['bank_accounts'] = [{ id: 'card-1', owner_id: 'u1', balance: 1000 }];
      bankUpdates = 0;

      bankAccounts = signal([{ id: 'card-1', balance: 1000, bank_name: 'HDFC', is_primary: true }]);

      const fake = createFakeSupabase(db);

      TestBed.configureTestingModule({
        providers: [
          MoneyHeldService,
          {
            provide: AuthService,
            useValue: { isAuthenticated: signal(true), user: signal({ id: 'u1' }) },
          },
          { provide: SupabaseService, useValue: fake },
          {
            provide: PeopleService,
            useValue: { people: signal([{ id: 'person-1', name: 'Aisha' }]) },
          },
          {
            provide: BankAccountsService,
            useValue: {
              bankAccounts,
              // The legacy absolute-balance write — the racy path, must stay unused.
              update: jasmine.createSpy('update'),
              applyServerBalance: jasmine
                .createSpy('applyServerBalance')
                .and.callFake((id: string, balance: number) => {
                  bankUpdates += 1;
                  bankAccounts.update((list: { id: string }[]) =>
                    list.map((account: { id: string }) =>
                      account.id === id ? { ...account, balance } : account,
                    ),
                  );
                }),
            },
          },
        ],
      });

      service = TestBed.inject(MoneyHeldService);
      (service as any)._heldPeople.set([{ ...HELD_PERSON }]);
      (service as any)._transactions.set([{ ...RECEIVED }]);
    });

    const returns = () => service.transactions().filter((r) => r.direction === 'returned');
    const storedReturns = () =>
      db.tables['money_held_transactions'].filter((r: any) => r.direction === 'returned');
    const recordReturn = (id?: string) =>
      service.record({
        id,
        held_person_id: 'held-1',
        direction: 'returned',
        amount: 50,
        occurred_on: '2026-11-10',
        payment_mode: 'bank',
        bank_account_id: 'card-1',
      });

    it('keeps a saved return when a background load resolves after it', async () => {
      const selectGate = deferred();
      const rpcGate = deferred();
      db.gates['money_held_transactions'] = { select: selectGate.promise };
      db.rpcGate = rpcGate.promise;

      // A sync whose SELECT snapshot is taken before the write lands.
      const backgroundLoad = service.load();
      const pendingRecord = recordReturn();

      // Let the background SELECT be issued (and snapshot) while the atomic
      // record RPC is still in flight.
      await flush();

      rpcGate.resolve();
      await pendingRecord;

      // The slow SELECT now comes back with pre-write state.
      selectGate.resolve();
      await backgroundLoad;

      expect(returns().length).toBe(1);
      expect(returns()[0].amount).toBe(50);
      expect(bankAccounts()[0].balance).toBe(950);
      expect(bankUpdates).toBe(1);
    });

    it('does not record twice when a save is retried after a lost response', async () => {
      // The first attempt commits (row + balance together) but its response
      // is lost — the classic half-finished save.
      db.failRpcOnce = true;

      await expectAsync(recordReturn(RETURN_ID)).toBeRejected();
      expect(storedReturns().length).toBe(1);
      // The client never saw the response, so it never adopted the balance.
      expect(bankUpdates).toBe(0);
      expect(bankAccounts()[0].balance).toBe(1000);

      // The user taps Save again with the same id.
      await recordReturn(RETURN_ID);

      // The replay returns the stored row WITHOUT moving the balance again:
      // one record, one balance move — not two.
      expect(storedReturns().length).toBe(1);
      expect(returns().length).toBe(1);
      expect(bankUpdates).toBe(1);
      expect(db.tables['bank_accounts'][0]['balance']).toBe(950);
      expect(bankAccounts()[0].balance).toBe(950);
    });

    it('does not lose a credit when two tabs record against the same card', async () => {
      // The QA race: both tabs start from a card showing ₹500 and each
      // records a ₹100 receipt. The RPC applies deltas server-side, so the
      // final balance is ₹700 — an absolute write from a stale read would
      // show ₹600.
      db.tables['bank_accounts'] = [{ id: 'card-1', owner_id: 'u1', balance: 500 }];
      bankAccounts.set([{ id: 'card-1', balance: 500, bank_name: 'HDFC', is_primary: true }]);

      const tabA = service.record({
        id: 'race-a',
        held_person_id: 'held-1',
        direction: 'received',
        amount: 100,
        occurred_on: '2026-11-11',
        payment_mode: 'bank',
        bank_account_id: 'card-1',
      });
      const tabB = service.record({
        id: 'race-b',
        held_person_id: 'held-1',
        direction: 'received',
        amount: 100,
        occurred_on: '2026-11-11',
        payment_mode: 'bank',
        bank_account_id: 'card-1',
      });

      await Promise.all([tabA, tabB]);

      expect(db.tables['bank_accounts'][0]['balance']).toBe(700);
      expect(bankAccounts()[0].balance).toBe(700);
      expect(service.transactions().filter((r) => r.direction === 'received').length).toBe(3);
      // The legacy absolute write must never be used.
      expect((TestBed.inject(BankAccountsService) as any).update).not.toHaveBeenCalled();
    });

    it('adopts the server balance instead of adding to a stale local snapshot', async () => {
      // Another tab already moved the server row to ₹970; this tab's local
      // snapshot still shows ₹1000.
      db.tables['bank_accounts'] = [{ id: 'card-1', owner_id: 'u1', balance: 970 }];
      bankAccounts.set([{ id: 'card-1', balance: 1000, bank_name: 'HDFC', is_primary: true }]);

      await service.record({
        id: 'drift-1',
        held_person_id: 'held-1',
        direction: 'received',
        amount: 30,
        occurred_on: '2026-11-11',
        payment_mode: 'bank',
        bank_account_id: 'card-1',
      });

      // Server: 970 + 30 = 1000. Local adopts 1000 — not 1000 + 30 = 1030.
      expect(db.tables['bank_accounts'][0]['balance']).toBe(1000);
      expect(bankAccounts()[0].balance).toBe(1000);
    });
  });

  describe('BankAccountsService', () => {
    let service: BankAccountsService;
    let db: FakeDb;

    beforeEach(() => {
      db = { tables: {}, gates: {} };
      db.tables['bank_accounts'] = [
        {
          id: 'card-1',
          owner_id: 'u1',
          bank_name: 'HDFC',
          account_name: 'Primary',
          card_type: 'credit',
          payment_network: 'visa',
          card_number_masked: '4329',
          theme: 'blue',
          is_primary: true,
          balance: 1000,
          created_at: '2026-11-01T00:00:00.000Z',
        },
      ];
      localStorage.removeItem('rupa:u1:bank_accounts');

      const fake = createFakeSupabase(db);

      TestBed.configureTestingModule({
        providers: [
          BankAccountsService,
          {
            provide: AuthService,
            useValue: { isAuthenticated: signal(true), user: signal({ id: 'u1' }) },
          },
          { provide: SupabaseService, useValue: fake },
        ],
      });

      service = TestBed.inject(BankAccountsService);
    });

    it('does not revert a balance that was written while a load was in flight', async () => {
      await service.load();
      expect(service.bankAccounts()[0].balance).toBe(1000);

      const selectGate = deferred();
      db.gates['bank_accounts'] = { select: selectGate.promise };

      // A background refresh whose SELECT was issued before the write.
      const backgroundLoad = service.load();
      await flush();

      await service.update('card-1', { balance: 950 });
      expect(service.bankAccounts()[0].balance).toBe(950);

      selectGate.resolve();
      await backgroundLoad;

      expect(service.bankAccounts()[0].balance).toBe(950);
    });

    it('applyServerBalance adopts the given balance and ignores unknown accounts', async () => {
      await service.load();
      expect(service.bankAccounts()[0].balance).toBe(1000);

      service.applyServerBalance('card-1', 777);
      expect(service.bankAccounts()[0].balance).toBe(777);

      // An account this tab has never seen must not be invented locally.
      service.applyServerBalance('missing-card', 123);
      expect(service.bankAccounts().map((c) => c.id)).toEqual(['card-1']);
      expect(service.bankAccounts()[0].balance).toBe(777);
    });

    it('applyServerBalance wins over a load that was already in flight', async () => {
      await service.load();

      const selectGate = deferred();
      db.gates['bank_accounts'] = { select: selectGate.promise };

      // A refresh whose SELECT snapshot predates the balance the RPC wrote.
      const backgroundLoad = service.load();
      await flush();

      service.applyServerBalance('card-1', 777);

      selectGate.resolve();
      await backgroundLoad;

      // The stale snapshot must not roll the adopted balance back.
      expect(service.bankAccounts()[0].balance).toBe(777);
    });
  });
});
