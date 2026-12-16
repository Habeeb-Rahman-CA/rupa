import { Injectable, inject } from '@angular/core';

import {
  CHAT_TOOL_META,
  CHAT_TOOL_NAMES,
  ChatActionField,
  ChatToolCall,
  PendingChatAction,
} from './ai-chat-tools';
import { BankAccountsService } from './bank-accounts.service';
import { BudgetsService } from './budgets.service';
import { CategoriesService } from './categories.service';
import { DebtsService } from './debts.service';
import { InterestService } from './interest.service';
import { MoneyHeldBalance, MoneyHeldService } from './money-held.service';
import { PeopleService } from './people.service';
import { SubscriptionsService } from './subscriptions.service';
import { TransactionsService } from './transactions.service';
import { TransfersService } from './transfers.service';
import { WalletsService } from './wallets.service';
import {
  BankAccount,
  Category,
  CategoryKind,
  Debt,
  DebtDirection,
  InterestEntry,
  MoneyHeldTransaction,
  PaymentMode,
  Person,
  Subscription,
  SubscriptionBillingCycle,
  SubscriptionStatus,
  Transaction,
  Wallet,
} from '../models/domain.models';
import { roundCurrency, isGreaterCurrency } from '../../shared/utils/currency-utils';
import { periodRange, todayIso, toIsoDate } from '../../shared/utils/budget-utils';
import { MAX_CATEGORY_NAME_LENGTH } from '../../shared/utils/category-utils';
import { generateUuid } from '../../shared/utils/uuid-utils';

/** What a tool handler prepares: display text plus resolved arguments. */
interface PreparedAction {
  summary: string;
  fields: ChatActionField[];
  args: Record<string, unknown>;
}

interface ToolHandler {
  prepare(args: Record<string, unknown>): PreparedAction;
  run(args: Record<string, unknown>): Promise<string>;
}

/** `₹1,234.50` — the app's display currency (no symbols are sent to the model). */
function money(value: number): string {
  const rounded = roundCurrency(Number(value));
  const [whole, fraction] = rounded.toFixed(2).split('.');
  const grouped = Number(whole).toLocaleString('en-IN');
  return fraction === '00' ? `₹${grouped}` : `₹${grouped}.${fraction}`;
}

function field(label: string, value: string): ChatActionField {
  return { label, value };
}

/** Shows `old → new` for a changed field, or just `next` when unchanged. */
function changed(current: string, next: string): string {
  return current === next ? next : `${current} → ${next}`;
}

// ------------------------------------------------------------- arg readers

function has(args: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(args, key) && args[key] !== null;
}

function argString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function requireString(args: Record<string, unknown>, key: string, label: string): string {
  const value = argString(args, key);
  if (!value) throw new Error(`Missing ${label}.`);
  return value;
}

/**
 * Reads a name/id reference from whichever key carries one.
 *
 * The snapshot hands the model ids, so it reaches for `wallet_id` as readily
 * as `wallet` — and `wallet_name` when it is thinking in words. Accepting the
 * usual aliases keeps a correct-but-awkwardly-keyed call from dying as
 * "Missing wallet." and burning the model's retry budget.
 */
function refArg(args: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = argString(args, key);
    if (value) return value;
  }
  return undefined;
}

function requireRef(args: Record<string, unknown>, keys: readonly string[], label: string): string {
  const value = refArg(args, keys);
  if (!value) {
    throw new Error(`Missing ${label} — pass one of: ${keys.join(', ')} (name or id).`);
  }
  return value;
}

function argNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/[,\s]/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function requireAmount(args: Record<string, unknown>, key = 'amount'): number {
  const value = argNumber(args, key);
  if (value === undefined || !(value > 0)) {
    throw new Error(`${key} must be a number greater than zero.`);
  }
  return roundCurrency(value);
}

function argEnum<T extends string>(
  args: Record<string, unknown>,
  key: string,
  values: readonly T[],
): T | undefined {
  const raw = argString(args, key);
  if (!raw) return undefined;
  const match = values.find((value) => value.toLowerCase() === raw.toLowerCase());
  if (!match) throw new Error(`${key} must be one of: ${values.join(', ')}.`);
  return match;
}

function requireEnum<T extends string>(
  args: Record<string, unknown>,
  key: string,
  values: readonly T[],
): T {
  const value = argEnum(args, key, values);
  if (!value) throw new Error(`Missing ${key} — it must be one of: ${values.join(', ')}.`);
  return value;
}

/** Validates `YYYY-MM-DD` and returns it, or undefined when absent. */
function argDate(args: Record<string, unknown>, key = 'date'): string | undefined {
  const raw = args[key];
  if (raw === undefined || raw === null || raw === '') return undefined;
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(value).getTime())) {
    throw new Error(`${key} must be a date in YYYY-MM-DD format.`);
  }
  return value;
}

/**
 * Resolves a reference the way someone reading the list would: exact id,
 * exact name (case-insensitive), a name that starts with it, then a name that
 * contains it. A partial reference that fits several entries resolves to
 * nothing on purpose — the caller lists the real names so the model can be
 * specific, instead of us guessing which wallet it meant.
 */
function matchRef<T>(items: T[], ref: string, keyOf: (item: T) => string): T | null {
  const needle = ref.trim().toLowerCase();
  if (!needle) return null;
  const byId = items.find((item) => (item as { id?: string }).id === ref);
  if (byId) return byId;

  const keys = items.map((item) => ({ item, key: keyOf(item).trim().toLowerCase() }));
  const exact = keys.find((entry) => entry.key === needle);
  if (exact) return exact.item;

  const starts = keys.filter((entry) => entry.key.startsWith(needle));
  if (starts.length === 1) return starts[0].item;

  const contains = keys.filter((entry) => entry.key.includes(needle));
  if (contains.length === 1) return contains[0].item;
  return null;
}

/** Usual spellings of a reference to an existing entity, in preference order. */
const WALLET_REF_KEYS = ['wallet', 'wallet_id', 'wallet_name'] as const;
const PERSON_REF_KEYS = ['person', 'person_id', 'person_name'] as const;
const CATEGORY_REF_KEYS = ['category', 'category_id', 'category_name'] as const;
const BUDGET_REF_KEYS = ['budget', 'budget_id'] as const;
const SUBSCRIPTION_REF_KEYS = ['subscription', 'subscription_id'] as const;
const ACCOUNT_REF_KEYS = ['bank_account', 'bank_account_id', 'account'] as const;
/** Most names one `create_categories` call may carry. */
const MAX_BATCH_NAMES = 20;

const TX_DIRECTIONS = ['in', 'out'] as const;
const PAYMENT_MODES = ['cash', 'bank'] as const;
const HELD_DIRECTIONS = ['received', 'returned'] as const;
const DEBT_DIRECTIONS = ['i_owe', 'they_owe'] as const;
const CATEGORY_KINDS = ['expense', 'income', 'savings'] as const;
const BUDGET_PERIODS = ['weekly', 'monthly', 'yearly', 'custom'] as const;
const BILLING_CYCLES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
const SUBSCRIPTION_STATUSES = ['active', 'paused', 'cancelled', 'expired'] as const;

/**
 * Turns a parsed tool call into a confirmation card (`preview`) and, once the
 * user confirms, runs it against the existing Angular services (`execute`).
 *
 * Rules enforced here:
 *  - `preview` never writes: it only resolves names → ids and validates, so
 *    the card shows exactly what would be saved;
 *  - every reference is matched against the already-loaded signals (RLS
 *    scoped) — an unknown name fails with the list of real options instead of
 *    guessing;
 *  - `execute` re-resolves before writing, so a card prepared against stale
 *    data can never delete the wrong row.
 */
