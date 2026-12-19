import { TestBed } from '@angular/core/testing';

import { AiChatToolExecutorService } from './ai-chat-tool-executor.service';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { BudgetsService } from '@core/data/budgets.service';
import { CategoriesService } from '@core/data/categories.service';
import { DebtsService } from '@core/data/debts.service';
import { InterestService } from '@core/data/interest.service';
import { MoneyHeldService } from '@core/data/money-held.service';
import { PeopleService } from '@core/data/people.service';
import { SubscriptionsService } from '@core/data/subscriptions.service';
import { TransactionsService } from '@core/data/transactions.service';
import { TransfersService } from '@core/data/transfers.service';
import { WalletsService } from '@core/data/wallets.service';
import { todayIso } from '@shared/utils/budget-utils';
import {
  BankAccount,
  Category,
  InterestEntry,
  MoneyHeldTransaction,
  Person,
  Transaction,
  Wallet,
} from '@core/models/domain.models';

const OWNER = 'user-1';
const NOW = '2026-01-01T00:00:00.000Z';

function tx(partial: Partial<Transaction> & { id: string }): Transaction {
  return {
    owner_id: OWNER,
    occurred_on: '2026-06-01',
    amount: 100,
    direction: 'out',
    category_id: null,
    notes: null,
    source: 'manual',
    source_ref_id: null,
    payment_mode: 'cash',
    bank_account_id: null,
    created_at: NOW,
    ...partial,
  };
}

function category(partial: Partial<Category> & { id: string; name: string }): Category {
  return { owner_id: OWNER, kind: 'expense', created_at: NOW, ...partial };
}

function wallet(partial: Partial<Wallet> & { id: string; name: string }): Wallet {
  return {
    owner_id: OWNER,
    theme: 'blue',
    initial_balance: 0,
    balance: 0,
    minimum_balance: 0,
    version: 1,
    created_at: NOW,
    ...partial,
  };
}

function person(partial: Partial<Person> & { id: string; name: string }): Person {
  return { owner_id: OWNER, phone: null, notes: null, created_at: NOW, ...partial };
}

function bankAccount(partial: Partial<BankAccount> & { id: string }): BankAccount {
  return {
    owner_id: OWNER,
    bank_name: 'HDFC',
    account_name: 'Savings',
    card_type: 'debit',
    payment_network: 'visa',
    card_number_masked: '**** 1234',
    expiry_date: '12/30',
    cardholder_name: 'Habeeb Rahman',
    theme: 'blue',
    created_at: NOW,
    ...partial,
  };
}

function heldRecord(partial: Partial<MoneyHeldTransaction> & { id: string }): MoneyHeldTransaction {
  return {
    owner_id: OWNER,
    held_person_id: 'held-1',
    direction: 'received',
    amount: 50,
    occurred_on: '2026-06-02',
    payment_mode: 'cash',
    bank_account_id: null,
    notes: null,
    created_at: NOW,
    ...partial,
  };
}

function interestEntry(partial: Partial<InterestEntry> & { id: string }): InterestEntry {
  return {
    owner_id: OWNER,
    bank_account_id: 'bank-1',
    occurred_on: '2026-06-03',
    amount: 30,
    stage: 'received',
    notes: null,
    created_at: NOW,
    updated_at: NOW,
    ...partial,
  };
}

interface Mocks {
  transactions: {
    transactions: jasmine.Spy;
    statsTransactions: jasmine.Spy;
    refresh: jasmine.Spy;
    create: jasmine.Spy;
    delete: jasmine.Spy;
  };
  categories: { categories: jasmine.Spy; create: jasmine.Spy; delete: jasmine.Spy };
  wallets: {
    wallets: jasmine.Spy;
    create: jasmine.Spy;
    createTransaction: jasmine.Spy;
    deleteWallet: jasmine.Spy;
  };
  people: { people: jasmine.Spy; create: jasmine.Spy; delete: jasmine.Spy };
  bankAccounts: { bankAccounts: jasmine.Spy };
  moneyHeld: {
    balances: jasmine.Spy;
    heldPeople: jasmine.Spy;
    record: jasmine.Spy;
    delete: jasmine.Spy;
  };
  interest: {
    entries: jasmine.Spy;
    disposals: jasmine.Spy;
    pendingBalance: jasmine.Spy;
    createEntry: jasmine.Spy;
    recordDisposal: jasmine.Spy;
    deleteEntry: jasmine.Spy;
  };
  debts: { debts: jasmine.Spy; create: jasmine.Spy; addPayment: jasmine.Spy; delete: jasmine.Spy };
  budgets: { budgets: jasmine.Spy; create: jasmine.Spy; update: jasmine.Spy; delete: jasmine.Spy };
  transfers: { transfers: jasmine.Spy; create: jasmine.Spy; delete: jasmine.Spy };
  subscriptions: {
    subscriptions: jasmine.Spy;
    create: jasmine.Spy;
    update: jasmine.Spy;
    delete: jasmine.Spy;
  };
}

