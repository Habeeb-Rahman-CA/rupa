import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MoneyHeldPerson, MoneyHeldTransaction } from '../models/domain.models';
import { AuthService } from './auth.service';
import { BankAccountsService } from './bank-accounts.service';
import { MoneyHeldService } from './money-held.service';
import { PeopleService } from './people.service';
import { SupabaseService } from './supabase.service';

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
    const bankAccounts = TestBed.inject(BankAccountsService) as any;
    expect(bankAccounts.applyServerBalance).not.toHaveBeenCalled();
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
