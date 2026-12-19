import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MoneyHeldPerson, MoneyHeldTransaction } from '@core/models/domain.models';
import { AuthService } from '@core/platform/auth.service';
import { BankAccountsService } from './bank-accounts.service';
import { MoneyHeldService } from './money-held.service';
import { PeopleService } from './people.service';
import { SupabaseService } from '@core/platform/supabase.service';

describe('MoneyHeldService', () => {
  let service: MoneyHeldService;
  let mockSupabase: any;

  beforeEach(() => {
    mockSupabase = { client: { from: jasmine.createSpy(), rpc: jasmine.createSpy() } };

    TestBed.configureTestingModule({
      providers: [
        MoneyHeldService,
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: signal(false),
            user: signal({ id: 'u1' }),
          },
        },
        { provide: SupabaseService, useValue: mockSupabase },
        {
          provide: PeopleService,
          useValue: {
            people: signal([{ id: 'person-1', name: 'Aisha' }]),
          },
        },
        {
          provide: BankAccountsService,
          useValue: {
            bankAccounts: signal([]),
            // The legacy absolute-balance write. The racy path — must stay unused.
            update: jasmine.createSpy('update').and.resolveTo(),
            applyServerBalance: jasmine.createSpy('applyServerBalance').and.resolveTo(),
          },
        },
      ],
    });

    service = TestBed.inject(MoneyHeldService);
  });

  it('calculates each outstanding balance from received and returned records', () => {
    const heldPerson: MoneyHeldPerson = {
      id: 'held-1',
      owner_id: 'u1',
      person_id: 'person-1',
      created_at: '',
    };
    const records: MoneyHeldTransaction[] = [
      {
        id: 'received-1',
        owner_id: 'u1',
        held_person_id: 'held-1',
        direction: 'received',
        amount: 250,
        occurred_on: '2026-11-01',
        payment_mode: 'cash',
        bank_account_id: null,
        notes: 'Deposit',
        created_at: '',
      },
      {
        id: 'returned-1',
        owner_id: 'u1',
        held_person_id: 'held-1',
        direction: 'returned',
        amount: 75,
        occurred_on: '2026-11-02',
        payment_mode: 'cash',
        bank_account_id: null,
        notes: null,
        created_at: '',
      },
    ];

    (service as any)._heldPeople.set([heldPerson]);
    (service as any)._transactions.set(records);

    expect(service.balances()).toEqual([
      jasmine.objectContaining({
        name: 'Aisha',
        received: 250,
        returned: 75,
        outstanding: 175,
        records,
      }),
    ]);
    expect(service.totalHeld()).toBe(175);
    expect(service.peopleCount()).toBe(1);
  });

  it('rejects a return larger than the calculated outstanding balance', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    (service as any)._transactions.set([
      {
        id: 'received-1',
        owner_id: 'u1',
        held_person_id: 'held-1',
        direction: 'received',
        amount: 100,
        occurred_on: '2026-11-01',
        payment_mode: 'cash',
        bank_account_id: null,
        notes: null,
        created_at: '',
      },
    ]);

    await expectAsync(
      service.record({
        held_person_id: 'held-1',
        direction: 'returned',
        amount: 100.01,
      }),
    ).toBeRejectedWithError('Return amount cannot exceed the outstanding balance.');

    expect(mockSupabase.client.from).not.toHaveBeenCalled();
    expect(mockSupabase.client.rpc).not.toHaveBeenCalled();
  });

  it('writes received records through the atomic record_money_held RPC', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    const created: MoneyHeldTransaction = {
      id: 'received-2',
      owner_id: 'u1',
      held_person_id: 'held-1',
      direction: 'received',
      amount: 80,
      occurred_on: '2026-11-02',
      payment_mode: 'cash',
      bank_account_id: null,
      notes: 'For tickets',
      created_at: '',
    };
    mockSupabase.client.rpc.and.resolveTo({
      data: { transaction: created, bank_balance: null },
      error: null,
    });

    await service.record({
      held_person_id: 'held-1',
      direction: 'received',
      amount: 80,
      occurred_on: '2026-11-02',
      notes: 'For tickets',
    });

    expect(mockSupabase.client.rpc).toHaveBeenCalledWith(
      'record_money_held',
      jasmine.objectContaining({
        p_id: jasmine.any(String),
        p_owner_id: 'u1',
        p_held_person_id: 'held-1',
        p_direction: 'received',
        p_amount: 80,
        p_payment_mode: 'cash',
        p_bank_account_id: null,
        p_notes: 'For tickets',
      }),
    );
    expect(service.transactions()[0]).toEqual(created);
  });

  it('adopts the balance returned by the RPC instead of writing an absolute value', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    const created: MoneyHeldTransaction = {
      id: 'received-bank',
      owner_id: 'u1',
      held_person_id: 'held-1',
      direction: 'received',
      amount: 100,
      occurred_on: '2026-11-11',
      payment_mode: 'bank',
      bank_account_id: 'card-1',
      notes: null,
      created_at: '',
    };
    // The server reports the post-delta balance; the client must adopt it as
    // ground truth rather than re-deriving it from its own snapshot.
    mockSupabase.client.rpc.and.resolveTo({
      data: { transaction: created, bank_balance: 600 },
      error: null,
    });

    await service.record({
      held_person_id: 'held-1',
      direction: 'received',
      amount: 100,
      payment_mode: 'bank',
      bank_account_id: 'card-1',
    });

    expect(mockSupabase.client.rpc).toHaveBeenCalledWith(
      'record_money_held',
      jasmine.objectContaining({ p_bank_account_id: 'card-1', p_payment_mode: 'bank' }),
    );
    // No absolute-balance write — the racy path must never be taken.
    const bankAccounts = TestBed.inject(BankAccountsService) as any;
    expect(bankAccounts.update).not.toHaveBeenCalled();
    expect(mockSupabase.client.rpc.calls.mostRecent().args[1].balance).toBeUndefined();
    expect(bankAccounts.applyServerBalance).toHaveBeenCalledWith('card-1', 600);
  });

  it('leaves the local list untouched when the record RPC fails', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    mockSupabase.client.rpc.and.resolveTo({ data: null, error: { message: 'network down' } });

    await expectAsync(
      service.record({
        held_person_id: 'held-1',
        direction: 'received',
        amount: 100,
      }),
    ).toBeRejected();

    expect(service.transactions()).toEqual([]);
    // A non-guard failure is not the over-return case: no state refresh.
    expect(mockSupabase.client.from).not.toHaveBeenCalled();
    const bankAccounts = TestBed.inject(BankAccountsService) as any;
    expect(bankAccounts.applyServerBalance).not.toHaveBeenCalled();
  });

  /**
   * Chainable query builder that resolves to `tables[table]` when awaited —
   * enough of the PostgREST surface for load()'s `.select().order().order()`.
   */
  function mockLoadQueries(tables: Record<string, unknown[]>): void {
    mockSupabase.client.from.and.callFake((table: string) => {
      const result = { data: tables[table] ?? [], error: null };
      const chain: any = {};
      chain.select = () => chain;
      chain.order = () => chain;
      chain.then = (resolve: any) => Promise.resolve(result).then(resolve);
      return chain;
    });
  }

  const GUARD_ERROR = {
    code: 'P0001',
    message: 'Returned amount cannot exceed money received for this person',
  };

  it('refreshes state and shows a clear message when the guard rejects a return', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    const received: MoneyHeldTransaction = {
      id: 'received-1',
      owner_id: 'u1',
      held_person_id: 'held-1',
      direction: 'received',
      amount: 100,
      occurred_on: '2026-11-01',
      payment_mode: 'cash',
      bank_account_id: null,
      notes: null,
      created_at: '',
    };
    (service as any)._transactions.set([received]);

    // load() short-circuits while signed out; this test needs it to query.
    (TestBed.inject(AuthService) as any).isAuthenticated.set(true);

    // The database rejects: another tab already returned the full balance.
    mockSupabase.client.rpc.and.resolveTo({ data: null, error: GUARD_ERROR });

    // Server truth after the race: the other tab's ₹100 return landed.
    mockLoadQueries({
      money_held_people: [{ id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' }],
      money_held_transactions: [
        received,
        {
          id: 'returned-other-tab',
          owner_id: 'u1',
          held_person_id: 'held-1',
          direction: 'returned',
          amount: 100,
          occurred_on: '2026-12-08',
          payment_mode: 'cash',
          bank_account_id: null,
          notes: null,
          created_at: '',
        },
      ],
    });

    await expectAsync(
      service.record({ held_person_id: 'held-1', direction: 'returned', amount: 100 }),
    ).toBeRejectedWithError(
      'The outstanding balance changed — please check the amount and try again.',
    );

    // The stale snapshot was replaced with server truth, so the next attempt
    // fails fast in the pre-check instead of repeating the doomed save.
    expect(service.balanceFor('held-1')).toBe(0);
    // The amount no longer fits — exactly one attempt, no blind retry.
    expect(mockSupabase.client.rpc).toHaveBeenCalledTimes(1);
  });

  it('retries once when the amount still fits after refreshing', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    const received: MoneyHeldTransaction = {
      id: 'received-1',
      owner_id: 'u1',
      held_person_id: 'held-1',
      direction: 'received',
      amount: 100,
      occurred_on: '2026-11-01',
      payment_mode: 'cash',
      bank_account_id: null,
      notes: null,
      created_at: '',
    };
    (service as any)._transactions.set([received]);

    (TestBed.inject(AuthService) as any).isAuthenticated.set(true);

    const created: MoneyHeldTransaction = {
      id: 'ret-1',
      owner_id: 'u1',
      held_person_id: 'held-1',
      direction: 'returned',
      amount: 100,
      occurred_on: '2026-12-08',
      payment_mode: 'cash',
      bank_account_id: null,
      notes: null,
      created_at: '',
    };
    // First attempt is rejected, then the conflicting write turns out to be
    // gone — the refresh shows the balance still covers the amount.
    mockSupabase.client.rpc.and.returnValues(
      { data: null, error: GUARD_ERROR },
      { data: { transaction: created, bank_balance: null }, error: null },
    );
    mockLoadQueries({
      money_held_people: [{ id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' }],
      money_held_transactions: [received],
    });

    const saved = await service.record({
      id: 'ret-1',
      held_person_id: 'held-1',
      direction: 'returned',
      amount: 100,
    });

    expect(saved).toEqual(created);
    expect(mockSupabase.client.rpc).toHaveBeenCalledTimes(2);
    // Both attempts carried the same id, so a replay can never double-record.
    expect(mockSupabase.client.rpc.calls.all().map((call: any) => call.args[1].p_id)).toEqual([
      'ret-1',
      'ret-1',
    ]);
    expect(service.transactions()[0].id).toBe('ret-1');
  });

  it('restores the record locally when the delete RPC fails', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    const record: MoneyHeldTransaction = {
      id: 'received-1',
      owner_id: 'u1',
      held_person_id: 'held-1',
      direction: 'received',
      amount: 100,
      occurred_on: '2026-11-01',
      payment_mode: 'cash',
      bank_account_id: null,
      notes: null,
      created_at: '',
    };
    (service as any)._transactions.set([record]);
    mockSupabase.client.rpc.and.resolveTo({ data: null, error: { message: 'network down' } });

    await expectAsync(service.delete(record)).toBeRejected();

    expect(service.transactions().map((r) => r.id)).toEqual(['received-1']);
  });

  it('deletes through the atomic delete_money_held RPC', async () => {
    (service as any)._heldPeople.set([
      { id: 'held-1', owner_id: 'u1', person_id: 'person-1', created_at: '' },
    ]);
    const records: MoneyHeldTransaction[] = [
      {
        id: 'received-1',
        owner_id: 'u1',
        held_person_id: 'held-1',
        direction: 'received',
        amount: 100,
        occurred_on: '2026-11-01',
        payment_mode: 'cash',
        bank_account_id: null,
        notes: null,
        created_at: '',
      },
      {
        id: 'received-2',
        owner_id: 'u1',
        held_person_id: 'held-1',
        direction: 'received',
        amount: 50,
        occurred_on: '2026-11-02',
        payment_mode: 'cash',
        bank_account_id: null,
        notes: null,
        created_at: '',
      },
      {
        id: 'returned-1',
        owner_id: 'u1',
        held_person_id: 'held-1',
        direction: 'returned',
        amount: 100,
        occurred_on: '2026-11-03',
        payment_mode: 'cash',
        bank_account_id: null,
        notes: null,
        created_at: '',
      },
    ];
    (service as any)._transactions.set(records);
    mockSupabase.client.rpc.and.resolveTo({
      data: { deleted: true, bank_balance: null },
      error: null,
    });

    await service.delete(records[1]);

    expect(mockSupabase.client.rpc).toHaveBeenCalledWith('delete_money_held', {
      p_id: 'received-2',
    });
    // The racy two-step (balance write first, row delete second) is gone.
    const bankAccounts = TestBed.inject(BankAccountsService) as any;
    expect(bankAccounts.update).not.toHaveBeenCalled();
    expect(service.transactions().map((record) => record.id)).toEqual(['received-1', 'returned-1']);
  });
});
