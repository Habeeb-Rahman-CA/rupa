/**
 * Tool catalogue for Rūpa Intelligence: the schemas the model sees when the
 * provider supports native tool calling, plus the shared types exchanged
 * between the assistant service (which drives the conversation) and the tool
 * executor (which previews and performs the writes).
 *
 * Every tool maps onto an existing Angular service — no new write paths are
 * introduced here. Nothing is ever written from a schema: the executor builds
 * a `PendingChatAction` first, and only an explicit user confirmation runs it.
 */

export type ChatActionVerb = 'create' | 'update' | 'delete';

/** The data families the assistant may change. */
export type ChatActionEntity =
  | 'transaction'
  | 'money_held'
  | 'debt'
  | 'category'
  | 'person'
  | 'wallet'
  | 'budget'
  | 'transfer'
  | 'subscription'
  | 'interest';

/** One tool invocation parsed out of a provider response. */
export interface ChatToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/** One resolved line shown on the confirmation card. */
export interface ChatActionField {
  label: string;
  value: string;
}

export type ChatActionStatus = 'pending' | 'executing' | 'done' | 'failed' | 'cancelled';

/** A prepared (not yet executed) change the user must confirm. */
export interface PendingChatAction {
  /** Stable id — the chat message that carries this card shares it. */
  id: string;
  tool: string;
  entity: ChatActionEntity;
  verb: ChatActionVerb;
  /** Short heading, e.g. "Add transaction". */
  title: string;
  /** One-line human summary of what will change. */
  summary: string;
  /** Resolved, display-ready details (names, not raw ids). */
  fields: ChatActionField[];
  /** Resolved arguments the executor will run on confirm. */
  args: Record<string, unknown>;
  status: ChatActionStatus;
  /** Failure text when `status === 'failed'`. */
  error?: string;
  /**
   * Set when this card prepares several independent changes that were sent
   * in one model response: each entry is a complete single-change action,
   * run in order on confirm. `title`, `summary` and `fields` then describe
   * the batch as a whole and `args` is unused — `execute()` dispatches on
   * `steps` instead of `tool`.
   */
  steps?: PendingChatAction[];
}

// ------------------------------------------------------------------ schemas

export interface JsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array';
  description: string;
  enum?: readonly string[];
  format?: string;
  /** Element schema when `type` is `array`. */
  items?: JsonSchemaProperty;
}

export interface ChatToolSpec {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, JsonSchemaProperty>;
    required?: string[];
    additionalProperties: false;
  };
}

/** OpenAI-compatible `tools` entry sent to `/chat/completions`. */
export interface OpenAiToolSpec {
  type: 'function';
  function: ChatToolSpec;
}

/** Static metadata for every tool the assistant can call. */
export interface ChatToolMeta {
  entity: ChatActionEntity;
  verb: ChatActionVerb;
  title: string;
}

const str = (description: string): JsonSchemaProperty => ({ type: 'string', description });
const num = (description: string): JsonSchemaProperty => ({ type: 'number', description });
const bool = (description: string): JsonSchemaProperty => ({ type: 'boolean', description });
const date = (description: string): JsonSchemaProperty => ({
  type: 'string',
  description,
  format: 'YYYY-MM-DD',
});
const enumOf = (values: readonly string[], description: string): JsonSchemaProperty => ({
  type: 'string',
  description,
  enum: values,
});
const arrayOf = (items: JsonSchemaProperty, description: string): JsonSchemaProperty => ({
  type: 'array',
  description,
  items,
});

const DATE_HINT = 'Defaults to today when omitted.';

/**
 * Every tool the assistant may call, with the argument descriptions the model
 * reads. Names are stable: the JSON fallback path matches on them too.
 */
