import { TestBed } from '@angular/core/testing';
import { TransactionsService } from './transactions.service';
import { AuthService } from '@core/platform/auth.service';
import { SupabaseService } from '@core/platform/supabase.service';
import { CategoriesService } from './categories.service';
import { BankAccountsService } from './bank-accounts.service';
import { signal } from '@angular/core';

describe('TransactionsService', () => {
  let service: TransactionsService;
  let mockSupabase: any;
  let mockAuth: any;
  let mockBankAccountsService: any;
  const isAuthSignal = signal(true);

  beforeEach(() => {
    isAuthSignal.set(true);
    mockAuth = {
      isAuthenticated: isAuthSignal,
      user: signal({ id: 'u1' }),
    };

    mockBankAccountsService = {
      primaryAccount: signal(null),
      bankAccounts: signal([{ id: 'bank_1', balance: 500 }]),
      update: jasmine.createSpy().and.resolveTo({ id: 'bank_1', balance: 600 }),
    };

    const mockQueryBuilder: any = {};
    mockQueryBuilder.select = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.insert = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.update = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.delete = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.eq = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.maybeSingle = jasmine.createSpy().and.resolveTo({ data: null, error: null });
    mockQueryBuilder.single = jasmine
      .createSpy()
      .and.resolveTo({ data: { id: 'tx_1', amount: 100, direction: 'in' }, error: null });
    mockQueryBuilder.order = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.range = jasmine.createSpy().and.returnValue(mockQueryBuilder);
    mockQueryBuilder.limit = jasmine.createSpy().and.resolveTo({ data: [], error: null });

    mockSupabase = {
      client: {
        from: jasmine.createSpy().and.returnValue(mockQueryBuilder),
      },
    };

    TestBed.configureTestingModule({
      providers: [
        TransactionsService,
        { provide: AuthService, useValue: mockAuth },
        { provide: SupabaseService, useValue: mockSupabase },
        { provide: CategoriesService, useValue: { categories: signal([]) } },
        { provide: BankAccountsService, useValue: mockBankAccountsService },
      ],
    });

    service = TestBed.inject(TransactionsService);
  });

  it('should identify opening balance by source: opening', async () => {
    mockSupabase.client.from.and.returnValue({
      select: () => ({
        eq: () => ({
          or: () => ({
            order: () =>
              Promise.resolve({
                data: [{ amount: 250, direction: 'in' }],
                error: null,
              }),
          }),
        }),
      }),
    });

    await service.loadOpeningBalance();
    expect(service.openingBalance()).toBe(250);
  });

  it('should await bank accounts update on transaction creation', async () => {
    await service.create({
      amount: 100,
      direction: 'in',
      payment_mode: 'bank',
      bank_account_id: 'bank_1',
    });

    expect(mockBankAccountsService.update).toHaveBeenCalledWith('bank_1', { balance: 600 });
  });

  it('sends the caller-supplied idempotency key to the create RPC', async () => {
    const created = {
      id: 'req-1',
      owner_id: 'u1',
      occurred_on: '2026-12-08',
      amount: 100,
      direction: 'out',
      category_id: null,
      notes: null,
      source: 'manual',
      source_ref_id: null,
      payment_mode: 'cash',
      bank_account_id: null,
      created_at: '2026-12-08T00:00:00.000Z',
    };
    mockSupabase.client.rpc = jasmine
      .createSpy('rpc')
      .and.resolveTo({ data: [created], error: null });

    const tx = await service.create({
      amount: 100,
      direction: 'out',
      payment_mode: 'cash',
      idempotency_key: 'req-1',
    });

    expect(mockSupabase.client.rpc).toHaveBeenCalledWith(
      'create_transaction_with_balance_update',
      jasmine.objectContaining({ p_request_id: 'req-1' }),
    );
    // The returned row is adopted locally exactly once, as with any create.
    expect(tx.id).toBe('req-1');
    expect(service.transactions()[0].id).toBe('req-1');
  });

  it('sends a null request id when the caller has no idempotency key', async () => {
    mockSupabase.client.rpc = jasmine.createSpy('rpc').and.resolveTo({
      data: [
        {
          id: 'tx_fresh',
          owner_id: 'u1',
          occurred_on: '2026-12-08',
          amount: 100,
          direction: 'out',
          category_id: null,
          notes: null,
          source: 'manual',
          source_ref_id: null,
          payment_mode: 'cash',
          bank_account_id: null,
          created_at: '',
        },
      ],
      error: null,
    });

    await service.create({ amount: 100, direction: 'out', payment_mode: 'cash' });

    // No key from the caller: the database mints the row id itself, so
    // callers that do not opt in keep their previous behaviour exactly.
    expect(mockSupabase.client.rpc).toHaveBeenCalledWith(
      'create_transaction_with_balance_update',
      jasmine.objectContaining({ p_request_id: null }),
    );
  });

  it('monthly received excludes the opening balance', () => {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const today = `${now.getFullYear()}-${mm}-${dd}`;

    (service as any)._stats.set([
      {
        id: 'tx_open',
        owner_id: 'u1',
        occurred_on: today,
        amount: 10000,
        direction: 'in',
        category_id: null,
        notes: null,
        source: 'opening',
        source_ref_id: null,
        payment_mode: 'cash',
        bank_account_id: null,
        created_at: '',
      },
      {
        id: 'tx_salary',
        owner_id: 'u1',
        occurred_on: today,
        amount: 2000,
        direction: 'in',
        category_id: null,
        notes: null,
        source: 'manual',
        source_ref_id: null,
        payment_mode: 'cash',
        bank_account_id: null,
        created_at: '',
      },
    ]);

    // The dashboard's periodStats is aligned to this figure: an opening
    // balance is a starting position, never income for the period.
    expect(service.monthly().received).toBe(2000);
  });

  it('should keep wallet spending under wallet history management', async () => {
    (service as any)._transactions.set([
      {
        id: 'wallet-spend-1',
        owner_id: 'u1',
        occurred_on: '2026-11-03',
        amount: 40,
        direction: 'out',
        category_id: 'food',
        notes: null,
        source: 'wallet_spend',
        source_ref_id: 'wallet-entry-1',
        payment_mode: 'cash',
        bank_account_id: null,
        wallet_id: 'wallet-1',
        created_at: '2026-11-03T00:00:00.000Z',
      },
    ]);

    await expectAsync(service.delete('wallet-spend-1')).toBeRejectedWithError(
      'Linked entries must be managed from their dedicated screen.',
    );
  });

  describe('delete() debt consistency', () => {
    const debtTx = {
      id: 'tx_debt_1',
      owner_id: 'u1',
      occurred_on: '2026-12-01',
      amount: 40,
      direction: 'out',
      category_id: null,
      notes: 'loan payment',
      source: 'cash',
      source_ref_id: 'd1',
      payment_mode: 'cash',
      bank_account_id: null,
      created_at: '2026-12-01T00:00:00.000Z',
    } as any;

    /** Generic thenable query builder for tables the test does not care about. */
    const fallbackBuilder = (): any => {
      const b: any = {};
      for (const m of [
        'select',
        'insert',
        'update',
        'delete',
        'eq',
        'neq',
        'or',
        'in',
        'order',
        'range',
        'limit',
      ]) {
        b[m] = jasmine.createSpy(m).and.returnValue(b);
      }
      b.maybeSingle = () => Promise.resolve({ data: null, error: null });
      b.single = () => Promise.resolve({ data: null, error: null });
      b.then = (onFulfilled: any, onRejected: any) =>
        Promise.resolve({ data: [], error: null }).then(onFulfilled, onRejected);
      return b;
    };

    const seed = () => {
      (service as any)._transactions.set([debtTx]);
      (service as any)._stats.set([debtTx]);
      (service as any)._balance.set(0);
    };

    it('rolls back fully when the atomic delete RPC fails', async () => {
      seed();

      const debtPaymentsDelete = jasmine.createSpy('debtPaymentsDelete');
      const rpc = jasmine
        .createSpy('rpc')
        .and.resolveTo({ error: { message: 'network error', code: '57P01' } });
      mockSupabase.client.rpc = rpc;
      mockSupabase.client.from = jasmine.createSpy().and.callFake((table: string) => {
        if (table === 'debt_payments') {
          return {
            select: () => ({
              eq: () => Promise.resolve({ data: [{ debt_id: 'd1' }], error: null }),
            }),
            delete: debtPaymentsDelete,
          };
        }
        return fallbackBuilder();
      });

      await expectAsync(service.delete('tx_debt_1')).toBeRejected();

      expect(rpc).toHaveBeenCalledWith('delete_transaction_with_balance_update', {
        p_transaction_id: 'tx_debt_1',
      });
      // Nothing debt-related may be written before the atomic RPC succeeds —
      // the DB cascade/trigger inside the RPC owns that cleanup.
      expect(debtPaymentsDelete).not.toHaveBeenCalled();
      // Local state fully restored so UI matches the untouched database.
      expect(service.transactions().map((t) => t.id)).toEqual(['tx_debt_1']);
      expect(service.balance()).toBe(0);
    });

    it('runs the atomic RPC first, then reconciles debt outstanding from ground truth', async () => {
      seed();

      const calls: string[] = [];
      const debtPaymentsDelete = jasmine.createSpy('debtPaymentsDelete');
      const updateDebt = jasmine
        .createSpy('updateDebt')
        .and.returnValue(Promise.resolve({ error: null }));

      mockSupabase.client.rpc = jasmine.createSpy('rpc').and.callFake(() => {
        calls.push('rpc');
        return Promise.resolve({ error: null });
      });
      mockSupabase.client.from = jasmine.createSpy().and.callFake((table: string) => {
        if (table === 'debt_payments') {
          return {
            select: (cols: string) => ({
              eq: () => {
                calls.push(cols === 'debt_id' ? 'read-debt-payments' : 'read-remaining-payments');
                return Promise.resolve({
                  data: cols === 'debt_id' ? [{ debt_id: 'd1' }] : [{ amount: 40 }],
                  error: null,
                });
              },
            }),
            delete: debtPaymentsDelete,
          };
        }
        if (table === 'debts') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () => {
                  calls.push('read-debt-principal');
                  return Promise.resolve({ data: { principal: 100 }, error: null });
                },
              }),
              order: () => Promise.resolve({ data: [], error: null }),
            }),
            update: (patch: Record<string, unknown>) => {
              calls.push('update-debt');
              updateDebt(patch);
              return { eq: () => Promise.resolve({ error: null }) };
            },
          };
        }
        return fallbackBuilder();
      });

      await service.delete('tx_debt_1');

      // The lookup must precede the RPC (rows are gone afterwards)…
      expect(calls.indexOf('read-debt-payments')).toBeLessThan(calls.indexOf('rpc'));
      // …and the debt write must happen strictly AFTER the atomic delete.
      expect(calls.indexOf('update-debt')).toBeGreaterThan(calls.indexOf('rpc'));
      // Payment rows are removed by the DB cascade inside the RPC, never by
      // client-side deletes that could outlive a failed RPC.
      expect(debtPaymentsDelete).not.toHaveBeenCalled();
      // principal 100 − remaining payments 40 = 60 outstanding, reopened.
      expect(updateDebt).toHaveBeenCalledWith({ outstanding: 60, closed_on: null });
      expect(service.transactions()).toEqual([]);
    });

    it('still succeeds when post-delete debt reconciliation fails', async () => {
      seed();

      mockSupabase.client.rpc = jasmine.createSpy('rpc').and.resolveTo({ error: null });
      mockSupabase.client.from = jasmine.createSpy().and.callFake((table: string) => {
        if (table === 'debt_payments') {
          return {
            select: () => ({
              eq: () => Promise.resolve({ data: [{ debt_id: 'd1' }], error: null }),
            }),
            delete: jasmine.createSpy('debtPaymentsDelete'),
          };
        }
        if (table === 'debts') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () => Promise.reject(new Error('read failed')),
              }),
              order: () => Promise.resolve({ data: [], error: null }),
            }),
            update: () => ({ eq: () => Promise.resolve({ error: null }) }),
          };
        }
        return fallbackBuilder();
      });

      // The transaction IS deleted at this point, so a reconciliation failure
      // must not reject (which would restore a phantom row in the UI).
      await expectAsync(service.delete('tx_debt_1')).toBeResolved();
      expect(service.transactions()).toEqual([]);
    });
  });
});
