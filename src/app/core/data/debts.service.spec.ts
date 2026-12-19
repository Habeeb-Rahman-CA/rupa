import { TestBed } from '@angular/core/testing';
import { DebtsService } from './debts.service';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';
import { TransactionsService } from './transactions.service';
import { signal } from '@angular/core';

describe('DebtsService', () => {
  let service: DebtsService;
  let mockSupabase: any;
  let mockAuth: any;
  let mockTxService: any;
  let mockQueryBuilder: any;
  const isAuthSignal = signal(true);

  beforeEach(() => {
    isAuthSignal.set(true);
    mockAuth = {
      isAuthenticated: isAuthSignal,
      user: signal({ id: 'user_1' }),
    };

    mockTxService = {
      create: jasmine.createSpy().and.resolveTo({ id: 'tx_123' }),
      delete: jasmine.createSpy().and.resolveTo(),
      refresh: jasmine.createSpy().and.resolveTo(),
    };

    mockQueryBuilder = {};
    mockQueryBuilder.select = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.insert = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.update = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.delete = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.eq = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.single = jasmine
      .createSpy()
      .and.resolveTo({ data: { id: 'debt_1' }, error: null });
    mockQueryBuilder.order = jasmine.createSpy().and.resolveTo({ data: [], error: null });

    mockSupabase = {
      client: {
        from: jasmine.createSpy().and.returnValue(mockQueryBuilder),
      },
    };

    TestBed.configureTestingModule({
      providers: [
        DebtsService,
        { provide: AuthService, useValue: mockAuth },
        { provide: SupabaseService, useValue: mockSupabase },
        { provide: TransactionsService, useValue: mockTxService },
      ],
    });

    service = TestBed.inject(DebtsService);
  });

  it('should rollback created debt and transaction if linking source_ref_id fails in create()', async () => {
    // Mock linking error
    let updateCallCount = 0;
    mockSupabase.client.from.and.callFake((table: string) => {
      if (table === 'transactions') {
        return {
          update: () => ({
            eq: () => Promise.resolve({ error: new Error('Linking failed') }),
          }),
        };
      }
      return {
        insert: () => ({
          select: () => ({
            single: () => Promise.resolve({ data: { id: 'debt_99' }, error: null }),
          }),
        }),
        delete: () => ({
          eq: () => Promise.resolve({ error: null }),
        }),
      };
    });

    try {
      await service.create({
        person_id: 'p1',
        direction: 'they_owe',
        amount: 50,
      });
      fail('Expected create() to throw');
    } catch (err: any) {
      expect(err.message).toBe('Linking failed');
    }

    expect(mockTxService.delete).toHaveBeenCalledWith('tx_123');
  });

  it('should delete linked transactions prior to deleting debt row in delete()', async () => {
    (service as any)._debts.set([{ id: 'debt_1', principal: 100, outstanding: 100 }]);

    const callOrder: string[] = [];
    mockTxService.delete.and.callFake(async () => {
      callOrder.push('delete_tx');
    });

    mockSupabase.client.from.and.callFake((table: string) => {
      if (table === 'transactions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ data: [{ id: 'tx_link_1' }] }),
            }),
          }),
        };
      }
      return {
        delete: () => ({
          eq: () => {
            callOrder.push('delete_debt');
            return Promise.resolve({ error: null });
          },
        }),
      };
    });

    await service.delete('debt_1');

    expect(callOrder).toEqual(['delete_tx', 'delete_debt']);
  });

  function debtFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: 'debt_1',
      owner_id: 'user_1',
      person_id: 'p1',
      direction: 'they_owe',
      principal: 100,
      outstanding: 100,
      reason: null,
      opened_on: '2026-11-01',
      closed_on: null,
      created_at: '2026-11-01T00:00:00+00:00',
      ...overrides,
    };
  }

  it('records the payment and adopts the balance read back from the database', async () => {
    (service as any)._debts.set([debtFixture()]);

    const insertSpy = jasmine.createSpy('insert').and.resolveTo({ error: null });
    // The old absolute-balance write. The racy path — must stay unused.
    const debtsUpdateSpy = jasmine.createSpy('debts update');
    const serverDebt = debtFixture({ outstanding: 40 });
    let selected: string | null = null;

    mockSupabase.client.from.and.callFake((table: string) => {
      if (table === 'debt_payments') return { insert: insertSpy };
      if (table === 'debts') {
        return {
          update: debtsUpdateSpy,
          select: (columns: string) => {
            selected = columns;
            return {
              order: () => Promise.resolve({ data: [], error: null }),
              eq: () => ({
                maybeSingle: () => Promise.resolve({ data: serverDebt, error: null }),
              }),
            };
          },
        };
      }
      return mockQueryBuilder;
    });

    await service.addPayment({ debt_id: 'debt_1', amount: 60 });

    expect(insertSpy).toHaveBeenCalled();
    expect(insertSpy.calls.mostRecent().args[0]).toEqual(
      jasmine.objectContaining({ debt_id: 'debt_1', amount: 60, transaction_id: 'tx_123' }),
    );
    // The balance is moved by the database trigger now — the client must
    // never write an absolute outstanding value computed from a local read.
    expect(debtsUpdateSpy).not.toHaveBeenCalled();
    expect(selected).toContain('outstanding');
    expect(service.debts()[0].outstanding).toBe(40);
    expect(mockTxService.refresh).toHaveBeenCalled();
  });

  it('rolls back the linked transaction when the database rejects the payment', async () => {
    (service as any)._debts.set([debtFixture()]);

    const rejection = {
      message: 'Payment is larger than the outstanding amount.',
      code: 'P0001',
    };
    const insertSpy = jasmine.createSpy('insert').and.resolveTo({ error: rejection });
    let readBack = false;

    mockSupabase.client.from.and.callFake((table: string) => {
      if (table === 'debt_payments') return { insert: insertSpy };
      if (table === 'debts') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => {
                readBack = true;
                return Promise.resolve({ data: null, error: null });
              },
            }),
          }),
        };
      }
      return mockQueryBuilder;
    });

    let thrown: any = null;
    try {
      await service.addPayment({ debt_id: 'debt_1', amount: 60 });
      fail('Expected addPayment() to throw');
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBe(rejection);
    // Only the linked transaction needs undoing: the payment row and the
    // balance were rejected together by the database.
    expect(mockTxService.delete).toHaveBeenCalledWith('tx_123');
    expect(readBack).toBeFalse();
    expect(service.debts()[0].outstanding).toBe(100);
  });

  it('keeps a committed payment successful even when the read-back fails', async () => {
    (service as any)._debts.set([debtFixture()]);

    const insertSpy = jasmine.createSpy('insert').and.resolveTo({ error: null });

    mockSupabase.client.from.and.callFake((table: string) => {
      if (table === 'debt_payments') return { insert: insertSpy };
      if (table === 'debts') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: null, error: { message: 'network down' } }),
            }),
          }),
        };
      }
      return mockQueryBuilder;
    });

    // Pays the debt off (₹100 of ₹100) — must resolve: the payment and its
    // balance movement are already committed, and surfacing an error would
    // tempt the user into recording it twice.
    await service.addPayment({ debt_id: 'debt_1', amount: 100 });

    expect(service.debts()[0].outstanding).toBe(0);
    expect(service.debts()[0].closed_on).toBeTruthy();
    expect(mockTxService.delete).not.toHaveBeenCalled();
    expect(mockTxService.refresh).toHaveBeenCalled();
  });

  it('fails fast without writing anything when the payment exceeds the local outstanding', async () => {
    (service as any)._debts.set([debtFixture()]);
    mockSupabase.client.from.calls.reset();

    let thrown: any = null;
    try {
      await service.addPayment({ debt_id: 'debt_1', amount: 200 });
      fail('Expected addPayment() to throw');
    } catch (err) {
      thrown = err;
    }

    expect(thrown?.message).toBe('Payment is larger than the outstanding amount.');
    expect(mockTxService.create).not.toHaveBeenCalled();
    expect(mockSupabase.client.from).not.toHaveBeenCalled();
  });
});