export const CHAT_TOOL_SPECS: ChatToolSpec[] = [
  {
    name: 'add_transaction',
    description: 'Record a new income or expense transaction.',
    parameters: {
      type: 'object',
      properties: {
        amount: num('Positive amount.'),
        direction: enumOf(['in', 'out'], '"in" = money received, "out" = money spent.'),
        category: str('Existing category name or id from the snapshot. Omit for uncategorized.'),
        date: date(`Transaction date. ${DATE_HINT}`),
        notes: str('Free-text note / merchant name.'),
        payment_mode: enumOf(['cash', 'bank'], 'How it was paid. Defaults to cash.'),
        bank_account: str('Bank account name or id — required when payment_mode is "bank".'),
      },
      required: ['amount', 'direction'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_transaction',
    description:
      'Change the amount, direction, category, date or notes of an existing transaction. ' +
      'The transaction_id comes from the snapshot.',
    parameters: {
      type: 'object',
      properties: {
        transaction_id: str('id of the transaction to change.'),
        amount: num('New amount.'),
        direction: enumOf(['in', 'out'], 'New direction.'),
        category: str('New category name or id.'),
        date: date('New date.'),
        notes: str('New notes.'),
      },
      required: ['transaction_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_transaction',
    description: 'Delete an existing transaction. The transaction_id comes from the snapshot.',
    parameters: {
      type: 'object',
      properties: { transaction_id: str('id of the transaction to delete.') },
      required: ['transaction_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'record_money_held',
    description: 'Record cash held for (or returned by) a person in the money-held ledger.',
    parameters: {
      type: 'object',
      properties: {
        person: str('Person name or id from the snapshot.'),
        direction: enumOf(
          ['received', 'returned'],
          '"received" = you took money from them, "returned" = you gave it back.',
        ),
        amount: num('Positive amount.'),
        date: date(`Ledger date. ${DATE_HINT}`),
        payment_mode: enumOf(['cash', 'bank'], 'How it moved. Defaults to cash.'),
        bank_account: str('Bank account name or id — required when payment_mode is "bank".'),
        notes: str('Optional note.'),
      },
      required: ['person', 'direction', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_money_held',
    description: 'Delete one money-held ledger record. Prefer record_id from the snapshot.',
    parameters: {
      type: 'object',
      properties: {
        record_id: str('id of the ledger record.'),
        person: str('Person name — used with amount when record_id is unknown.'),
        amount: num('Amount of the record to delete.'),
        date: date('Date of the record to delete.'),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_debt',
    description: 'Open a new debt with a person (you owe them, or they owe you).',
    parameters: {
      type: 'object',
      properties: {
        person: str('Person name or id from the snapshot.'),
        direction: enumOf(
          ['i_owe', 'they_owe'],
          '"i_owe" = you borrowed, "they_owe" = they borrowed.',
        ),
        amount: num('Positive principal amount.'),
        reason: str('Why the debt exists.'),
        date: date(`Date it was taken. ${DATE_HINT}`),
        payment_mode: enumOf(['cash', 'bank'], 'Defaults to cash.'),
        bank_account: str('Bank account name or id when payment_mode is "bank".'),
      },
      required: ['person', 'direction', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'record_debt_payment',
    description: 'Record a payment against an open debt.',
    parameters: {
      type: 'object',
      properties: {
        debt_id: str('id of the debt — preferred over person + direction.'),
        person: str('Person name of the debtor — used when debt_id is unknown.'),
        direction: enumOf(['i_owe', 'they_owe'], 'Which debt of that person.'),
        amount: num('Positive payment amount, not more than outstanding.'),
        date: date(`Payment date. ${DATE_HINT}`),
        notes: str('Optional note.'),
      },
      required: ['amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_debt',
    description: 'Delete a debt entirely (with its linked transactions).',
    parameters: {
      type: 'object',
      properties: {
        debt_id: str('id of the debt — preferred over person + direction.'),
        person: str('Person name — used when debt_id is unknown.'),
        direction: enumOf(['i_owe', 'they_owe'], 'Which debt of that person.'),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_category',
    description: 'Create a new spending/income/savings category.',
    parameters: {
      type: 'object',
      properties: {
        name: str('Category name (max 40 characters).'),
        kind: enumOf(['expense', 'income', 'savings'], 'What the category is for.'),
      },
      required: ['name', 'kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_categories',
    description:
      'Create SEVERAL categories in one call — use this instead of multiple create_category calls whenever the user asks for more than one category.',
    parameters: {
      type: 'object',
      properties: {
        names: arrayOf(
          str('One category name (max 40 characters).'),
          'All the category names to create, in one list.',
        ),
        kind: enumOf(['expense', 'income', 'savings'], 'Applies to every name in the list.'),
      },
      required: ['names', 'kind'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_category',
    description: 'Delete a category that has no transactions or budgets attached.',
    parameters: {
      type: 'object',
      properties: { name: str('Category name or id.') },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_person',
    description: 'Add a person (used for debts and money held).',
    parameters: {
      type: 'object',
      properties: {
        name: str('Person name (max 100 characters).'),
        phone: str('Optional phone in E.164 format, e.g. +919876543210.'),
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_person',
    description: 'Delete a person who has no linked debts or money-held records.',
    parameters: {
      type: 'object',
      properties: { name: str('Person name or id.') },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_wallet',
    description: 'Create a wallet.',
    parameters: {
      type: 'object',
      properties: {
        name: str('Wallet name.'),
        initial_balance: num('Starting balance, 0 or more. Defaults to 0.'),
        minimum_balance: num('Optional low-balance alert threshold.'),
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_wallet',
    description: 'Delete a wallet (must have a zero balance and no transactions).',
    parameters: {
      type: 'object',
      properties: { name: str('Wallet name or id.') },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'wallet_recharge',
    description: 'Add money into a wallet (top-up).',
    parameters: {
      type: 'object',
      properties: {
        wallet: str('Wallet name or id from the snapshot.'),
        amount: num('Positive amount to add.'),
        date: date(`Recharge date. ${DATE_HINT}`),
        funding_mode: enumOf(
          ['cash', 'bank'],
          'Where the money came from. Defaults to cash, or bank when bank_account is given.',
        ),
        bank_account: str('Bank account name or id — required when funding_mode is "bank".'),
        notes: str('Optional note.'),
      },
      required: ['wallet', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'wallet_spend',
    description: 'Take money out of a wallet for spending.',
    parameters: {
      type: 'object',
      properties: {
        wallet: str('Wallet name or id from the snapshot.'),
        amount: num('Positive amount, not more than the wallet balance.'),
        date: date(`Spend date. ${DATE_HINT}`),
        notes: str('What it was spent on.'),
      },
      required: ['wallet', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_budget',
    description: 'Create a budget for a category or overall spending.',
    parameters: {
      type: 'object',
      properties: {
        name: str('Budget name. Defaults to the category name.'),
        category: str('Expense category name — omit for an overall budget.'),
        amount: num('Positive limit amount.'),
        period: enumOf(['weekly', 'monthly', 'yearly', 'custom'], 'Budget period.'),
        start_date: date(`Period start. ${DATE_HINT} Needed only for custom periods.`),
        end_date: date('Period end (custom periods only).'),
      },
      required: ['amount', 'period'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_budget',
    description: "Change an existing budget's limit, name, category or recurring flag.",
    parameters: {
      type: 'object',
      properties: {
        budget: str('Budget name or id from the snapshot.'),
        name: str('New name.'),
        amount: num('New limit amount.'),
        category: str('New category name or id (null/empty for overall).'),
        recurring: bool('Whether the budget should roll into the next period.'),
      },
      required: ['budget'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_budget',
    description: 'Delete a budget.',
    parameters: {
      type: 'object',
      properties: { budget: str('Budget name or id.') },
      required: ['budget'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_transfer',
    description: 'Move money between two of the user’s bank accounts.',
    parameters: {
      type: 'object',
      properties: {
        from: str('Source bank account name or id.'),
        to: str('Destination bank account name or id.'),
        amount: num('Positive amount.'),
        date: date(`Transfer date. ${DATE_HINT}`),
        notes: str('Optional note.'),
      },
      required: ['from', 'to', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_transfer',
    description: 'Delete a bank-account transfer. The transfer_id comes from the snapshot.',
    parameters: {
      type: 'object',
      properties: { transfer_id: str('id of the transfer.') },
      required: ['transfer_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_subscription',
    description: 'Add a recurring subscription.',
    parameters: {
      type: 'object',
      properties: {
        name: str('Service name, e.g. "Netflix".'),
        category: str('Free-text category, e.g. "Entertainment". Defaults to "Other".'),
        amount: num('Price per cycle.'),
        billing_cycle: enumOf(['weekly', 'monthly', 'quarterly', 'yearly'], 'Billing cycle.'),
        start_date: date(`Start date. ${DATE_HINT}`),
        next_renewal_date: date('Next renewal — defaults to one cycle after the start date.'),
        notes: str('Optional note.'),
      },
      required: ['name', 'amount', 'billing_cycle'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_subscription',
    description: "Change an existing subscription's price, cycle, renewal date, status or notes.",
    parameters: {
      type: 'object',
      properties: {
        subscription: str('Subscription name or id from the snapshot.'),
        name: str('New name.'),
        amount: num('New price.'),
        billing_cycle: enumOf(['weekly', 'monthly', 'quarterly', 'yearly'], 'New cycle.'),
        next_renewal_date: date('New renewal date.'),
        status: enumOf(['active', 'paused', 'cancelled', 'expired'], 'New status.'),
        notes: str('New notes.'),
      },
      required: ['subscription'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_subscription',
    description: 'Delete a subscription.',
    parameters: {
      type: 'object',
      properties: { subscription: str('Subscription name or id.') },
      required: ['subscription'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_interest',
    description: 'Record interest (riba) actually received into a bank account.',
    parameters: {
      type: 'object',
      properties: {
        bank_account: str('Bank account name or id that received it.'),
        amount: num('Positive amount received.'),
        date: date(`Receipt date. ${DATE_HINT}`),
        notes: str('Optional note.'),
      },
      required: ['bank_account', 'amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'dispose_interest',
    description: 'Give away recorded interest (dispose of the accumulated riba balance).',
    parameters: {
      type: 'object',
      properties: {
        amount: num('Positive amount, not more than the pending interest balance.'),
        date: date(`Disposal date. ${DATE_HINT}`),
        recipient: str('Who received it.'),
        purpose: str('Why it was given away.'),
        notes: str('Optional note.'),
      },
      required: ['amount'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_interest',
    description: 'Delete one recorded interest entry. The entry_id comes from the snapshot.',
    parameters: {
      type: 'object',
      properties: { entry_id: str('id of the interest entry.') },
      required: ['entry_id'],
      additionalProperties: false,
    },
  },
];

/** Entity + verb + card title for every tool name. */
export const CHAT_TOOL_META: Record<string, ChatToolMeta> = {
  add_transaction: { entity: 'transaction', verb: 'create', title: 'Add transaction' },
  update_transaction: { entity: 'transaction', verb: 'update', title: 'Update transaction' },
  delete_transaction: { entity: 'transaction', verb: 'delete', title: 'Delete transaction' },
  record_money_held: { entity: 'money_held', verb: 'create', title: 'Record money held' },
  delete_money_held: { entity: 'money_held', verb: 'delete', title: 'Delete money-held record' },
  create_debt: { entity: 'debt', verb: 'create', title: 'Create debt' },
  record_debt_payment: { entity: 'debt', verb: 'create', title: 'Record debt payment' },
  delete_debt: { entity: 'debt', verb: 'delete', title: 'Delete debt' },
  create_category: { entity: 'category', verb: 'create', title: 'Create category' },
  create_categories: { entity: 'category', verb: 'create', title: 'Create categories' },
  delete_category: { entity: 'category', verb: 'delete', title: 'Delete category' },
  create_person: { entity: 'person', verb: 'create', title: 'Create person' },
  delete_person: { entity: 'person', verb: 'delete', title: 'Delete person' },
  create_wallet: { entity: 'wallet', verb: 'create', title: 'Create wallet' },
  delete_wallet: { entity: 'wallet', verb: 'delete', title: 'Delete wallet' },
  wallet_recharge: { entity: 'wallet', verb: 'create', title: 'Recharge wallet' },
  wallet_spend: { entity: 'wallet', verb: 'create', title: 'Wallet spending' },
  create_budget: { entity: 'budget', verb: 'create', title: 'Create budget' },
  update_budget: { entity: 'budget', verb: 'update', title: 'Update budget' },
  delete_budget: { entity: 'budget', verb: 'delete', title: 'Delete budget' },
  create_transfer: { entity: 'transfer', verb: 'create', title: 'Create transfer' },
  delete_transfer: { entity: 'transfer', verb: 'delete', title: 'Delete transfer' },
  create_subscription: { entity: 'subscription', verb: 'create', title: 'Create subscription' },
  update_subscription: { entity: 'subscription', verb: 'update', title: 'Update subscription' },
  delete_subscription: { entity: 'subscription', verb: 'delete', title: 'Delete subscription' },
  create_interest: { entity: 'interest', verb: 'create', title: 'Record interest' },
  dispose_interest: { entity: 'interest', verb: 'create', title: 'Dispose interest' },
  delete_interest: { entity: 'interest', verb: 'delete', title: 'Delete interest entry' },
};

export const CHAT_TOOL_NAMES: readonly string[] = Object.keys(CHAT_TOOL_META);

/** Tool definitions wrapped in the `{ type: 'function', function }` shape expected by `/chat/completions`. */
export const OPENAI_CHAT_TOOLS: readonly OpenAiToolSpec[] = CHAT_TOOL_SPECS.map((spec) => ({
  type: 'function',
  function: spec,
}));

function formatToolProperty(name: string, prop: JsonSchemaProperty, required: boolean): string {
  const typeLabel = prop.enum?.length
    ? prop.enum.map((v) => JSON.stringify(v)).join('|')
    : prop.type === 'array'
      ? `${prop.items?.type ?? 'string'}[]`
      : prop.format
        ? `${prop.type}:${prop.format}`
        : prop.type;
  const reqLabel = required ? ', required' : '';
  return `  - ${name} (${typeLabel}${reqLabel}): ${prop.description}`;
}

function formatFallbackTool(spec: ChatToolSpec): string {
  const required = new Set(spec.parameters.required ?? []);
  const params = Object.entries(spec.parameters.properties).map(([name, prop]) =>
    formatToolProperty(name, prop, required.has(name)),
  );
  return [`- ${spec.name}: ${spec.description}`, ...params].join('\n');
}

/**
 * Instructions appended to the system prompt when the provider rejects (or
 * silently ignores) the `tools` array: the model must answer with a strict
 * JSON intent instead, which the assistant service converts into a tool call.
 */
export const FALLBACK_ACTION_INSTRUCTIONS: string = [
  'When the user asks to add, record, create, update or delete data, reply with ONLY a JSON',
  'object and nothing else (no prose, no code fences) in this shape:',
  '{"tool": "<tool name>", "arguments": { ... }}',
  'When ONE request needs SEVERAL changes, reply with a JSON ARRAY of those objects instead:',
  '[{"tool": "<tool name>", "arguments": { ... }}, {"tool": "<tool name>", "arguments": { ... }}]',
  '— they are shown to the user together and confirmed with a single tap.',
  'For several categories at once prefer the create_categories tool with every name in "names".',
  'Available tools and their exact argument names:',
  ...CHAT_TOOL_SPECS.map(formatFallbackTool),
  'Use only the exact argument names listed under each tool above.',
  'If the user is only asking a question, reply normally in plain text.',
].join('\n');

/**
 * Turns a scanned bill into the arguments of one `add_transaction` call, so
 * an uploaded receipt flows through the exact same preview → confirm → write
 * path as any other change the assistant prepares.
 *
 * The amount is only set when the scan actually found a positive number —
 * without it the executor rejects the call and the model comes back asking
 * the user for the missing figure instead of guessing. The category name is
 * resolved by the caller (it must exist in the user's categories or be left
 * out entirely); the title becomes the transaction's notes.
 */
export function billToTransactionCall(
  extraction: {
    title: string | null;
    total_amount: string | null;
  },
  categoryName?: string,
): Record<string, unknown> {
  const args: Record<string, unknown> = { direction: 'out' };

  const cleaned = (extraction.total_amount ?? '').replace(/[^0-9.]/g, '');
  const amount = Number.parseFloat(cleaned);
  if (Number.isFinite(amount) && amount > 0) args['amount'] = amount;

  if (categoryName) args['category'] = categoryName;

  const title = extraction.title?.trim();
  if (title) args['notes'] = title;

  return args;
}