@Injectable({ providedIn: 'root' })
export class AiChatToolExecutorService {
  private readonly transactionsService = inject(TransactionsService);
  private readonly moneyHeldService = inject(MoneyHeldService);
  private readonly debtsService = inject(DebtsService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly peopleService = inject(PeopleService);
  private readonly walletsService = inject(WalletsService);
  private readonly budgetsService = inject(BudgetsService);
  private readonly transfersService = inject(TransfersService);
  private readonly subscriptionsService = inject(SubscriptionsService);
  private readonly interestService = inject(InterestService);
  private readonly bankAccountsService = inject(BankAccountsService);

  /** Builds the confirmation card for a tool call. Throws on bad arguments. */
  preview(call: ChatToolCall): PendingChatAction {
    const meta = CHAT_TOOL_META[call.name];
    if (!meta) throw unknownAction(call.name);

    const handler = this.handler(call.name);
    const prepared = handler.prepare(call.arguments ?? {});

    return {
      id: `action-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      tool: call.name,
      entity: meta.entity,
      verb: meta.verb,
      title: meta.title,
      summary: prepared.summary,
      fields: prepared.fields,
      args: prepared.args,
      status: 'pending',
    };
  }

  /** Runs a confirmed action. Returns the short text fed back to the model. */
  async execute(action: PendingChatAction): Promise<string> {
    if (action.steps?.length) return this.executeSteps(action.steps);
    const handler = this.handler(action.tool);
    return handler.run(action.args);
  }

  /**
   * Runs every change of a batched card in order. The changes are
   * independent, so a mid-batch failure keeps what already saved and says
   * exactly how far it got — the model and the user both need to know the
   * batch is only partly written.
   */
  private async executeSteps(steps: PendingChatAction[]): Promise<string> {
    const results: string[] = [];
    for (const [index, step] of steps.entries()) {
      try {
        results.push(await this.execute(step));
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : String((err as { message?: unknown } | null)?.message ?? err);
        const where = `step ${index + 1} of ${steps.length} (${step.title})`;
        throw new Error(
          results.length
            ? `Saved ${results.length} of ${steps.length} changes, then failed at ${where}: ${message}`
            : `Failed at ${where}: ${message}`,
        );
      }
    }
    return results.join(' ');
  }

  // ------------------------------------------------------------- dispatch

  private handler(name: string): ToolHandler {
    switch (name) {
      case 'add_transaction':
        return {
          prepare: (a) => this.prepareAddTransaction(a),
          run: (a) => this.runAddTransaction(a),
        };
      case 'update_transaction':
        return {
          prepare: (a) => this.prepareUpdateTransaction(a),
          run: (a) => this.runUpdateTransaction(a),
        };
      case 'delete_transaction':
        return {
          prepare: (a) => this.prepareDeleteTransaction(a),
          run: (a) => this.runDeleteTransaction(a),
        };
      case 'record_money_held':
        return {
          prepare: (a) => this.prepareRecordMoneyHeld(a),
          run: (a) => this.runRecordMoneyHeld(a),
        };
      case 'delete_money_held':
        return {
          prepare: (a) => this.prepareDeleteMoneyHeld(a),
          run: (a) => this.runDeleteMoneyHeld(a),
        };
      case 'create_debt':
        return { prepare: (a) => this.prepareCreateDebt(a), run: (a) => this.runCreateDebt(a) };
      case 'record_debt_payment':
        return {
          prepare: (a) => this.prepareDebtPayment(a),
          run: (a) => this.runDebtPayment(a),
        };
      case 'delete_debt':
        return { prepare: (a) => this.prepareDeleteDebt(a), run: (a) => this.runDeleteDebt(a) };
      case 'create_category':
        return {
          prepare: (a) => this.prepareCreateCategory(a),
          run: (a) => this.runCreateCategory(a),
        };
      case 'create_categories':
        return {
          prepare: (a) => this.prepareCreateCategories(a),
          run: (a) => this.runCreateCategories(a),
        };
      case 'delete_category':
        return {
          prepare: (a) => this.prepareDeleteCategory(a),
          run: (a) => this.runDeleteCategory(a),
        };
      case 'create_person':
        return { prepare: (a) => this.prepareCreatePerson(a), run: (a) => this.runCreatePerson(a) };
      case 'delete_person':
        return { prepare: (a) => this.prepareDeletePerson(a), run: (a) => this.runDeletePerson(a) };
      case 'create_wallet':
        return { prepare: (a) => this.prepareCreateWallet(a), run: (a) => this.runCreateWallet(a) };
      case 'delete_wallet':
        return { prepare: (a) => this.prepareDeleteWallet(a), run: (a) => this.runDeleteWallet(a) };
      case 'wallet_recharge':
        return {
          prepare: (a) => this.prepareWalletRecharge(a),
          run: (a) => this.runWalletRecharge(a),
        };
      case 'wallet_spend':
        return { prepare: (a) => this.prepareWalletSpend(a), run: (a) => this.runWalletSpend(a) };
      case 'create_budget':
        return { prepare: (a) => this.prepareCreateBudget(a), run: (a) => this.runCreateBudget(a) };
      case 'update_budget':
        return { prepare: (a) => this.prepareUpdateBudget(a), run: (a) => this.runUpdateBudget(a) };
      case 'delete_budget':
        return { prepare: (a) => this.prepareDeleteBudget(a), run: (a) => this.runDeleteBudget(a) };
      case 'create_transfer':
        return {
          prepare: (a) => this.prepareCreateTransfer(a),
          run: (a) => this.runCreateTransfer(a),
        };
      case 'delete_transfer':
        return {
          prepare: (a) => this.prepareDeleteTransfer(a),
          run: (a) => this.runDeleteTransfer(a),
        };
      case 'create_subscription':
        return {
          prepare: (a) => this.prepareCreateSubscription(a),
          run: (a) => this.runCreateSubscription(a),
        };
      case 'update_subscription':
        return {
          prepare: (a) => this.prepareUpdateSubscription(a),
          run: (a) => this.runUpdateSubscription(a),
        };
      case 'delete_subscription':
        return {
          prepare: (a) => this.prepareDeleteSubscription(a),
          run: (a) => this.runDeleteSubscription(a),
        };
      case 'create_interest':
        return {
          prepare: (a) => this.prepareCreateInterest(a),
          run: (a) => this.runCreateInterest(a),
        };
      case 'dispose_interest':
        return {
          prepare: (a) => this.prepareDisposeInterest(a),
          run: (a) => this.runDisposeInterest(a),
        };
      case 'delete_interest':
        return {
          prepare: (a) => this.prepareDeleteInterest(a),
          run: (a) => this.runDeleteInterest(a),
        };
      default:
        throw unknownAction(name);
    }
  }

  // ------------------------------------------------------------ transactions

  private prepareAddTransaction(args: Record<string, unknown>): PreparedAction {
    const amount = requireAmount(args);
    const direction = requireEnum(args, 'direction', TX_DIRECTIONS);
    const category = this.optionalCategory(refArg(args, CATEGORY_REF_KEYS));
    const occurredOn = argDate(args) ?? todayIso();
    const notes = argString(args, 'notes') ?? null;
    const payment = this.paymentDetails(args);

    const fields = [
      field('Amount', money(amount)),
      field('Type', direction === 'in' ? 'Money in' : 'Money out'),
      field('Category', category?.name ?? 'Uncategorized'),
      field('Date', occurredOn),
      field('Paid via', payment.label),
    ];
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `${direction === 'in' ? 'Income' : 'Expense'} of ${money(amount)}${
        category ? ` in ${category.name}` : ''
      } on ${occurredOn}.`,
      fields,
      args: {
        amount,
        direction,
        category_id: category?.id ?? null,
        occurred_on: occurredOn,
        notes,
        payment_mode: payment.mode,
        bank_account_id: payment.bankAccountId,
      },
    };
  }

  private async runAddTransaction(args: Record<string, unknown>): Promise<string> {
    const created = await this.transactionsService.create({
      amount: Number(args['amount']),
      direction: args['direction'] as 'in' | 'out',
      occurred_on: String(args['occurred_on']),
      category_id: (args['category_id'] as string | null) ?? null,
      notes: (args['notes'] as string | null) ?? null,
      payment_mode: args['payment_mode'] as PaymentMode,
      bank_account_id: (args['bank_account_id'] as string | null) ?? null,
      source: 'manual',
    });
    const category = this.categoryName(args['category_id'] as string | null);
    const label = args['direction'] === 'in' ? 'Received' : 'Spent';
    return `${label} ${money(created.amount)}${category ? ` in ${category}` : ''} on ${created.occurred_on}.`;
  }

  private prepareUpdateTransaction(args: Record<string, unknown>): PreparedAction {
    const transactionId = requireString(args, 'transaction_id', 'transaction_id');
    const current = this.findTransaction(transactionId);

    const amount = argNumber(args, 'amount');
    if (amount !== undefined && !(amount > 0)) throw new Error('amount must be greater than zero.');
    const direction = argEnum(args, 'direction', TX_DIRECTIONS);
    const categoryProvided = has(args, 'category');
    const category = categoryProvided
      ? this.optionalCategory(refArg(args, CATEGORY_REF_KEYS))
      : undefined;
    const occurredOn = argDate(args);
    const notesProvided = has(args, 'notes');
    const notes = notesProvided ? (argString(args, 'notes') ?? null) : undefined;

    const next = {
      amount: amount !== undefined ? roundCurrency(amount) : Number(current.amount),
      direction: direction ?? current.direction,
      category_id: categoryProvided ? (category?.id ?? null) : current.category_id,
      occurred_on: occurredOn ?? current.occurred_on,
      notes: notesProvided ? notes : current.notes,
    };

    if (
      next.amount === Number(current.amount) &&
      next.direction === current.direction &&
      next.category_id === current.category_id &&
      next.occurred_on === current.occurred_on &&
      next.notes === current.notes
    ) {
      throw new Error(
        'Nothing to change — include at least one of amount, direction, category, date or notes.',
      );
    }

    const fields = [
      field('Amount', changed(money(current.amount), money(next.amount))),
      field(
        'Type',
        changed(
          current.direction === 'in' ? 'Money in' : 'Money out',
          next.direction === 'in' ? 'Money in' : 'Money out',
        ),
      ),
      field(
        'Category',
        changed(
          this.categoryName(current.category_id) ?? 'Uncategorized',
          this.categoryName(next.category_id) ?? 'Uncategorized',
        ),
      ),
      field('Date', changed(current.occurred_on, next.occurred_on)),
      field('Notes', changed(current.notes ?? '—', next.notes ?? '—')),
    ];

    return {
      summary: `Change the ${current.occurred_on} transaction to ${money(next.amount)}.`,
      fields,
      args: {
        transaction_id: current.id,
        ...next,
        payment_mode: current.payment_mode,
        bank_account_id: current.bank_account_id,
        source: current.source,
      },
    };
  }

  private async runUpdateTransaction(args: Record<string, unknown>): Promise<string> {
    const current = await this.loadManageableTransaction(String(args['transaction_id']));

    // The service has no in-place update: the app treats transactions as
    // immutable (create/delete only). Replace in two steps, restoring the
    // original if the new row cannot be written, so a failure never leaves the
    // user with neither version.
    await this.transactionsService.delete(current.id);
    try {
      await this.transactionsService.create({
        amount: Number(args['amount']),
        direction: args['direction'] as 'in' | 'out',
        occurred_on: String(args['occurred_on']),
        category_id: (args['category_id'] as string | null) ?? null,
        notes: (args['notes'] as string | null) ?? null,
        payment_mode: args['payment_mode'] as PaymentMode,
        bank_account_id: (args['bank_account_id'] as string | null) ?? null,
        source:
          current.source === 'voice' || current.source === 'opening' ? current.source : 'manual',
      });
    } catch (err) {
      await this.transactionsService
        .create({
          amount: Number(current.amount),
          direction: current.direction,
          occurred_on: current.occurred_on,
          category_id: current.category_id,
          notes: current.notes,
          payment_mode: current.payment_mode,
          bank_account_id: current.bank_account_id,
          source:
            current.source === 'voice' || current.source === 'opening' ? current.source : 'manual',
        })
        .catch(() => undefined);
      throw err;
    }
    return `Updated the transaction to ${money(Number(args['amount']))} on ${args['occurred_on']}.`;
  }

  private prepareDeleteTransaction(args: Record<string, unknown>): PreparedAction {
    const transactionId = requireString(args, 'transaction_id', 'transaction_id');
    const current = this.findTransaction(transactionId);
    const category = this.categoryName(current.category_id);

    return {
      summary: `Delete the ${current.occurred_on} transaction of ${money(current.amount)}.`,
      fields: [
        field('Amount', money(current.amount)),
        field('Type', current.direction === 'in' ? 'Money in' : 'Money out'),
        field('Category', category ?? 'Uncategorized'),
        field('Date', current.occurred_on),
        field('Notes', current.notes ?? '—'),
      ],
      args: { transaction_id: current.id },
    };
  }

  private async runDeleteTransaction(args: Record<string, unknown>): Promise<string> {
    const current = await this.loadManageableTransaction(String(args['transaction_id']));
    await this.transactionsService.delete(current.id);
    const category = this.categoryName(current.category_id);
    return `Deleted the ${money(current.amount)} ${current.direction === 'in' ? 'income' : 'expense'}${
      category ? ` in ${category}` : ''
    } from ${current.occurred_on}.`;
  }

  /**
   * `TransactionsService.delete()` silently no-ops for rows outside the
   * loaded window, so the row must be present before we touch it — otherwise
   * a create could run against an undeleted row and duplicate it.
   */
  private async loadManageableTransaction(id: string): Promise<Transaction> {
    const inList = this.transactionsService.transactions().find((t) => t.id === id);
    if (inList) return inList;

    await this.transactionsService.refresh().catch(() => undefined);
    const afterRefresh = this.transactionsService.transactions().find((t) => t.id === id);
    if (afterRefresh) return afterRefresh;

    throw new Error(
      'That transaction is outside the recent list — manage it from the Transactions screen instead.',
    );
  }

  private findTransaction(id: string): Transaction {
    const found =
      this.transactionsService.transactions().find((t) => t.id === id) ??
      this.transactionsService.statsTransactions().find((t) => t.id === id);
    if (!found) throw new Error(`No transaction with id "${id}" — check the id in the snapshot.`);
    return found as Transaction;
  }

  // ----------------------------------------------------------- money held

  private prepareRecordMoneyHeld(args: Record<string, unknown>): PreparedAction {
    const personRef = requireRef(args, PERSON_REF_KEYS, 'person');
    const direction = requireEnum(args, 'direction', HELD_DIRECTIONS);
    const amount = requireAmount(args);
    const occurredOn = argDate(args) ?? todayIso();
    const notes = argString(args, 'notes') ?? null;
    const payment = this.paymentDetails(args);

    const balance = this.findHeldPerson(personRef);
    if (direction === 'returned' && isGreaterCurrency(amount, Number(balance.outstanding))) {
      throw new Error(
        `Return of ${money(amount)} exceeds the ${money(balance.outstanding)} ${balance.name} still holds.`,
      );
    }

    const fields = [
      field('Person', balance.name),
      field('Type', direction === 'received' ? 'Received' : 'Returned'),
      field('Amount', money(amount)),
      field('Date', occurredOn),
      field('Paid via', payment.label),
    ];
    if (!balance.id) fields.push(field('Ledger', 'Not tracked yet — starts now'));
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `${direction === 'received' ? 'Received' : 'Returned'} ${money(amount)} ${
        direction === 'received' ? 'from' : 'to'
      } ${balance.name}.`,
      fields,
      args: {
        held_person_id: balance.id || null,
        person_id: balance.personId,
        direction,
        amount,
        occurred_on: occurredOn,
        payment_mode: payment.mode,
        bank_account_id: payment.bankAccountId,
        notes,
      },
    };
  }

  private async runRecordMoneyHeld(args: Record<string, unknown>): Promise<string> {
    // A person can be in People without a money-held ledger yet: `record()`
    // needs the ledger row, so create it first when the card was prepared
    // against a person that is not being tracked yet.
    let heldPersonId = String(args['held_person_id'] ?? '');
    if (!heldPersonId) {
      const personId = String(args['person_id'] ?? '');
      if (!personId) throw new Error('That person is not linked to a ledger entry.');
      heldPersonId = (await this.moneyHeldService.addPerson(personId)).id;
    }

    await this.moneyHeldService.record({
      held_person_id: heldPersonId,
      direction: args['direction'] as 'received' | 'returned',
      amount: Number(args['amount']),
      occurred_on: String(args['occurred_on']),
      payment_mode: args['payment_mode'] as PaymentMode,
      bank_account_id: (args['bank_account_id'] as string | null) ?? null,
      notes: (args['notes'] as string | null) ?? null,
    });
    const name = this.findHeldPersonById(heldPersonId).name;
    return `Recorded ${money(Number(args['amount']))} ${
      args['direction'] === 'received' ? 'received from' : 'returned to'
    } ${name}.`;
  }

  private prepareDeleteMoneyHeld(args: Record<string, unknown>): PreparedAction {
    const record = this.findMoneyHeldRecord(args);
    const balance = this.findHeldPersonById(record.held_person_id);

    return {
      summary: `Delete the ${record.occurred_on} ${record.direction} record of ${money(
        record.amount,
      )} with ${balance.name}.`,
      fields: [
        field('Person', balance.name),
        field('Type', record.direction === 'received' ? 'Received' : 'Returned'),
        field('Amount', money(record.amount)),
        field('Date', record.occurred_on),
        field('Notes', record.notes ?? '—'),
      ],
      args: { record_id: record.id },
    };
  }

  private async runDeleteMoneyHeld(args: Record<string, unknown>): Promise<string> {
    const record = this.findMoneyHeldRecord({ record_id: String(args['record_id']) });
    const name = this.findHeldPersonById(record.held_person_id).name;
    await this.moneyHeldService.delete(record);
    return `Deleted the ${money(record.amount)} money-held record with ${name}.`;
  }

  // ---------------------------------------------------------------- debts

  private prepareCreateDebt(args: Record<string, unknown>): PreparedAction {
    const person = this.person(requireRef(args, PERSON_REF_KEYS, 'person'));
    const direction = requireEnum(args, 'direction', DEBT_DIRECTIONS);
    const amount = requireAmount(args);
    const reason = argString(args, 'reason') ?? null;
    const openedOn = argDate(args, 'date') ?? todayIso();
    const payment = this.paymentDetails(args);

    const fields = [
      field('Person', person.name),
      field('Direction', direction === 'i_owe' ? 'I owe' : 'They owe me'),
      field('Amount', money(amount)),
      field('Date', openedOn),
      field('Recorded via', payment.label),
    ];
    if (reason) fields.push(field('Reason', reason));

    return {
      summary: `${direction === 'i_owe' ? 'You owe' : 'Owes you'} ${person.name} ${money(amount)}.`,
      fields,
      args: {
        person_id: person.id,
        direction,
        amount,
        reason,
        opened_on: openedOn,
        payment_mode: payment.mode,
        bank_account_id: payment.bankAccountId,
      },
    };
  }

  private async runCreateDebt(args: Record<string, unknown>): Promise<string> {
    const person = this.personById(String(args['person_id']));
    const debt = await this.debtsService.create({
      person_id: person.id,
      direction: args['direction'] as DebtDirection,
      amount: Number(args['amount']),
      reason: (args['reason'] as string | null) ?? null,
      opened_on: String(args['opened_on']),
      payment_mode: args['payment_mode'] as PaymentMode,
      bank_account_id: (args['bank_account_id'] as string | null) ?? null,
    });
    return `Opened a ${money(debt.principal)} debt with ${person.name} (${
      debt.direction === 'i_owe' ? 'you owe them' : 'they owe you'
    }).`;
  }

  private prepareDebtPayment(args: Record<string, unknown>): PreparedAction {
    const debt = this.findDebt(args);
    const amount = requireAmount(args);
    if (isGreaterCurrency(amount, Number(debt.outstanding))) {
      throw new Error(
        `Payment of ${money(amount)} is larger than the ${money(debt.outstanding)} outstanding.`,
      );
    }
    const paidOn = argDate(args, 'date') ?? todayIso();
    const notes = argString(args, 'notes') ?? null;

    const fields = [
      field('Person', this.personById(debt.person_id).name),
      field('Direction', debt.direction === 'i_owe' ? 'I owe' : 'They owe me'),
      field('Payment', money(amount)),
      field('Outstanding after', money(Number(debt.outstanding) - amount)),
      field('Date', paidOn),
    ];
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `Pay ${money(amount)} against the ${money(debt.outstanding)} debt (${
        debt.direction === 'i_owe' ? 'you owe' : 'owed by'
      } ${this.personById(debt.person_id).name}).`,
      fields,
      args: { debt_id: debt.id, amount, paid_on: paidOn, notes },
    };
  }

  private async runDebtPayment(args: Record<string, unknown>): Promise<string> {
    const debt = this.debtsService.debts().find((d) => d.id === String(args['debt_id']));
    if (!debt) throw new Error('That debt no longer exists.');
    const person = this.personById(debt.person_id);
    await this.debtsService.addPayment({
      debt_id: debt.id,
      amount: Number(args['amount']),
      paid_on: String(args['paid_on']),
      notes: (args['notes'] as string | null) ?? null,
    });
    const remaining = Math.max(0, roundCurrency(Number(debt.outstanding) - Number(args['amount'])));
    return `Recorded ${money(Number(args['amount']))} paid to ${person.name}${
      remaining > 0 ? ` — ${money(remaining)} still outstanding.` : ' — the debt is cleared.'
    }`;
  }

  private prepareDeleteDebt(args: Record<string, unknown>): PreparedAction {
    const debt = this.findDebt(args);
    const person = this.personById(debt.person_id);

    return {
      summary: `Delete the ${money(debt.outstanding)} debt with ${person.name}.`,
      fields: [
        field('Person', person.name),
        field('Direction', debt.direction === 'i_owe' ? 'I owe' : 'They owe me'),
        field('Outstanding', money(debt.outstanding)),
        field('Reason', debt.reason ?? '—'),
        field('Opened', debt.opened_on),
      ],
      args: { debt_id: debt.id },
    };
  }

  private async runDeleteDebt(args: Record<string, unknown>): Promise<string> {
    const debt = this.debtsService.debts().find((d) => d.id === String(args['debt_id']));
    if (!debt) throw new Error('That debt no longer exists.');
    const person = this.personById(debt.person_id);
    await this.debtsService.delete(debt.id);
    return `Deleted the debt with ${person.name}.`;
  }

  // ------------------------------------------------------------ categories

  private prepareCreateCategory(args: Record<string, unknown>): PreparedAction {
    const name = requireString(args, 'name', 'name');
    if (name.length > MAX_CATEGORY_NAME_LENGTH) {
      throw new Error(`Category name must be ${MAX_CATEGORY_NAME_LENGTH} characters or less.`);
    }
    const kind = requireEnum(args, 'kind', CATEGORY_KINDS);
    const duplicate = this.categoriesService
      .categories()
      .find((c) => c.name.toLowerCase() === name.toLowerCase() && c.kind === kind);
    if (duplicate) throw new Error(`A ${kind} category named "${duplicate.name}" already exists.`);

    return {
      summary: `Create the ${kind} category "${name}".`,
      fields: [field('Name', name), field('Type', kind.charAt(0).toUpperCase() + kind.slice(1))],
      args: { name, kind },
    };
  }

  private async runCreateCategory(args: Record<string, unknown>): Promise<string> {
    const created = await this.categoriesService.create(
      String(args['name']),
      args['kind'] as CategoryKind,
    );
    if (!created) throw new Error('The category could not be created.');
    return `Created the category "${created.name}".`;
  }

  /**
   * Several categories in one card. The whole list is validated up front —
   * duplicates, existing names, length — so one tap creates every name or
   * reports exactly which write failed.
   */
  private prepareCreateCategories(args: Record<string, unknown>): PreparedAction {
    const kind = requireEnum(args, 'kind', CATEGORY_KINDS);
    const raw = args['names'];
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new Error('names must be a list of category names to create.');
    }
    if (raw.length > MAX_BATCH_NAMES) {
      throw new Error(`You can create at most ${MAX_BATCH_NAMES} categories at once.`);
    }

    const names: string[] = [];
    for (const entry of raw) {
      if (typeof entry !== 'string' || !entry.trim()) {
        throw new Error('Every entry in names must be a non-empty category name.');
      }
      const name = entry.trim();
      if (name.length > MAX_CATEGORY_NAME_LENGTH) {
        throw new Error(`Category name must be ${MAX_CATEGORY_NAME_LENGTH} characters or less.`);
      }
      if (names.some((n) => n.toLowerCase() === name.toLowerCase())) {
        throw new Error(`"${name}" is listed twice.`);
      }
      names.push(name);
    }

    const duplicate = this.categoriesService
      .categories()
      .find((c) => c.kind === kind && names.some((n) => n.toLowerCase() === c.name.toLowerCase()));
    if (duplicate) throw new Error(`A ${kind} category named "${duplicate.name}" already exists.`);

    return {
      summary: `Create ${names.length} ${kind} ${names.length === 1 ? 'category' : 'categories'}: ${names.join(', ')}.`,
      fields: [
        ...names.map((name, index) => field(`${index + 1}. Name`, name)),
        field('Type', kind.charAt(0).toUpperCase() + kind.slice(1)),
      ],
      args: { kind, names },
    };
  }

  private async runCreateCategories(args: Record<string, unknown>): Promise<string> {
    const kind = args['kind'] as CategoryKind;
    const names = (args['names'] as unknown[]).map(String);
    const results: string[] = [];
    for (const [index, name] of names.entries()) {
      try {
        const created = await this.categoriesService.create(name, kind);
        if (!created) throw new Error('The category could not be created.');
        results.push(`Created the category "${created.name}".`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const where = `"${name}" (${index + 1} of ${names.length})`;
        throw new Error(
          results.length
            ? `Saved ${results.length} of ${names.length} categories, then failed on ${where}: ${message}`
            : `Failed on ${where}: ${message}`,
        );
      }
    }
    return results.join(' ');
  }

  private prepareDeleteCategory(args: Record<string, unknown>): PreparedAction {
    const ref = requireRef(args, ['name', 'category', 'category_id'], 'name');
    const category = this.findCategory(ref);
    return {
      summary: `Delete the category "${category.name}".`,
      fields: [
        field('Name', category.name),
        field('Type', category.kind.charAt(0).toUpperCase() + category.kind.slice(1)),
      ],
      args: { category_id: category.id },
    };
  }

  private async runDeleteCategory(args: Record<string, unknown>): Promise<string> {
    const category = this.findCategory(String(args['category_id']));
    await this.categoriesService.delete(category.id);
    return `Deleted the category "${category.name}".`;
  }

  // --------------------------------------------------------------- people

  private prepareCreatePerson(args: Record<string, unknown>): PreparedAction {
    const name = requireString(args, 'name', 'name');
    const phone = argString(args, 'phone') ?? null;
    if (phone && !/^\+[1-9]\d{1,14}$/.test(phone)) {
      throw new Error('phone must be in E.164 format, e.g. +919876543210.');
    }
    const duplicate = this.peopleService
      .people()
      .find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (duplicate) throw new Error(`A person named "${duplicate.name}" already exists.`);

    return {
      summary: `Add ${name}${phone ? ` (${phone})` : ''} to your people.`,
      fields: phone ? [field('Name', name), field('Phone', phone)] : [field('Name', name)],
      args: { name, phone },
    };
  }

  private async runCreatePerson(args: Record<string, unknown>): Promise<string> {
    const created = await this.peopleService.create(
      String(args['name']),
      (args['phone'] as string | null) ?? null,
    );
    return `Added ${created.name} to your people.`;
  }

  private prepareDeletePerson(args: Record<string, unknown>): PreparedAction {
    const ref = requireRef(args, ['name', 'person', 'person_id'], 'name');
    const person = this.person(ref);
    return {
      summary: `Delete ${person.name}.`,
      fields: [field('Name', person.name), field('Phone', person.phone ?? '—')],
      args: { person_id: person.id },
    };
  }

  private async runDeletePerson(args: Record<string, unknown>): Promise<string> {
    const person = this.personById(String(args['person_id']));
    await this.peopleService.delete(person.id);
    return `Deleted ${person.name}.`;
  }

  // --------------------------------------------------------------- wallets

  private prepareCreateWallet(args: Record<string, unknown>): PreparedAction {
    const name = requireString(args, 'name', 'name');
    const initialBalance = argNumber(args, 'initial_balance') ?? 0;
    const minimumBalance = argNumber(args, 'minimum_balance') ?? 0;
    if (initialBalance < 0) throw new Error('initial_balance cannot be negative.');
    if (minimumBalance < 0) throw new Error('minimum_balance cannot be negative.');
    const duplicate = this.walletsService
      .wallets()
      .find((w) => w.name.toLowerCase() === name.toLowerCase());
    if (duplicate) throw new Error(`A wallet named "${duplicate.name}" already exists.`);
    // A near-miss ("Amazon Wallet" when "Amazon" exists) is the same wallet in
    // the user's head — sending the model back to the top-up tool beats
    // creating a second card that only clutters the wallet list. Only names
    // that start with each other count, so "Travel Fund" is still allowed
    // next to "Fund".
    const incoming = name.trim().toLowerCase();
    const nearMiss =
      incoming.length >= 3
        ? this.walletsService.wallets().find((w) => {
            const existing = w.name.trim().toLowerCase();
            return (
              existing !== incoming &&
              (existing.startsWith(incoming) || incoming.startsWith(existing))
            );
          })
        : undefined;
    if (nearMiss) {
      throw new Error(
        `"${nearMiss.name}" already looks like the wallet you mean — top it up with wallet_recharge instead of creating another wallet.`,
      );
    }

    const fields = [field('Name', name), field('Opening balance', money(initialBalance))];
    if (minimumBalance > 0) fields.push(field('Minimum balance', money(minimumBalance)));

    return {
      summary: `Create the wallet "${name}" with ${money(initialBalance)}.`,
      fields,
      args: { name, initial_balance: initialBalance, minimum_balance: minimumBalance },
    };
  }

  private async runCreateWallet(args: Record<string, unknown>): Promise<string> {
    const wallet = await this.walletsService.create({
      name: String(args['name']),
      initial_balance: Number(args['initial_balance']),
      minimum_balance: Number(args['minimum_balance']),
    });
    return `Created the wallet "${wallet.name}" with ${money(wallet.balance)}.`;
  }

  private prepareDeleteWallet(args: Record<string, unknown>): PreparedAction {
    const ref = requireRef(args, ['name', 'wallet', 'wallet_id'], 'name');
    const wallet = this.wallet(ref);
    if (Number(wallet.balance) !== 0) {
      throw new Error(
        `"${wallet.name}" still holds ${money(wallet.balance)} — spend or move it before deleting.`,
      );
    }
    return {
      summary: `Delete the wallet "${wallet.name}".`,
      fields: [field('Name', wallet.name), field('Balance', money(wallet.balance))],
      args: { wallet_id: wallet.id },
    };
  }

  private async runDeleteWallet(args: Record<string, unknown>): Promise<string> {
    const wallet = this.walletById(String(args['wallet_id']));
    await this.walletsService.deleteWallet(wallet.id);
    return `Deleted the wallet "${wallet.name}".`;
  }

  private prepareWalletRecharge(args: Record<string, unknown>): PreparedAction {
    const wallet = this.wallet(requireRef(args, WALLET_REF_KEYS, 'wallet'));
    const amount = requireAmount(args);
    const occurredOn = argDate(args) ?? todayIso();
    const notes = argString(args, 'notes') ?? null;
    const payment = this.paymentDetails(args, { recharge: true });

    const fields = [
      field('Wallet', wallet.name),
      field('Amount', money(amount)),
      field('Date', occurredOn),
      field('Funded from', payment.label),
    ];
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `Add ${money(amount)} to "${wallet.name}" from ${payment.label}.`,
      fields,
      args: {
        wallet_id: wallet.id,
        kind: 'recharge',
        amount,
        occurred_on: occurredOn,
        funding_mode: payment.mode,
        bank_account_id: payment.bankAccountId,
        notes,
        // Minted once per preview: the same confirmation retried reuses the
        // key (the RPC treats it as the row's primary key, so a replay can
        // never write a second recharge), and it must be a real uuid.
        idempotency_key: generateUuid(),
      },
    };
  }

  private async runWalletRecharge(args: Record<string, unknown>): Promise<string> {
    const wallet = this.walletById(String(args['wallet_id']));
    await this.walletsService.createTransaction({
      wallet_id: wallet.id,
      kind: 'recharge',
      amount: Number(args['amount']),
      occurred_on: String(args['occurred_on']),
      funding_mode: args['funding_mode'] as PaymentMode,
      bank_account_id: (args['bank_account_id'] as string | null) ?? null,
      notes: (args['notes'] as string | null) ?? null,
      idempotency_key: refArg(args, ['idempotency_key']) ?? generateUuid(),
    });
    return `Added ${money(Number(args['amount']))} to the wallet "${wallet.name}".`;
  }

  private prepareWalletSpend(args: Record<string, unknown>): PreparedAction {
    const wallet = this.wallet(requireRef(args, WALLET_REF_KEYS, 'wallet'));
    const amount = requireAmount(args);
    if (isGreaterCurrency(amount, Number(wallet.balance))) {
      throw new Error(
        `${money(amount)} is more than the ${money(wallet.balance)} available in "${wallet.name}".`,
      );
    }
    const occurredOn = argDate(args) ?? todayIso();
    const notes = argString(args, 'notes') ?? null;

    const fields = [
      field('Wallet', wallet.name),
      field('Amount', money(amount)),
      field('Date', occurredOn),
      field('Balance after', money(Number(wallet.balance) - amount)),
    ];
    if (notes) fields.push(field('What for', notes));

    return {
      summary: `Spend ${money(amount)} from "${wallet.name}".`,
      fields,
      args: {
        wallet_id: wallet.id,
        kind: 'spend',
        amount,
        occurred_on: occurredOn,
        funding_mode: null,
        bank_account_id: null,
        notes,
        idempotency_key: generateUuid(),
      },
    };
  }

  private async runWalletSpend(args: Record<string, unknown>): Promise<string> {
    const wallet = this.walletById(String(args['wallet_id']));
    await this.walletsService.createTransaction({
      wallet_id: wallet.id,
      kind: 'spend',
      amount: Number(args['amount']),
      occurred_on: String(args['occurred_on']),
      funding_mode: null,
      bank_account_id: null,
      notes: (args['notes'] as string | null) ?? null,
      idempotency_key: refArg(args, ['idempotency_key']) ?? generateUuid(),
    });
    return `Spent ${money(Number(args['amount']))} from the wallet "${wallet.name}".`;
  }

  // --------------------------------------------------------------- budgets

  private prepareCreateBudget(args: Record<string, unknown>): PreparedAction {
    const amount = requireAmount(args);
    const period = requireEnum(args, 'period', BUDGET_PERIODS);
    const category = this.optionalCategory(refArg(args, CATEGORY_REF_KEYS));

    const startDate = argDate(args, 'start_date');
    const endDate = argDate(args, 'end_date');
    let start: string;
    let end: string;
    if (period === 'custom') {
      if (!startDate || !endDate) {
        throw new Error('custom budgets need both start_date and end_date.');
      }
      if (endDate < startDate) throw new Error('end_date must be on or after start_date.');
      start = startDate;
      end = endDate;
    } else {
      const range = periodRange(period, startDate ?? todayIso());
      start = range.start;
      end = endDate ?? range.end;
      if (end < start) throw new Error('end_date must be on or on after start_date.');
    }

    const name =
      argString(args, 'name') ?? (category ? category.name : `${capitalize(period)} budget`);

    const fields = [
      field('Name', name),
      field('Scope', category ? category.name : 'Overall spending'),
      field('Limit', money(amount)),
      field('Period', capitalize(period)),
      field('Dates', `${start} → ${end}`),
    ];

    return {
      summary: `Budget "${name}" with a limit of ${money(amount)} (${capitalize(period)}).`,
      fields,
      args: {
        name,
        category_id: category?.id ?? null,
        amount,
        period,
        start_date: start,
        end_date: end,
      },
    };
  }

  private async runCreateBudget(args: Record<string, unknown>): Promise<string> {
    const budget = await this.budgetsService.create({
      name: String(args['name']),
      category_id: (args['category_id'] as string | null) ?? null,
      amount: Number(args['amount']),
      period: args['period'] as 'weekly' | 'monthly' | 'yearly' | 'custom',
      start_date: String(args['start_date']),
      end_date: String(args['end_date']),
      recurring: false,
      thresholds: [50, 75, 90, 100],
    });
    const scope = budget.category_id ? this.categoryName(budget.category_id) : 'overall spending';
    return `Created the budget "${budget.name}" with a limit of ${money(budget.amount)} for ${scope}.`;
  }

  private prepareUpdateBudget(args: Record<string, unknown>): PreparedAction {
    const ref = requireRef(args, BUDGET_REF_KEYS, 'budget');
    const budget = this.findBudget(ref);
    if (has(args, 'period')) {
      throw new Error(
        "A budget's period cannot be changed — delete it and create a new one instead.",
      );
    }

    const patch: Record<string, unknown> = {};
    const fields = [field('Budget', budget.name)];

    if (has(args, 'name')) {
      const name = requireString(args, 'name', 'name');
      patch['name'] = name;
      fields.push(field('Name', changed(budget.name, name)));
    }
    if (has(args, 'amount')) {
      const amount = requireAmount(args);
      patch['amount'] = amount;
      fields.push(field('Limit', changed(money(budget.amount), money(amount))));
    }
    if (has(args, 'category')) {
      const category = this.optionalCategory(refArg(args, CATEGORY_REF_KEYS));
      patch['category_id'] = category?.id ?? null;
      fields.push(
        field(
          'Category',
          changed(this.categoryName(budget.category_id) ?? 'Overall', category?.name ?? 'Overall'),
        ),
      );
    }
    if (has(args, 'recurring')) {
      const recurring = args['recurring'];
      if (typeof recurring !== 'boolean') throw new Error('recurring must be true or false.');
      patch['recurring'] = recurring;
      fields.push(
        field('Recurring', changed(budget.recurring ? 'Yes' : 'No', recurring ? 'Yes' : 'No')),
      );
    }

    if (Object.keys(patch).length === 0) {
      throw new Error(
        'Nothing to change — include at least one of name, amount, category or recurring.',
      );
    }

    return {
      summary: `Update the budget "${budget.name}".`,
      fields,
      args: { budget_id: budget.id, patch },
    };
  }

  private async runUpdateBudget(args: Record<string, unknown>): Promise<string> {
    const budget = this.findBudgetById(String(args['budget_id']));
    const patch = args['patch'] as Record<string, unknown>;
    await this.budgetsService.update(budget.id, patch, { confirmCategoryChange: true });
    const label = (patch['name'] as string | undefined) ?? budget.name;
    const limit = (patch['amount'] as number | undefined) ?? Number(budget.amount);
    return `Updated the budget "${label}" to a limit of ${money(limit)}.`;
  }

  private prepareDeleteBudget(args: Record<string, unknown>): PreparedAction {
    const ref = requireRef(args, BUDGET_REF_KEYS, 'budget');
    const budget = this.findBudget(ref);
    return {
      summary: `Delete the budget "${budget.name}".`,
      fields: [
        field('Name', budget.name),
        field('Scope', this.categoryName(budget.category_id) ?? 'Overall spending'),
        field('Limit', money(budget.amount)),
        field('Period', capitalize(budget.period)),
      ],
      args: { budget_id: budget.id },
    };
  }

  private async runDeleteBudget(args: Record<string, unknown>): Promise<string> {
    const budget = this.findBudgetById(String(args['budget_id']));
    await this.budgetsService.delete(budget.id);
    return `Deleted the budget "${budget.name}".`;
  }

  // ------------------------------------------------------------- transfers

  private prepareCreateTransfer(args: Record<string, unknown>): PreparedAction {
    const source = this.bankAccount(requireRef(args, ['from', 'from_account', 'source'], 'from'));
    const destination = this.bankAccount(
      requireRef(args, ['to', 'to_account', 'destination'], 'to'),
    );
    if (source.id === destination.id) {
      throw new Error('from and to must be different bank accounts.');
    }
    const amount = requireAmount(args);
    const occurredOn = argDate(args) ?? todayIso();
    const notes = argString(args, 'notes') ?? null;

    const fields = [
      field('From', this.accountLabel(source)),
      field('To', this.accountLabel(destination)),
      field('Amount', money(amount)),
      field('Date', occurredOn),
    ];
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `Move ${money(amount)} from ${this.accountLabel(source)} to ${this.accountLabel(
        destination,
      )}.`,
      fields,
      args: {
        source_account_id: source.id,
        destination_account_id: destination.id,
        amount,
        occurred_on: occurredOn,
        notes,
      },
    };
  }

  private async runCreateTransfer(args: Record<string, unknown>): Promise<string> {
    const source = this.bankAccountById(String(args['source_account_id']));
    const destination = this.bankAccountById(String(args['destination_account_id']));
    await this.transfersService.create({
      source_account_id: source.id,
      destination_account_id: destination.id,
      amount: Number(args['amount']),
      occurred_on: String(args['occurred_on']),
      notes: (args['notes'] as string | null) ?? null,
    });
    return `Moved ${money(Number(args['amount']))} from ${this.accountLabel(
      source,
    )} to ${this.accountLabel(destination)}.`;
  }

  private prepareDeleteTransfer(args: Record<string, unknown>): PreparedAction {
    const transferId = requireString(args, 'transfer_id', 'transfer_id');
    const transfer = this.transfersService.transfers().find((t) => t.id === transferId);
    if (!transfer) throw new Error(`No transfer with id "${transferId}" — check the snapshot.`);

    const source = this.bankAccountById(transfer.source_account_id);
    const destination = this.bankAccountById(transfer.destination_account_id);

    return {
      summary: `Delete the ${transfer.occurred_on} transfer of ${money(transfer.amount)}.`,
      fields: [
        field('From', this.accountLabel(source)),
        field('To', this.accountLabel(destination)),
        field('Amount', money(transfer.amount)),
        field('Date', transfer.occurred_on),
      ],
      args: { transfer_id: transfer.id },
    };
  }

  private async runDeleteTransfer(args: Record<string, unknown>): Promise<string> {
    const transfer = this.transfersService
      .transfers()
      .find((t) => t.id === String(args['transfer_id']));
    if (!transfer) throw new Error('That transfer no longer exists.');
    await this.transfersService.delete(transfer.id);
    return `Deleted the ${money(transfer.amount)} transfer of ${transfer.occurred_on}.`;
  }

  // ---------------------------------------------------------- subscriptions

  private prepareCreateSubscription(args: Record<string, unknown>): PreparedAction {
    const name = requireString(args, 'name', 'name');
    const amount = requireAmount(args);
    const cycle = requireEnum(args, 'billing_cycle', BILLING_CYCLES);
    const startDate = argDate(args, 'start_date') ?? todayIso();
    const renewalDate = argDate(args, 'next_renewal_date') ?? addCycle(startDate, cycle);
    if (renewalDate < startDate) {
      throw new Error('next_renewal_date must be on or after start_date.');
    }
    const category = argString(args, 'category') ?? 'Other';
    const notes = argString(args, 'notes') ?? null;
    const duplicate = this.subscriptionsService
      .subscriptions()
      .find((s) => s.name.toLowerCase() === name.toLowerCase() && s.status === 'active');
    if (duplicate)
      throw new Error(`You already have an active subscription named "${duplicate.name}".`);

    const fields = [
      field('Name', name),
      field('Category', category),
      field('Price', `${money(amount)} / ${cycle}`),
      field('Start', startDate),
      field('Renews', renewalDate),
    ];
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `${name} at ${money(amount)} per ${cycle}, renews ${renewalDate}.`,
      fields,
      args: {
        name,
        category,
        amount,
        billing_cycle: cycle,
        start_date: startDate,
        next_renewal_date: renewalDate,
        notes,
      },
    };
  }

  private async runCreateSubscription(args: Record<string, unknown>): Promise<string> {
    const created = await this.subscriptionsService.create({
      name: String(args['name']),
      category: String(args['category']),
      amount: Number(args['amount']),
      billing_cycle: args['billing_cycle'] as SubscriptionBillingCycle,
      start_date: String(args['start_date']),
      next_renewal_date: String(args['next_renewal_date']),
      notes: (args['notes'] as string | null) ?? null,
    });
    return `Added the subscription "${created.name}" at ${money(created.amount)} per ${created.billing_cycle}.`;
  }

  private prepareUpdateSubscription(args: Record<string, unknown>): PreparedAction {
    const ref = requireRef(args, SUBSCRIPTION_REF_KEYS, 'subscription');
    const subscription = this.findSubscription(ref);

    const patch: Record<string, unknown> = {};
    const fields = [field('Subscription', subscription.name)];

    if (has(args, 'name')) {
      const name = requireString(args, 'name', 'name');
      patch['name'] = name;
      fields.push(field('Name', changed(subscription.name, name)));
    }
    if (has(args, 'amount')) {
      const amount = requireAmount(args);
      patch['amount'] = amount;
      fields.push(field('Price', changed(money(subscription.amount), money(amount))));
    }
    if (has(args, 'billing_cycle')) {
      const cycle = requireEnum(args, 'billing_cycle', BILLING_CYCLES);
      patch['billing_cycle'] = cycle;
      fields.push(field('Cycle', changed(subscription.billing_cycle, cycle)));
    }
    if (has(args, 'next_renewal_date')) {
      const renewal = argDate(args, 'next_renewal_date') ?? '';
      if (renewal < subscription.start_date) {
        throw new Error('next_renewal_date must be on or after the start date.');
      }
      patch['next_renewal_date'] = renewal;
      fields.push(field('Renews', changed(subscription.next_renewal_date, renewal)));
    }
    if (has(args, 'status')) {
      const status = requireEnum(args, 'status', SUBSCRIPTION_STATUSES);
      patch['status'] = status;
      fields.push(field('Status', changed(subscription.status, status)));
    }
    if (has(args, 'notes')) {
      const notes = argString(args, 'notes') ?? null;
      patch['notes'] = notes;
      fields.push(field('Notes', changed(subscription.notes ?? '—', notes ?? '—')));
    }

    if (Object.keys(patch).length === 0) {
      throw new Error(
        'Nothing to change — include at least one of name, amount, billing_cycle, next_renewal_date, status or notes.',
      );
    }

    return {
      summary: `Update the subscription "${subscription.name}".`,
      fields,
      args: { subscription_id: subscription.id, patch },
    };
  }

  private async runUpdateSubscription(args: Record<string, unknown>): Promise<string> {
    const subscription = this.findSubscriptionById(String(args['subscription_id']));
    const patch = args['patch'] as Record<string, unknown>;
    const updated = await this.subscriptionsService.update(subscription.id, patch);
    if (!updated) throw new Error('That subscription no longer exists.');
    const label = (patch['name'] as string | undefined) ?? updated.name;
    return `Updated the subscription "${label}".`;
  }

  private prepareDeleteSubscription(args: Record<string, unknown>): PreparedAction {
    const ref = requireRef(args, SUBSCRIPTION_REF_KEYS, 'subscription');
    const subscription = this.findSubscription(ref);
    return {
      summary: `Delete the subscription "${subscription.name}".`,
      fields: [
        field('Name', subscription.name),
        field('Price', `${money(subscription.amount)} / ${subscription.billing_cycle}`),
        field('Renews', subscription.next_renewal_date),
        field('Status', subscription.status),
      ],
      args: { subscription_id: subscription.id },
    };
  }

  private async runDeleteSubscription(args: Record<string, unknown>): Promise<string> {
    const subscription = this.findSubscriptionById(String(args['subscription_id']));
    await this.subscriptionsService.delete(subscription.id);
    return `Deleted the subscription "${subscription.name}".`;
  }

  // -------------------------------------------------------------- interest

  private prepareCreateInterest(args: Record<string, unknown>): PreparedAction {
    const account = this.bankAccount(requireRef(args, ACCOUNT_REF_KEYS, 'bank_account'));
    const amount = requireAmount(args);
    const occurredOn = argDate(args) ?? todayIso();
    const notes = argString(args, 'notes') ?? null;

    const fields = [
      field('Account', this.accountLabel(account)),
      field('Amount', money(amount)),
      field('Date', occurredOn),
    ];
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `Record ${money(amount)} of interest received into ${this.accountLabel(account)}.`,
      fields,
      args: { bank_account_id: account.id, amount, occurred_on: occurredOn, notes },
    };
  }

  private async runCreateInterest(args: Record<string, unknown>): Promise<string> {
    const account = this.bankAccountById(String(args['bank_account_id']));
    await this.interestService.createEntry({
      bank_account_id: account.id,
      amount: Number(args['amount']),
      occurred_on: String(args['occurred_on']),
      notes: (args['notes'] as string | null) ?? null,
    });
    return `Recorded ${money(Number(args['amount']))} of interest into ${this.accountLabel(account)}.`;
  }

  private prepareDisposeInterest(args: Record<string, unknown>): PreparedAction {
    const amount = requireAmount(args);
    const pending = this.interestService.pendingBalance();
    if (isGreaterCurrency(amount, Number(pending))) {
      throw new Error(
        `Cannot dispose ${money(amount)} — only ${money(pending)} of interest has been recorded.`,
      );
    }
    const occurredOn = argDate(args) ?? todayIso();
    const recipient = argString(args, 'recipient') ?? null;
    const purpose = argString(args, 'purpose') ?? null;
    const notes = argString(args, 'notes') ?? null;

    const fields = [
      field('Amount', money(amount)),
      field('Date', occurredOn),
      field('Balance after', money(Number(pending) - amount)),
    ];
    if (recipient) fields.push(field('Recipient', recipient));
    if (purpose) fields.push(field('Purpose', purpose));
    if (notes) fields.push(field('Notes', notes));

    return {
      summary: `Give away ${money(amount)} of the ${money(pending)} recorded interest.`,
      fields,
      args: { amount, occurred_on: occurredOn, recipient, purpose, notes },
    };
  }

  private async runDisposeInterest(args: Record<string, unknown>): Promise<string> {
    const disposed = await this.interestService.recordDisposal({
      amount: Number(args['amount']),
      occurred_on: String(args['occurred_on']),
      notes: (args['notes'] as string | null) ?? null,
      recipient: (args['recipient'] as string | null) ?? null,
      purpose: (args['purpose'] as string | null) ?? null,
    });
    const total = disposed.reduce((sum, row) => sum + Number(row.amount), 0);
    return `Disposed ${money(total)} of interest.`;
  }

  private prepareDeleteInterest(args: Record<string, unknown>): PreparedAction {
    const entryId = requireString(args, 'entry_id', 'entry_id');
    const entry = this.findInterestEntry(entryId);
    const account = this.bankAccountById(entry.bank_account_id);

    return {
      summary: `Delete the ${entry.occurred_on} interest entry of ${money(entry.amount)}.`,
      fields: [
        field('Account', this.accountLabel(account)),
        field('Amount', money(entry.amount)),
        field('Date', entry.occurred_on),
        field('Stage', entry.stage === 'received' ? 'Received' : 'Disposed'),
        field('Notes', entry.notes ?? '—'),
      ],
      args: { entry_id: entry.id },
    };
  }

  private async runDeleteInterest(args: Record<string, unknown>): Promise<string> {
    const entry = this.findInterestEntry(String(args['entry_id']));
    await this.interestService.deleteEntry(entry.id);
    return `Deleted the ${money(entry.amount)} interest entry from ${entry.occurred_on}.`;
  }

  // ------------------------------------------------------------- resolvers

  private optionalCategory(ref: string | undefined): Category | null {
    if (!ref) return null;
    return this.findCategory(ref);
  }

  private findCategory(ref: string): Category {
    const list = this.categoriesService.categories();
    const found = matchRef(list, ref, (c) => c.name);
    if (!found)
      this.noMatch(
        'category',
        ref,
        list.map((c) => c.name),
        'create_category',
      );
    return found;
  }

  private categoryName(id: string | null): string | null {
    if (!id) return null;
    return this.categoriesService.categories().find((c) => c.id === id)?.name ?? null;
  }

  private person(ref: string): Person {
    const list = this.peopleService.people();
    const found = matchRef(list, ref, (p) => p.name);
    if (!found)
      this.noMatch(
        'person',
        ref,
        list.map((p) => p.name),
        'create_person',
      );
    return found;
  }

  private personById(id: string): Person {
    const found = this.peopleService.people().find((p) => p.id === id);
    if (!found) throw new Error('That person no longer exists.');
    return found;
  }

  private wallet(ref: string): Wallet {
    const list = this.walletsService.wallets();
    const found = matchRef(list, ref, (w) => w.name);
    if (!found)
      this.noMatch(
        'wallet',
        ref,
        list.map((w) => w.name),
        'create_wallet',
      );
    return found;
  }

  private walletById(id: string): Wallet {
    const found = this.walletsService.wallets().find((w) => w.id === id);
    if (!found) throw new Error('That wallet no longer exists.');
    return found;
  }

  private bankAccount(ref: string): BankAccount {
    const list = this.bankAccountsService.bankAccounts();
    // Matched on the full label only: falling back to bank_name alone would
    // silently pick the first of two accounts at the same bank.
    const found = matchRef(list, ref, (a) => this.accountLabel(a));
    if (!found)
      this.noMatch(
        'bank account',
        ref,
        list.map((a) => this.accountLabel(a)),
        undefined,
        'Bank accounts cannot be created from chat — pick one of these.',
      );
    return found;
  }

  private bankAccountById(id: string): BankAccount {
    const found = this.bankAccountsService.bankAccounts().find((a) => a.id === id);
    if (!found) throw new Error('That bank account no longer exists.');
    return found;
  }

  private accountLabel(account: BankAccount): string {
    return [account.bank_name, account.account_name].filter(Boolean).join(' ').trim() || 'Account';
  }

  private findHeldPerson(ref: string): MoneyHeldBalance {
    const list = this.moneyHeldService.balances();
    const found =
      matchRef(list, ref, (b) => b.name) ?? list.find((b) => b.personId === ref) ?? null;
    if (found) return found;

    // The person may exist in People without being tracked for held money yet
    // — the card will show that they get added when the action is confirmed.
    const people = this.peopleService.people();
    const person = matchRef(people, ref, (p) => p.name);
    if (person) {
      return {
        id: '',
        personId: person.id,
        name: person.name,
        received: 0,
        returned: 0,
        outstanding: 0,
        records: [],
      };
    }
    this.noMatch(
      'person',
      ref,
      people.map((p) => p.name),
      'create_person',
    );
  }

  private findHeldPersonById(id: string): MoneyHeldBalance {
    const found = this.moneyHeldService.balances().find((b) => b.id === id);
    if (!found) throw new Error('That money-held person no longer exists.');
    return found;
  }

  private findMoneyHeldRecord(args: Record<string, unknown>): MoneyHeldTransaction {
    const records = this.moneyHeldService.balances().flatMap((balance) => balance.records);

    const recordId = argString(args, 'record_id');
    if (recordId) {
      const found = records.find((r) => r.id === recordId);
      if (!found)
        throw new Error(`No money-held record with id "${recordId}" — check the snapshot.`);
      return found;
    }

    const personRef = argString(args, 'person');
    const amount = argNumber(args, 'amount');
    const date = argDate(args, 'date');
    if (!personRef || amount === undefined) {
      throw new Error('Provide record_id, or person and amount to identify the record.');
    }
    const balance = this.findHeldPerson(personRef);
    const matches = records.filter(
      (r) =>
        r.held_person_id === balance.id &&
        Math.abs(Number(r.amount) - amount) < 0.005 &&
        (!date || r.occurred_on === date),
    );
    if (matches.length === 0) {
      throw new Error(`No money-held record of ${money(amount)} found for ${balance.name}.`);
    }
    if (matches.length > 1) {
      throw new Error(
        `${matches.length} records match — use record_id from the snapshot to pick one.`,
      );
    }
    return matches[0];
  }

  private findDebt(args: Record<string, unknown>): Debt {
    const debtId = argString(args, 'debt_id');
    const list = this.debtsService.debts();
    if (debtId) {
      const found = list.find((d) => d.id === debtId);
      if (!found) throw new Error(`No debt with id "${debtId}" — check the snapshot.`);
      return found;
    }

    const personRef = refArg(args, PERSON_REF_KEYS);
    if (!personRef) throw new Error('Provide debt_id, or person (and direction) to pick the debt.');
    const person = this.person(personRef);
    const direction = argEnum(args, 'direction', DEBT_DIRECTIONS);

    let matches = list.filter((d) => d.person_id === person.id);
    if (direction) matches = matches.filter((d) => d.direction === direction);
    const open = matches.filter((d) => Number(d.outstanding) > 0);
    if (open.length > 0) matches = open;
    if (matches.length === 0) {
      throw new Error(`No${direction ? ` ${direction}` : ''} debt found for ${person.name}.`);
    }
    if (matches.length > 1) {
      throw new Error(
        `${matches.length} debts match ${person.name} — use debt_id from the snapshot to pick one.`,
      );
    }
    return matches[0];
  }

  private findBudget(ref: string) {
    const list = this.budgetsService.budgets().filter((b) => !b.is_historical);
    const found = matchRef(list, ref, (b) => b.name);
    if (!found)
      this.noMatch(
        'budget',
        ref,
        list.map((b) => b.name),
        'create_budget',
      );
    return found;
  }

  private findBudgetById(id: string) {
    const found = this.budgetsService.budgets().find((b) => b.id === id);
    if (!found) throw new Error('That budget no longer exists.');
    return found;
  }

  private findSubscription(ref: string): Subscription {
    const list = this.subscriptionsService.subscriptions();
    const found = matchRef(list, ref, (s) => s.name);
    if (!found)
      this.noMatch(
        'subscription',
        ref,
        list.map((s) => s.name),
        'create_subscription',
      );
    return found;
  }

  private findSubscriptionById(id: string): Subscription {
    const found = this.subscriptionsService.subscriptions().find((s) => s.id === id);
    if (!found) throw new Error('That subscription no longer exists.');
    return found;
  }

  private findInterestEntry(id: string): InterestEntry {
    const found = this.interestService.entries().find((e) => e.id === id);
    if (!found) throw new Error(`No interest entry with id "${id}" — check the snapshot.`);
    return found;
  }

  // ---------------------------------------------------------------- misc

  /**
   * Resolves how a payment moved. A recharge always needs a funding source;
   * for every other tool `bank` without an account is a plain bank payment
   * (the services accept a null account).
   */
  private paymentDetails(
    args: Record<string, unknown>,
    opts: { recharge?: boolean } = {},
  ): { mode: PaymentMode; bankAccountId: string | null; label: string } {
    const bankRef = argString(args, 'bank_account');
    let mode =
      argEnum(args, 'payment_mode', PAYMENT_MODES) ?? argEnum(args, 'funding_mode', PAYMENT_MODES);
    if (bankRef) mode = 'bank';
    if (!mode) mode = 'cash';

    if (mode === 'bank') {
      if (!bankRef) {
        if (opts.recharge) {
          throw new Error(
            'funding_mode is "bank" but no bank_account was given — pass bank_account (name or id), or omit funding_mode to use cash.',
          );
        }
        return { mode: 'bank', bankAccountId: null, label: 'Bank' };
      }
      const account = this.bankAccount(bankRef);
      return { mode: 'bank', bankAccountId: account.id, label: this.accountLabel(account) };
    }
    return { mode: 'cash', bankAccountId: null, label: 'Cash' };
  }

  /**
   * Rejects an unresolvable reference with the real options.
   *
   * The guidance depends on whether there is anything to pick from: an empty
   * roster genuinely needs a `create_*` call, but a populated one is usually
   * a near-miss — and telling the model to "create it first" when the entry
   * already exists is what produced duplicate wallets, so that advice is only
   * ever offered when the list is empty.
   */
  private noMatch(
    kind: string,
    ref: string,
    available: string[],
    createTool?: string,
    note?: string,
  ): never {
    const options = available.slice(0, 12).join(', ');
    const suffix = available.length > 12 ? `, … (${available.length} total)` : '';
    const detail = options
      ? `No ${kind} matches "${ref}". Available: ${options}${suffix}.`
      : `No ${kind} matches "${ref}" — there are none yet.`;
    const guidance = !available.length
      ? createTool
        ? `Create it first with ${createTool}.`
        : ''
      : `Use one of the exact names or ids listed${
          createTool ? ` — or create it with ${createTool} if none of them is the one you mean` : ''
        }.`;
    const parts = [detail, guidance, note].filter(Boolean);
    throw new Error(parts.join(' '));
  }
}

// ----------------------------------------------------------------- helpers

/**
 * Error for a tool name the catalogue does not know. The full name list
 * travels back to the model as the tool result, so it can retry with a valid
 * name instead of the turn failing.
 */
function unknownAction(name: string): Error {
  return new Error(
    `Unknown assistant action "${name}". Valid tools: ${CHAT_TOOL_NAMES.join(', ')}.`,
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** One billing cycle after an ISO date (clamped to the target month's end). */
function addCycle(startIso: string, cycle: SubscriptionBillingCycle): string {
  const [year, month, day] = startIso.split('-').map(Number);
  const base = new Date(year, month - 1, day);
  switch (cycle) {
    case 'weekly':
      return toIsoDate(new Date(base.getFullYear(), base.getMonth(), base.getDate() + 7));
    case 'monthly':
    case 'quarterly': {
      const addMonths = cycle === 'monthly' ? 1 : 3;
      const target = new Date(base.getFullYear(), base.getMonth() + addMonths, 1);
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      return toIsoDate(new Date(target.getFullYear(), target.getMonth(), Math.min(day, lastDay)));
    }
    case 'yearly': {
      const target = new Date(base.getFullYear() + 1, base.getMonth(), 1);
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      return toIsoDate(new Date(target.getFullYear(), target.getMonth(), Math.min(day, lastDay)));
    }
  }
}