interface Fixture {
  svc: AiChatToolExecutorService;
  mocks: Mocks;
}

function configure(data: {
  transactions?: Transaction[];
  categories?: Category[];
  wallets?: Wallet[];
  people?: Person[];
  bankAccounts?: BankAccount[];
  heldRecords?: MoneyHeldTransaction[];
  interestEntries?: InterestEntry[];
  interestDisposed?: number;
}): Fixture {
  const mocks: Mocks = {
    transactions: {
      transactions: jasmine.createSpy('transactions').and.returnValue(data.transactions ?? []),
      statsTransactions: jasmine
        .createSpy('statsTransactions')
        .and.returnValue(data.transactions ?? []),
      refresh: jasmine.createSpy('refresh').and.resolveTo(undefined),
      create: jasmine
        .createSpy('create')
        .and.callFake((input: Record<string, unknown>) =>
          Promise.resolve(tx({ id: 'tx-new', ...input })),
        ),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
    categories: {
      categories: jasmine.createSpy('categories').and.returnValue(data.categories ?? []),
      create: jasmine
        .createSpy('create')
        .and.callFake((name: string, kind: 'expense' | 'income' | 'savings') =>
          Promise.resolve(category({ id: 'cat-new', name, kind })),
        ),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
    wallets: {
      wallets: jasmine.createSpy('wallets').and.returnValue(data.wallets ?? []),
      create: jasmine
        .createSpy('create')
        .and.callFake((input: Partial<Wallet>) =>
          Promise.resolve(wallet({ ...input, id: 'w-new', name: input.name ?? 'New wallet' })),
        ),
      createTransaction: jasmine.createSpy('createTransaction').and.resolveTo({}),
      deleteWallet: jasmine.createSpy('deleteWallet').and.resolveTo(undefined),
    },
    people: {
      people: jasmine.createSpy('people').and.returnValue(data.people ?? []),
      create: jasmine.createSpy('create').and.resolveTo(person({ id: 'p-new', name: 'New' })),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
    bankAccounts: {
      bankAccounts: jasmine.createSpy('bankAccounts').and.returnValue(data.bankAccounts ?? []),
    },
    moneyHeld: {
      balances: jasmine.createSpy('balances').and.returnValue([
        {
          id: 'held-1',
          personId: 'p-1',
          name: 'Ayesha',
          received: 100,
          returned: 40,
          outstanding: 60,
          records: data.heldRecords ?? [],
        },
      ]),
      heldPeople: jasmine.createSpy('heldPeople').and.returnValue([]),
      record: jasmine.createSpy('record').and.resolveTo({}),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
    interest: {
      entries: jasmine.createSpy('entries').and.returnValue(data.interestEntries ?? []),
      disposals: jasmine.createSpy('disposals').and.returnValue([]),
      pendingBalance: jasmine
        .createSpy('pendingBalance')
        .and.returnValue(data.interestDisposed ?? 0),
      createEntry: jasmine.createSpy('createEntry').and.resolveTo({}),
      recordDisposal: jasmine.createSpy('recordDisposal').and.resolveTo([]),
      deleteEntry: jasmine.createSpy('deleteEntry').and.resolveTo(undefined),
    },
    debts: {
      debts: jasmine.createSpy('debts').and.returnValue([]),
      create: jasmine.createSpy('create').and.resolveTo({}),
      addPayment: jasmine.createSpy('addPayment').and.resolveTo({}),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
    budgets: {
      budgets: jasmine.createSpy('budgets').and.returnValue([]),
      create: jasmine.createSpy('create').and.resolveTo({}),
      update: jasmine.createSpy('update').and.resolveTo({}),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
    transfers: {
      transfers: jasmine.createSpy('transfers').and.returnValue([]),
      create: jasmine.createSpy('create').and.resolveTo({}),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
    subscriptions: {
      subscriptions: jasmine.createSpy('subscriptions').and.returnValue([]),
      create: jasmine.createSpy('create').and.resolveTo({}),
      update: jasmine.createSpy('update').and.resolveTo({}),
      delete: jasmine.createSpy('delete').and.resolveTo(undefined),
    },
  };

  TestBed.configureTestingModule({
    providers: [
      { provide: TransactionsService, useValue: mocks.transactions },
      { provide: CategoriesService, useValue: mocks.categories },
      { provide: WalletsService, useValue: mocks.wallets },
      { provide: PeopleService, useValue: mocks.people },
      { provide: BankAccountsService, useValue: mocks.bankAccounts },
      { provide: MoneyHeldService, useValue: mocks.moneyHeld },
      { provide: InterestService, useValue: mocks.interest },
      { provide: DebtsService, useValue: mocks.debts },
      { provide: BudgetsService, useValue: mocks.budgets },
      { provide: TransfersService, useValue: mocks.transfers },
      { provide: SubscriptionsService, useValue: mocks.subscriptions },
    ],
  });

  return { svc: TestBed.inject(AiChatToolExecutorService), mocks };
}

describe('AiChatToolExecutorService', () => {
  it('prepares an add_transaction card without writing anything', () => {
    const { svc, mocks } = configure({
      categories: [category({ id: 'cat-food', name: 'Food' })],
      bankAccounts: [bankAccount({ id: 'bank-1' })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'add_transaction',
      arguments: {
        amount: 250,
        direction: 'out',
        category: 'food',
        payment_mode: 'bank',
        bank_account: 'HDFC Savings',
        notes: 'Groceries',
      },
    });

    expect(action.verb).toBe('create');
    expect(action.entity).toBe('transaction');
    expect(action.status).toBe('pending');
    expect(action.args['category_id']).toBe('cat-food');
    expect(action.args['occurred_on']).toBe(todayIso());
    expect(action.args['bank_account_id']).toBe('bank-1');
    expect(action.args['payment_mode']).toBe('bank');
    expect(action.summary).toContain('₹250');

    // Nothing was written while previewing.
    expect(mocks.transactions.create).not.toHaveBeenCalled();
    expect(mocks.transactions.delete).not.toHaveBeenCalled();
  });

  it('rejects an unknown category with the real options listed', () => {
    const { svc } = configure({
      categories: [category({ id: 'cat-food', name: 'Food' })],
    });

    expect(() =>
      svc.preview({
        id: 'call-1',
        name: 'add_transaction',
        arguments: { amount: 10, direction: 'out', category: 'Grocaries' },
      }),
    ).toThrowError(/No category matches "Grocaries".*Food/);
  });

  it('rejects a delete for a transaction that is not in the snapshot', () => {
    const { svc } = configure({ transactions: [tx({ id: 'tx-1' })] });

    expect(() =>
      svc.preview({
        id: 'call-1',
        name: 'delete_transaction',
        arguments: { transaction_id: 'tx-9' },
      }),
    ).toThrowError(/No transaction with id "tx-9"/);
  });

  it('rejects wallet spending beyond the balance', () => {
    const { svc } = configure({
      wallets: [wallet({ id: 'w-1', name: 'Pocket', balance: 40 })],
    });

    expect(() =>
      svc.preview({
        id: 'call-1',
        name: 'wallet_spend',
        arguments: { wallet: 'Pocket', amount: 100 },
      }),
    ).toThrowError(/more than the ₹40 available/);
  });

  it('rejects disposing more interest than was recorded', () => {
    const { svc } = configure({ interestDisposed: 100 });

    expect(() =>
      svc.preview({ id: 'call-1', name: 'dispose_interest', arguments: { amount: 250 } }),
    ).toThrowError(/only ₹100 of interest/);
  });

  it('resolves a money-held record by id and previews the delete', () => {
    const { svc, mocks } = configure({
      heldRecords: [heldRecord({ id: 'mh-1', amount: 40, direction: 'returned' })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'delete_money_held',
      arguments: { record_id: 'mh-1' },
    });

    expect(action.verb).toBe('delete');
    expect(action.args).toEqual({ record_id: 'mh-1' });
    expect(action.fields.some((f) => f.label === 'Person' && f.value === 'Ayesha')).toBeTrue();
    expect(mocks.moneyHeld.delete).not.toHaveBeenCalled();
  });

  it('creates a category through the existing service on execute', async () => {
    const { svc, mocks } = configure({
      categories: [category({ id: 'cat-food', name: 'Food' })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'create_category',
      arguments: { name: 'Coffee', kind: 'expense' },
    });
    const result = await svc.execute(action);

    expect(mocks.categories.create).toHaveBeenCalledOnceWith('Coffee', 'expense');
    expect(result).toContain('Coffee');
  });

  it('updates a transaction by delete + recreate, keeping payment details', async () => {
    const { svc, mocks } = configure({
      transactions: [
        tx({
          id: 'tx-7',
          amount: 120,
          payment_mode: 'bank',
          bank_account_id: 'bank-1',
          notes: 'Old note',
        }),
      ],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'update_transaction',
      arguments: { transaction_id: 'tx-7', amount: 180 },
    });
    expect(
      action.fields.some((f) => f.label === 'Amount' && f.value.includes('₹120 → ₹180')),
    ).toBeTrue();

    await svc.execute(action);

    expect(mocks.transactions.delete).toHaveBeenCalledOnceWith('tx-7');
    expect(mocks.transactions.create).toHaveBeenCalledTimes(1);
    const created = mocks.transactions.create.calls.mostRecent().args[0] as Record<string, unknown>;
    expect(created['amount']).toBe(180);
    expect(created['payment_mode']).toBe('bank');
    expect(created['bank_account_id']).toBe('bank-1');
    expect(created['notes']).toBe('Old note');
  });

  it('lists interest entries for deletion with their account label', () => {
    const { svc } = configure({
      bankAccounts: [bankAccount({ id: 'bank-1', bank_name: 'HDFC', account_name: 'Savings' })],
      interestEntries: [interestEntry({ id: 'int-1', amount: 30 })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'delete_interest',
      arguments: { entry_id: 'int-1' },
    });

    expect(action.verb).toBe('delete');
    expect(
      action.fields.some((f) => f.label === 'Account' && f.value === 'HDFC Savings'),
    ).toBeTrue();
    expect(action.summary).toContain('₹30');
  });

  it('refuses to delete a wallet that still holds money', () => {
    const { svc } = configure({
      wallets: [wallet({ id: 'w-1', name: 'Pocket', balance: 250 })],
    });

    expect(() =>
      svc.preview({ id: 'call-1', name: 'delete_wallet', arguments: { name: 'Pocket' } }),
    ).toThrowError(/still holds ₹250/);
  });
});

describe('AiChatToolExecutorService reference resolution', () => {
  it('tops up a wallet named by a shorter version of its name', () => {
    const { svc, mocks } = configure({
      wallets: [wallet({ id: 'w-1', name: 'Amazon Wallet', balance: 0 })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'wallet_recharge',
      arguments: { wallet: 'Amazon', amount: 200 },
    });

    expect(action.summary).toContain('Amazon Wallet');
    expect(action.args['wallet_id']).toBe('w-1');
    expect(action.args['amount']).toBe(200);
    expect(mocks.wallets.createTransaction).not.toHaveBeenCalled();
  });

  it('reads the wallet from the wallet_id key the snapshot hands the model', () => {
    const { svc } = configure({
      wallets: [wallet({ id: 'w-1', name: 'Amazon Wallet', balance: 0 })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'wallet_recharge',
      arguments: { wallet_id: 'w-1', amount: 200 },
    });

    expect(action.args['wallet_id']).toBe('w-1');
    expect(
      action.fields.some((f) => f.label === 'Wallet' && f.value === 'Amazon Wallet'),
    ).toBeTrue();
  });

  it('lists the real wallets instead of telling the model to create one', () => {
    const { svc } = configure({ wallets: [wallet({ id: 'w-1', name: 'Pocket' })] });

    expect(() =>
      svc.preview({
        id: 'call-1',
        name: 'wallet_recharge',
        arguments: { wallet: 'Travel', amount: 100 },
      }),
    ).toThrowError(/No wallet matches "Travel"\. Available: Pocket\./);

    // The advice that produced a duplicate "Amazon Wallet" card is only
    // offered when the list has nothing to pick from.
    expect(() =>
      svc.preview({
        id: 'call-1',
        name: 'wallet_recharge',
        arguments: { wallet: 'Travel', amount: 100 },
      }),
    ).not.toThrowError(/Create it first with create_wallet/);
  });

  it('tells the model to create a wallet only when there are none', () => {
    const { svc } = configure({ wallets: [] });

    expect(() =>
      svc.preview({
        id: 'call-1',
        name: 'wallet_recharge',
        arguments: { wallet: 'Amazon', amount: 100 },
      }),
    ).toThrowError(/there are none yet.*Create it first with create_wallet/);
  });

  it('does not guess when a partial name fits two wallets', () => {
    const { svc } = configure({
      wallets: [
        wallet({ id: 'w-1', name: 'Amazon Pay' }),
        wallet({ id: 'w-2', name: 'Amazon Prime' }),
      ],
    });

    expect(() =>
      svc.preview({
        id: 'call-1',
        name: 'wallet_recharge',
        arguments: { wallet: 'amazon', amount: 100 },
      }),
    ).toThrowError(/No wallet matches "amazon"\. Available: Amazon Pay, Amazon Prime\./);
  });

  it('refuses to create a second wallet that is the same one by another name', () => {
    const { svc, mocks } = configure({
      wallets: [wallet({ id: 'w-1', name: 'Amazon' })],
    });

    expect(() =>
      svc.preview({ id: 'call-1', name: 'create_wallet', arguments: { name: 'Amazon Wallet' } }),
    ).toThrowError(/wallet_recharge instead of creating another wallet/);

    expect(mocks.wallets.create).not.toHaveBeenCalled();
  });

  it('still allows a genuinely new wallet whose name contains an existing one', () => {
    const { svc } = configure({ wallets: [wallet({ id: 'w-1', name: 'Fund' })] });

    const action = svc.preview({
      id: 'call-1',
      name: 'create_wallet',
      arguments: { name: 'Travel Fund' },
    });

    expect(action.args['name']).toBe('Travel Fund');
  });

  it('matches a person by a shorter version of their name', () => {
    const { svc } = configure({ people: [person({ id: 'p-1', name: 'Abdul Rahman' })] });

    const action = svc.preview({
      id: 'call-1',
      name: 'create_debt',
      arguments: { person: 'abdul', direction: 'they_owe', amount: 200 },
    });

    expect(action.args['person_id']).toBe('p-1');
    expect(action.summary).toContain('Abdul Rahman');
  });
});

describe('AiChatToolExecutorService wallet writes', () => {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  it('sends a real uuid as the recharge idempotency key', async () => {
    const { svc, mocks } = configure({
      wallets: [wallet({ id: 'w-1', name: 'Amazon Wallet', balance: 500 })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'wallet_recharge',
      arguments: { wallet: 'Amazon Wallet', amount: 200 },
    });
    await svc.execute(action);

    const sent = mocks.wallets.createTransaction.calls.mostRecent().args[0] as Record<
      string,
      unknown
    >;
    // The RPC's p_request_id is a uuid and doubles as the row's primary key —
    // a "chat-…" string is rejected by Postgres with 22P02.
    expect(String(sent['idempotency_key'])).toMatch(UUID_RE);
    expect(sent['idempotency_key']).toBe(action.args['idempotency_key']);
    expect(sent['kind']).toBe('recharge');
    expect(sent['amount']).toBe(200);
  });

  it('sends a real uuid as the wallet-spend idempotency key', async () => {
    const { svc, mocks } = configure({
      wallets: [wallet({ id: 'w-1', name: 'Pocket', balance: 400 })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'wallet_spend',
      arguments: { wallet: 'Pocket', amount: 150, notes: 'Groceries' },
    });
    await svc.execute(action);

    const sent = mocks.wallets.createTransaction.calls.mostRecent().args[0] as Record<
      string,
      unknown
    >;
    expect(String(sent['idempotency_key'])).toMatch(UUID_RE);
    expect(sent['kind']).toBe('spend');
    expect(sent['notes']).toBe('Groceries');
  });
});

describe('AiChatToolExecutorService batched cards', () => {
  const batchCard = (steps: ReturnType<AiChatToolExecutorService['preview']>[]) => ({
    id: 'action-batch',
    tool: 'create_category',
    entity: 'category' as const,
    verb: 'create' as const,
    title: `Create category ×${steps.length}`,
    summary: steps.map((s) => s.summary).join(' · '),
    fields: [],
    args: {},
    status: 'pending' as const,
    steps,
  });

  it('runs every step of a batched card and returns all results', async () => {
    const { svc, mocks } = configure({ categories: [] });

    const steps = ['Utility', 'Transport'].map((name) =>
      svc.preview({
        id: `call-${name}`,
        name: 'create_category',
        arguments: { name, kind: 'expense' },
      }),
    );
    const result = await svc.execute(batchCard(steps));

    expect(mocks.categories.create).toHaveBeenCalledTimes(2);
    expect(mocks.categories.create.calls.argsFor(0)[0]).toBe('Utility');
    expect(mocks.categories.create.calls.argsFor(1)[0]).toBe('Transport');
    expect(result).toContain('Created the category "Utility".');
    expect(result).toContain('Created the category "Transport".');
  });

  it('keeps what already saved when a batch fails part-way', async () => {
    const { svc, mocks } = configure({ categories: [] });
    mocks.categories.create.and.callFake((name: string) =>
      name === 'Health'
        ? Promise.reject(new Error('Category name is blocked.'))
        : Promise.resolve(category({ id: `cat-${name}`, name, kind: 'expense' })),
    );

    const steps = ['Utility', 'Health', 'Housing'].map((name) =>
      svc.preview({
        id: `call-${name}`,
        name: 'create_category',
        arguments: { name, kind: 'expense' },
      }),
    );

    await expectAsync(svc.execute(batchCard(steps))).toBeRejectedWithError(
      /Saved 1 of 3 changes, then failed at step 2 of 3 \(Create category\): Category name is blocked\./,
    );
    // Stops at the failure — "Housing" is never attempted.
    expect(mocks.categories.create).toHaveBeenCalledTimes(2);
  });
});

describe('AiChatToolExecutorService create_categories', () => {
  it('previews the whole list as one card', () => {
    const { svc } = configure({
      categories: [category({ id: 'c-0', name: 'Food', kind: 'expense' })],
    });

    const action = svc.preview({
      id: 'call-1',
      name: 'create_categories',
      arguments: { names: ['Utility', 'Transport'], kind: 'expense' },
    });

    expect(action.title).toBe('Create categories');
    expect(action.summary).toBe('Create 2 expense categories: Utility, Transport.');
    expect(action.fields.map((f) => f.label)).toEqual(['1. Name', '2. Name', 'Type']);
    expect(action.args['names']).toEqual(['Utility', 'Transport']);
    expect(action.args['kind']).toBe('expense');
  });

  it('rejects empty lists, repeats and names that already exist', () => {
    const { svc } = configure({
      categories: [category({ id: 'c-0', name: 'Food', kind: 'expense' })],
    });

    expect(() =>
      svc.preview({
        id: 'c',
        name: 'create_categories',
        arguments: { names: [], kind: 'expense' },
      }),
    ).toThrowError(/list of category names/);
    expect(() =>
      svc.preview({
        id: 'c',
        name: 'create_categories',
        arguments: { names: ['Utility', 'utility'], kind: 'expense' },
      }),
    ).toThrowError(/listed twice/);
    expect(() =>
      svc.preview({
        id: 'c',
        name: 'create_categories',
        arguments: { names: ['Food'], kind: 'expense' },
      }),
    ).toThrowError(/already exists/);
    expect(() =>
      svc.preview({
        id: 'c',
        name: 'create_categories',
        arguments: { names: ['A B'], kind: 'nope' },
      }),
    ).toThrowError(/kind/);
  });

  it('creates every name on confirm and reports each one', async () => {
    const { svc, mocks } = configure({ categories: [] });

    const action = svc.preview({
      id: 'call-1',
      name: 'create_categories',
      arguments: { names: ['Utility', 'Transport'], kind: 'expense' },
    });
    const result = await svc.execute(action);

    expect(mocks.categories.create).toHaveBeenCalledTimes(2);
    expect(mocks.categories.create.calls.argsFor(0)).toEqual(['Utility', 'expense']);
    expect(mocks.categories.create.calls.argsFor(1)).toEqual(['Transport', 'expense']);
    expect(result).toContain('Created the category "Utility".');
    expect(result).toContain('Created the category "Transport".');
  });

  it('keeps the earlier names when one write fails', async () => {
    const { svc, mocks } = configure({ categories: [] });
    mocks.categories.create.and.callFake((name: string) =>
      name === 'Transport'
        ? Promise.reject(new Error('Name is blocked.'))
        : Promise.resolve(category({ id: `cat-${name}`, name, kind: 'expense' })),
    );

    const action = svc.preview({
      id: 'call-1',
      name: 'create_categories',
      arguments: { names: ['Utility', 'Transport', 'Housing'], kind: 'expense' },
    });

    await expectAsync(svc.execute(action)).toBeRejectedWithError(
      /Saved 1 of 3 categories, then failed on "Transport" \(2 of 3\): Name is blocked\./,
    );
    expect(mocks.categories.create).toHaveBeenCalledTimes(2);
  });
});
