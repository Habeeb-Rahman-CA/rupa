import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';

import { AiFinancialAssistantService, extractJsonObject } from './ai-financial-assistant.service';
import { AiChatToolExecutorService } from './ai-chat-tool-executor.service';
import { AiConsentService } from './ai-consent.service';
import { AiFinancialContextService, FinancialSnapshot } from './ai-financial-context.service';
import { AiKeyVaultService } from './ai-key-vault.service';
import { AppSettingsService } from '@core/platform/app-settings.service';
import { AuthService } from '@core/platform/auth.service';
import { BillScannerService } from './bill-scanner.service';
import { CategoriesService } from '@core/data/categories.service';
import { SupabaseService } from '@core/platform/supabase.service';

const OWNER = 'owner-1';
const ISO = '2026-11-30T10:00:00.000Z';

type ArgsByOp = Record<string, unknown[]>;
type TableHandler = (
  table: string,
  ops: string[],
  argsByOp: ArgsByOp,
) => { data?: unknown; error?: unknown };

interface RecordedCall {
  table: string;
  ops: string[];
  args: ArgsByOp;
}

/**
 * Minimal Supabase query-builder stand-in: chainable builders that resolve to
 * whatever the test's handler returns, recording every call for assertions.
 */
function fakeClient(handler: TableHandler): { client: unknown; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];

  const client = {
    from(table: string) {
      const ops: string[] = [];
      const args: ArgsByOp = {};
      const builder: Record<string, unknown> = {};

      const record =
        (op: string) =>
        (...opArgs: unknown[]): unknown => {
          ops.push(op);
          args[op] = opArgs;
          return builder;
        };

      for (const op of ['select', 'insert', 'update', 'delete', 'order', 'eq', 'single']) {
        builder[op] = record(op);
      }

      builder['then'] = (onFulfilled: unknown, onRejected: unknown): Promise<unknown> => {
        calls.push({ table, ops: [...ops], args });
        return Promise.resolve(handler(table, ops, args)).then(
          onFulfilled as (v: unknown) => unknown,
          onRejected as (e: unknown) => never,
        );
      };

      return builder;
    },
  };

  return { client, calls };
}

function defaultHandler(table: string, ops: string[], args: ArgsByOp) {
  if (table === 'ai_conversations') {
    if (ops.includes('insert')) {
      const payload = args['insert']?.[0] as { owner_id: string; title: string };
      return {
        data: {
          id: 'conv-remote',
          owner_id: payload.owner_id,
          title: payload.title,
          created_at: ISO,
          updated_at: ISO,
        },
        error: null,
      };
    }
    if (ops.includes('delete') || ops.includes('update')) return { data: null, error: null };
    return {
      data: [
        {
          id: 'conv-remote',
          owner_id: OWNER,
          title: 'Existing thread',
          created_at: ISO,
          updated_at: ISO,
        },
      ],
      error: null,
    };
  }

  if (table === 'ai_messages') {
    if (ops.includes('insert')) {
      const payload = args['insert']?.[0] as {
        conversation_id: string;
        owner_id: string;
        role: string;
        content: string;
      };
      return {
        data: {
          id: `msg-${Math.random().toString(36).slice(2, 8)}`,
          conversation_id: payload.conversation_id,
          owner_id: payload.owner_id,
          role: payload.role,
          content: payload.content,
          created_at: new Date().toISOString(),
        },
        error: null,
      };
    }
    return {
      data: [
        {
          id: 'm1',
          conversation_id: 'conv-remote',
          owner_id: OWNER,
          role: 'user',
          content: 'Hi',
          created_at: ISO,
        },
        {
          id: 'm2',
          conversation_id: 'conv-remote',
          owner_id: OWNER,
          role: 'assistant',
          content: 'Hello',
          created_at: ISO,
        },
      ],
      error: null,
    };
  }

  return { data: [], error: null };
}

const snapshot: FinancialSnapshot = {
  generatedAt: ISO,
  currentMonth: {
    month: '2026-11',
    income: 5000,
    expenses: 1200,
    savings: 300,
    netCashFlow: 3800,
  },
  previousMonth: {
    month: '2026-10',
    income: 4800,
    expenses: 1500,
    savings: 200,
    netCashFlow: 3300,
  },
  balance: { wallets: 100, bankAccounts: 900, total: 1000 },
  categorySpending: [{ category: 'Food', amount: 700, percent: 58 }],
  categories: [
    { id: 'cat-food', name: 'Food', kind: 'expense', spentThisMonth: 700 },
    { id: 'cat-sadaqah', name: 'Sadaqah', kind: 'savings', spentThisMonth: 0 },
  ],
  trend: [],
  topMerchants: [],
  subscriptions: [],
  debts: { iOwe: 0, theyOwe: 0, open: [] },
  budgets: [],
  anomalies: [],
  transactionCount: 42,
  recentTransactions: [],
  wallets: [],
  people: [],
  bankAccounts: [],
  moneyHeld: { people: [], recent: [] },
  transfers: [],
  interest: { entries: [], disposals: [], pending: 0 },
};

interface BuildOptions {
  apiKey?: string;
  granted?: boolean;
  handler?: TableHandler;
  aiProvider?: 'gemini' | 'openai' | null;
  aiBaseUrl?: string | null;
  aiModel?: string | null;
  defaultAiProvider?: 0 | 1;
  geminiApiKey?: string;
  geminiModel?: string | null;
  geminiBaseUrl?: string | null;
}

function build(options: BuildOptions = {}) {
  const handler = options.handler ?? defaultHandler;
  const { client, calls } = fakeClient(handler);

  TestBed.configureTestingModule({
    providers: [
      AiFinancialAssistantService,
      {
        provide: AppSettingsService,
        useValue: {
          aiApiKey: () => options.apiKey ?? 'test-key',
          aiModel: () => options.aiModel ?? null,
          aiBaseUrl: () =>
            options.aiBaseUrl !== undefined ? options.aiBaseUrl : 'https://provider.test/v1',
          aiHeaders: () => null,
          aiProvider: () => options.aiProvider ?? null,
          defaultAiProvider: () => options.defaultAiProvider ?? 0,
          geminiApiKey: () => options.geminiApiKey ?? '',
          geminiModel: () => options.geminiModel ?? null,
          geminiBaseUrl: () => options.geminiBaseUrl ?? null,
        },
      },
      {
        provide: AiConsentService,
        useValue: {
          granted: () => options.granted ?? true,
          grant: jasmine.createSpy('grant'),
          deny: jasmine.createSpy('deny'),
        },
      },
      {
        provide: AiKeyVaultService,
        useValue: { isEncrypted: (v: string) => !!v?.startsWith('enc:v1:') },
      },
      {
        provide: AiFinancialContextService,
        useValue: { build: () => Promise.resolve(snapshot), snapshot: signal(snapshot) },
      },
      {
        provide: AiChatToolExecutorService,
        useValue: {
          preview: jasmine
            .createSpy('preview')
            .and.callFake((call: { name: string; arguments: Record<string, unknown> }) => ({
              id: 'action-1',
              tool: call.name,
              entity: 'category',
              verb: 'create',
              title: 'Create category',
              summary: 'Create the category "Coffee".',
              fields: [{ label: 'Name', value: 'Coffee' }],
              args: call.arguments,
              status: 'pending',
            })),
          execute: jasmine.createSpy('execute').and.resolveTo('Created the category "Coffee".'),
        },
      },
      {
        provide: AuthService,
        useValue: { user: () => ({ id: OWNER }), isAuthenticated: () => true },
      },
      { provide: SupabaseService, useValue: { client } },
      { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of(false) }) } },
      {
        provide: BillScannerService,
        useValue: {
          extractBill: jasmine.createSpy('extractBill'),
          // The real method is pure, so the mock stays truthful.
          scanFailureText: BillScannerService.prototype.scanFailureText,
        },
      },
      {
        provide: CategoriesService,
        useValue: {
          categories: () => [
            { id: 'c-food', name: 'Food', kind: 'expense' },
            { id: 'c-travel', name: 'Travel', kind: 'expense' },
            { id: 'c-salary', name: 'Salary', kind: 'income' },
          ],
        },
      },
    ],
  });

  return {
    svc: TestBed.inject(AiFinancialAssistantService),
    calls,
    executor: TestBed.inject(AiChatToolExecutorService) as unknown as {
      preview: jasmine.Spy;
      execute: jasmine.Spy;
    },
    billScanner: TestBed.inject(BillScannerService) as unknown as {
      extractBill: jasmine.Spy;
    },
  };
}

/** Resolves after pending fire-and-forget promises (message persistence) settle. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function sseStream(): {
  response: Response;
  push: (chunk: string) => void;
  close: () => void;
} {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    response: new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    }),
    push: (chunk: string) => controller.enqueue(encoder.encode(chunk)),
    close: () => controller.close(),
  };
}

/** A reply that asks the model to call one tool with `args`. */
function toolReply(name: string, args: Record<string, unknown>, content = 'On it.'): Response {
  return jsonResponse({
    choices: [
      {
        message: {
          content,
          tool_calls: [
            {
              id: 'call-1',
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        },
      },
    ],
  });
}

/** A reply that asks the model to call several tools in ONE response. */
function toolReplies(
  calls: Array<{ name: string; args: Record<string, unknown> }>,
  content = 'On it.',
): Response {
  return jsonResponse({
    choices: [
      {
        message: {
          content,
          tool_calls: calls.map((call, index) => ({
            id: `call-${index + 1}`,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.args) },
          })),
        },
      },
    ],
  });
}

describe('AiFinancialAssistantService gating', () => {
  it('blocks every AI call when consent has not been granted', async () => {
    const { svc } = build({ granted: false });
    const fetchSpy = spyOn(globalThis, 'fetch');

    expect(svc.configured()).toBeFalse();
    await expectAsync(svc.sendMessage('hello')).toBeRejectedWithError(/allow/i);
    await expectAsync(svc.financialHealth()).toBeRejectedWithError(/allow/i);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(svc.error()).toMatch(/allow/i);
  });

  it('blocks AI calls when no API key is configured', async () => {
    const { svc } = build({ apiKey: '' });
    const fetchSpy = spyOn(globalThis, 'fetch');

    expect(svc.configured()).toBeFalse();
    await expectAsync(svc.sendMessage('hello')).toBeRejectedWithError(/not configured/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is configured when both a key and consent are present', () => {
    const { svc } = build();
    expect(svc.configured()).toBeTrue();
  });

  it('refuses to call the provider while offline', async () => {
    const { svc } = build();
    const fetchSpy = spyOn(globalThis, 'fetch');
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });

    try {
      await expectAsync(svc.sendMessage('hello')).toBeRejectedWithError(/offline/i);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'onLine', descriptor);
      else delete (navigator as unknown as Record<string, unknown>)['onLine'];
    }
  });
});

describe('AiFinancialAssistantService chat', () => {
  it('sends the snapshot as a system message and appends both messages', async () => {
    const { svc, calls } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'You spent 1200.' } }] })),
    );

    const reply = await svc.sendMessage('How much did I spend this month?');

    expect(reply).toBe('You spent 1200.');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const init = fetchSpy.calls.mostRecent().args[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('Aggregated financial snapshot');
    expect(body.messages[0].content).toContain('"expenses":1200');
    // The full category roster travels with the snapshot (case-insensitive
    // matching is instructed in the system prompt).
    expect(body.messages[0].content).toContain('"categories"');
    expect(body.messages[0].content).toContain('Sadaqah');
    expect(body.messages[0].content).toContain('case-insensitively');
    expect(body.messages[body.messages.length - 1]).toEqual({
      role: 'user',
      content: 'How much did I spend this month?',
    });

    expect(svc.messages()).toHaveSize(2);
    expect(svc.messages()[0].role).toBe('user');
    expect(svc.messages()[1].role).toBe('assistant');
    expect(svc.conversations()[0].title).toBe('How much did I spend this month?');

    await flush();
    const inserts = calls.filter((c) => c.table === 'ai_messages' && c.ops.includes('insert'));
    expect(inserts).toHaveSize(2);
    expect(svc.messages().every((m) => !m.local)).toBeTrue();
  });

  it('keeps the local conversation when message persistence fails', async () => {
    const { svc, calls } = build({
      handler: (table, ops, args) =>
        table === 'ai_messages'
          ? { data: null, error: { message: 'row level security' } }
          : defaultHandler(table, ops, args),
    });
    spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'ok' } }] })),
    );
    spyOn(console, 'error');

    await svc.sendMessage('hello');
    await flush();

    expect(svc.messages()).toHaveSize(2);
    expect(svc.messages()[0].local).toBeTrue();
    expect(calls.some((c) => c.table === 'ai_messages')).toBeTrue();
    expect(svc.error()).toBeNull();
  });

  it('retries transient 429 responses before succeeding', async () => {
    const { svc } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'busy' }, 429)),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'recovered' } }] })),
    );

    const reply = await svc.sendMessage('hi');

    expect(reply).toBe('recovered');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  }, 15000);

  it('honours a provider Retry-After header before retrying', async () => {
    const { svc } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'busy' }, 429, { 'Retry-After': '0' })),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'recovered' } }] })),
    );

    const reply = await svc.sendMessage('hi');

    expect(reply).toBe('recovered');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  }, 15000);

  it('fails fast when the provider asks us to wait longer than we will', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(jsonResponse({ error: 'busy' }, 429, { 'Retry-After': '120' })),
    );

    await expectAsync(svc.sendMessage('hi')).toBeRejectedWithError(/rate-limiting/);
    expect(svc.isLoading()).toBeFalse();
  });

  it('surfaces provider failures as a readable error banner', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(jsonResponse({ error: 'boom' }, 500)),
    );

    await expectAsync(svc.sendMessage('hi')).toBeRejectedWithError(/AI provider error/);
    expect(svc.error()).toMatch(/AI provider error/);
    expect(svc.isLoading()).toBeFalse();
    // The user's message is still there — a failed reply never loses it.
    expect(svc.messages()).toHaveSize(1);
    expect(svc.messages()[0].role).toBe('user');
  });

  it('never echoes the API key from a provider error body', async () => {
    const { svc } = build({ apiKey: 'super-secret-key' });
    spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(jsonResponse({ error: 'invalid key super-secret-key supplied' }, 401)),
    );

    await expectAsync(svc.sendMessage('hi')).toBeRejected();
    expect(svc.error()).not.toContain('super-secret-key');
  });

  it('reports 503 service unavailable with a clear user-facing message', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.callFake(() =>
      Promise.resolve(jsonResponse({ error: 'unavailable' }, 503, { 'Retry-After': '0' })),
    );

    await expectAsync(svc.sendMessage('hi')).toBeRejectedWithError(/not available right now/i);
    expect(svc.error()).toMatch(/not available right now/i);
    expect(svc.isLoading()).toBeFalse();
  });

  it('reports network failures as an unreachable AI service message', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.rejectWith(new TypeError('Failed to fetch'));

    await expectAsync(svc.sendMessage('hi')).toBeRejectedWithError(/not reachable right now/i);
    expect(svc.error()).toMatch(/not reachable right now/i);
    expect(svc.isLoading()).toBeFalse();
  });
});

describe('AiFinancialAssistantService quick actions', () => {
  it('parses JSON wrapped in prose and shapes the financial health result', async () => {
    const { svc } = build();
    const content = [
      'Here is your assessment:',
      '```json',
      JSON.stringify({
        summary: 'Healthy month.',
        strengths: ['You saved 300 this month.'],
        concerns: ['Spending is up versus last month.'],
        suggestions: ['Trim a subscription.'],
      }),
      '```',
    ].join('\n');
    spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(jsonResponse({ choices: [{ message: { content } }] })),
    );

    const result = await svc.financialHealth();

    expect(result.summary).toBe('Healthy month.');
    expect(result.strengths).toEqual(['You saved 300 this month.']);
    expect(result.concerns).toEqual(['Spending is up versus last month.']);
    expect(result.suggestions).toEqual(['Trim a subscription.']);
  });

  it('falls back to empty arrays when fields are missing or malformed', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(
        jsonResponse({
          choices: [{ message: { content: '{"summary":"Fine.","strengths":"single item"}' } }],
        }),
      ),
    );

    const result = await svc.financialHealth();

    expect(result.summary).toBe('Fine.');
    expect(result.strengths).toEqual(['single item']);
    expect(result.concerns).toEqual([]);
    expect(result.suggestions).toEqual([]);
  });

  it('shapes spending insights and savings recommendations', async () => {
    const { svc } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(
        jsonResponse({
          choices: [
            {
              message: {
                content:
                  '{"summary":"Food leads.","insights":["Food is 58% of spend.","Food rose vs last month."]}',
              },
            },
          ],
        }),
      ),
    );

    const insights = await svc.spendingInsights();
    expect(insights.insights).toHaveSize(2);
    expect(insights.summary).toBe('Food leads.');

    fetchSpy.and.returnValue(
      Promise.resolve(
        jsonResponse({
          choices: [
            {
              message: {
                content:
                  '{"summary":"Three ideas.","recommendations":["Cancel one subscription.","Set a food budget."]}',
              },
            },
          ],
        }),
      ),
    );

    const savings = await svc.savingsRecommendations();
    expect(savings.recommendations).toEqual(['Cancel one subscription.', 'Set a food budget.']);
  });

  it('rejects when the model answers with plain prose instead of JSON', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(
        jsonResponse({ choices: [{ message: { content: 'I cannot summarize that.' } }] }),
      ),
    );

    await expectAsync(svc.financialHealth()).toBeRejectedWithError(/unreadable/i);
    expect(svc.error()).toMatch(/unreadable/i);
  });
});

describe('AiFinancialAssistantService conversations', () => {
  it('lists conversations from the database', async () => {
    const { svc } = build();

    await svc.listConversations();

    expect(svc.conversations()).toHaveSize(1);
    expect(svc.conversations()[0].id).toBe('conv-remote');
    expect(svc.conversations()[0].title).toBe('Existing thread');
  });

  it('creates a conversation locally first, then swaps in the persisted row', async () => {
    const { svc, calls } = build();

    const created = await svc.createConversation('My thread');

    expect(created.id).toBe('conv-remote');
    expect(created.local).toBeUndefined();
    expect(svc.activeConversationId()).toBe('conv-remote');
    expect(svc.conversations()[0].id).toBe('conv-remote');
    expect(
      calls.some((c) => c.table === 'ai_conversations' && c.ops.includes('insert')),
    ).toBeTrue();
  });

  it('keeps a usable local conversation when the insert fails', async () => {
    const { svc } = build({
      handler: () => ({ data: null, error: { message: 'boom' } }),
    });
    spyOn(console, 'error');

    const created = await svc.createConversation('Local thread');

    expect(created.local).toBeTrue();
    expect(svc.conversations()).toHaveSize(1);
    expect(svc.conversations()[0].title).toBe('Local thread');
    expect(svc.activeConversationId()).toBe(created.id);
  });

  it("loads a conversation's messages in order", async () => {
    const { svc, calls } = build();

    await svc.listConversations();
    await svc.loadConversation('conv-remote');

    expect(svc.messages()).toHaveSize(2);
    expect(svc.messages()[0].content).toBe('Hi');
    expect(svc.messages()[1].role).toBe('assistant');

    const load = calls.find((c) => c.table === 'ai_messages' && c.ops.includes('select'));
    expect(load).toBeDefined();
    expect(load!.args['eq']).toEqual(['conversation_id', 'conv-remote']);
  });

  it('deletes a conversation optimistically', async () => {
    const { svc, calls } = build();
    await svc.listConversations();

    await svc.deleteConversation('conv-remote');

    expect(svc.conversations()).toHaveSize(0);
    expect(svc.activeConversationId()).toBeNull();
    expect(
      calls.some((c) => c.table === 'ai_conversations' && c.ops.includes('delete')),
    ).toBeTrue();
  });

  it('restores a conversation when the delete fails', async () => {
    const { svc } = build({
      handler: (table, ops, args) =>
        table === 'ai_conversations' && ops.includes('delete')
          ? { data: null, error: { message: 'constraint' } }
          : defaultHandler(table, ops, args),
    });
    await svc.listConversations();

    await expectAsync(svc.deleteConversation('conv-remote')).toBeRejected();

    expect(svc.conversations()).toHaveSize(1);
    expect(svc.conversations()[0].id).toBe('conv-remote');
  });

  it('clears the active thread for a new conversation', async () => {
    const { svc } = build();
    await svc.listConversations();
    await svc.loadConversation('conv-remote');
    expect(svc.messages()).toHaveSize(2);

    svc.startNewConversation();

    expect(svc.activeConversationId()).toBeNull();
    expect(svc.messages()).toHaveSize(0);
  });
});

describe('AiFinancialAssistantService tool calls', () => {
  it('pauses on a confirmation card and only writes after confirm', async () => {
    const { svc, executor } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReply('create_category', { name: 'Coffee', kind: 'expense' })),
      Promise.resolve(
        jsonResponse({ choices: [{ message: { content: 'Category Coffee ready.' } }] }),
      ),
    );

    const reply = await svc.sendMessage('Add a Coffee category');

    expect(reply).toContain('confirm to save');
    expect(executor.execute).not.toHaveBeenCalled();
    expect(svc.pendingActionId()).toBe('action-1');
    expect(svc.messages()).toHaveSize(2);
    expect(svc.messages()[1].action?.tool).toBe('create_category');
    expect(svc.messages()[1].action?.status).toBe('pending');

    // The request carried the tool catalogue in OpenAI function-tool format.
    const firstBody = JSON.parse(String((fetchSpy.calls.argsFor(0)[1] as RequestInit).body)) as {
      tools?: Array<{ type?: string; function?: { name?: string; parameters?: unknown } }>;
    };
    expect(firstBody.tools?.length).toBeGreaterThan(0);
    expect(
      firstBody.tools?.every(
        (tool) =>
          tool.type === 'function' &&
          typeof tool.function?.name === 'string' &&
          Boolean(tool.function?.parameters),
      ),
    ).toBeTrue();

    await svc.confirmAction('action-1');

    expect(executor.execute).toHaveBeenCalled();
    const secondBody = JSON.parse(String((fetchSpy.calls.argsFor(1)[1] as RequestInit).body)) as {
      messages: Array<{ role: string; tool_call_id?: string }>;
    };
    expect(secondBody.messages.some((m) => m.role === 'tool')).toBeTrue();
    expect(svc.messages()).toHaveSize(3);
    expect(svc.messages()[1].action?.status).toBe('done');
    expect(svc.pendingActionId()).toBeNull();
    expect(svc.error()).toBeNull();
  });

  it('never writes when the user cancels the card', async () => {
    const { svc, executor } = build();
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReply('delete_transaction', { transaction_id: 'tx-9' })),
      Promise.resolve(
        jsonResponse({ choices: [{ message: { content: 'Nothing was deleted.' } }] }),
      ),
    );

    await svc.sendMessage('Delete my last transaction');
    await svc.cancelAction('action-1');

    expect(executor.execute).not.toHaveBeenCalled();
    expect(svc.messages()[1].action?.status).toBe('cancelled');
    expect(svc.messages()).toHaveSize(3);
    expect(svc.pendingActionId()).toBeNull();
    expect(svc.error()).toBeNull();
  });

  it('marks the card failed and tells the model when the write throws', async () => {
    const { svc, executor } = build();
    executor.execute.and.rejectWith(
      new Error('Cannot delete “Food”: it is used by 3 transactions.'),
    );
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReply('delete_category', { name: 'Food' })),
      Promise.resolve(
        jsonResponse({ choices: [{ message: { content: 'That category is still in use.' } }] }),
      ),
    );

    await svc.sendMessage('Delete the Food category');
    await svc.confirmAction('action-1');

    expect(svc.messages()[1].action?.status).toBe('failed');
    expect(svc.messages()[1].action?.error).toContain('still in use');
    expect(svc.messages()).toHaveSize(3);
    expect(svc.pendingActionId()).toBeNull();
    expect(svc.error()).toBeNull();
  });

  it('surfaces an AI service error when the write fails and the follow-up reply is rate-limited', async () => {
    const { svc, executor } = build();
    executor.execute.and.rejectWith(new Error('Linked entries must be managed separately.'));
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReply('delete_transaction', { transaction_id: 'tx-1' })),
      Promise.resolve(jsonResponse({ error: 'rate limit' }, 429, { 'Retry-After': '120' })),
    );

    await svc.sendMessage('Delete that transaction');
    await svc.confirmAction('action-1');

    expect(svc.messages()[1].action?.status).toBe('failed');
    expect(svc.messages()[1].action?.error).toContain('Linked entries');
    expect(svc.error()).toMatch(/rate-limiting/i);
  });

  it('keeps the card done when saving succeeds but the follow-up AI reply hits a rate limit', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReply('create_category', { name: 'Coffee', kind: 'expense' })),
      Promise.resolve(jsonResponse({ error: 'rate limit' }, 429, { 'Retry-After': '120' })),
    );

    await svc.sendMessage('Add a Coffee category');
    await svc.confirmAction('action-1');

    expect(svc.messages()[1].action?.status).toBe('done');
    expect(svc.pendingActionId()).toBeNull();
    expect(svc.error()).toContain('Saved');
    expect(svc.error()).toMatch(/rate-limiting/i);
    expect(svc.isLoading()).toBeFalse();
  });

  it('falls back to a JSON intent when the provider rejects the tools array', async () => {
    const { svc } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'unknown parameter: tools' }, 400)),
      Promise.resolve(
        jsonResponse({
          choices: [
            { message: { content: '{"tool":"create_wallet","arguments":{"name":"Travel"}}' } },
          ],
        }),
      ),
    );

    await svc.sendMessage('Create a Travel wallet');

    const firstBody = JSON.parse(String((fetchSpy.calls.argsFor(0)[1] as RequestInit).body)) as {
      tools?: unknown;
    };
    const secondBody = JSON.parse(String((fetchSpy.calls.argsFor(1)[1] as RequestInit).body)) as {
      tools?: unknown;
      messages: Array<{ content?: string | null }>;
    };
    expect(firstBody.tools).toBeTruthy();
    expect(secondBody.tools).toBeUndefined();
    expect(secondBody.messages[0].content).toContain('JSON');
    expect(secondBody.messages[0].content).toContain('wallet_recharge');
    expect(secondBody.messages[0].content).toContain('wallet (string, required)');
    expect(secondBody.messages[0].content).toContain('funding_mode ("cash"|"bank")');

    expect(svc.pendingActionId()).toBe('action-1');
    expect(svc.messages()[1].action?.tool).toBe('create_wallet');
  });

  it('blocks a new message while a change waits for confirmation', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.resolveTo(toolReply('create_person', { name: 'Ayesha' }));

    await svc.sendMessage('Add person Ayesha');

    await expectAsync(svc.sendMessage('and another thing')).toBeRejectedWithError(/confirm/i);
    expect(svc.messages()).toHaveSize(2);
  });
  it('surfaces the blocking error when the tool loop runs out of rounds', async () => {
    const { svc, executor } = build();
    executor.preview.and.throwError(
      'No person matches "abdul". Add them first with create_person.',
    );
    const fetchSpy = spyOn(globalThis, 'fetch').and.callFake(() =>
      Promise.resolve(toolReply('record_money_held', { person: 'abdul', amount: 500 })),
    );

    const reply = await svc.sendMessage('abdul sent 500 to my account to hold');

    expect(reply).toContain("I couldn't set that up");
    expect(reply).toContain('create_person');
    expect(fetchSpy).toHaveBeenCalledTimes(5); // MAX_TOOL_ROUNDS
    expect(svc.messages()).toHaveSize(2);
    expect(svc.messages()[1].action).toBeUndefined();
    expect(svc.error()).toBeNull();
  });
});

describe('AiFinancialAssistantService provider quirks', () => {
  it('hands an unknown tool name back to the model instead of failing the turn', async () => {
    const { svc, executor } = build();
    executor.preview.and.throwError(
      'Unknown assistant action "record_owe". Valid tools: create_debt, create_person.',
    );
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReply('record_owe', { person: 'abdul', amount: 200 })),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'Which Abdul?' } }] })),
    );

    const reply = await svc.sendMessage('abdul owed 200 from me');

    expect(reply).toBe('Which Abdul?');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String((fetchSpy.calls.argsFor(1)[1] as RequestInit).body)) as {
      messages: Array<{ role: string; content?: string | null }>;
    };
    expect(
      secondBody.messages.some(
        (m) => m.role === 'tool' && (m.content ?? '').includes('record_owe'),
      ),
    ).toBeTrue();
    expect(svc.error()).toBeNull();
    expect(svc.messages()).toHaveSize(2);
  });

  it('falls back to JSON instructions when a tools request comes back empty', async () => {
    const { svc } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ choices: [{ message: { content: null } }] })),
      Promise.resolve(
        jsonResponse({ choices: [{ message: { content: 'Abdul does not exist yet.' } }] }),
      ),
    );

    const reply = await svc.sendMessage('abdul owed 200 from me');

    expect(reply).toBe('Abdul does not exist yet.');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String((fetchSpy.calls.argsFor(1)[1] as RequestInit).body)) as {
      tools?: unknown;
      messages: Array<{ content?: string | null }>;
    };
    expect(secondBody.tools).toBeUndefined();
    expect(secondBody.messages[0].content).toContain('JSON');
    expect(svc.error()).toBeNull();
  });

  it('keeps the JSON fallback conversation in plain text after a failed preview', async () => {
    const { svc, executor } = build();
    executor.preview.and.throwError('No person matches "abdul". Available: Ayesha.');
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'unknown parameter: tools' }, 400)),
      Promise.resolve(
        jsonResponse({
          choices: [
            {
              message: {
                content: '{"tool":"create_debt","arguments":{"person":"abdul","amount":200}}',
              },
            },
          ],
        }),
      ),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'Should I add Abdul?' } }] })),
    );

    const reply = await svc.sendMessage('abdul owed 200 from me');

    expect(reply).toBe('Should I add Abdul?');
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    // The provider already rejected `tools`, so the follow-up must stay plain
    // text: no role:'tool' rows and no tool_calls — those are what made the
    // reply come back empty.
    const thirdBody = JSON.parse(String((fetchSpy.calls.argsFor(2)[1] as RequestInit).body)) as {
      messages: Array<{ role: string; content?: string | null; tool_calls?: unknown }>;
    };
    expect(thirdBody.messages.some((m) => m.role === 'tool')).toBeFalse();
    expect(thirdBody.messages.every((m) => m.tool_calls === undefined)).toBeTrue();
    const echo = thirdBody.messages.find((m) => m.role === 'assistant');
    expect(echo?.content).toContain('create_debt');
    expect(svc.error()).toBeNull();
  });

  it('reads reply text returned as an array of content parts', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.resolveTo(
      jsonResponse({
        choices: [{ message: { content: [{ type: 'text', text: 'You spent 1200.' }] } }],
      }),
    );

    const reply = await svc.sendMessage('How much did I spend?');

    expect(reply).toBe('You spent 1200.');
    expect(svc.error()).toBeNull();
  });
});

describe('AiFinancialAssistantService streaming', () => {
  it('streams prose tokens into streamingContent and finalizes into messages', async () => {
    const { svc } = build();
    const sse = sseStream();
    const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(sse.response);

    const pending = svc.sendMessage('How much did I spend?');
    await flush();

    const body = JSON.parse(String((fetchSpy.calls.argsFor(0)[1] as RequestInit).body)) as {
      stream?: boolean;
    };
    expect(body.stream).toBeTrue();

    sse.push(': OPENROUTER PROCESSING\n\n');
    sse.push('data: {"choices":[{"delta":{"content":"You spent "}}]}\n\n');
    await flush();
    expect(svc.streamingContent()).toBe('You spent ');
    expect(svc.isLoading()).toBeTrue();

    sse.push('data: {"choices":[{"delta":{"content":"₹1200."}}]}\n\n');
    await flush();
    expect(svc.streamingContent()).toBe('You spent ₹1200.');

    sse.push('data: [DONE]\n\n');
    sse.close();

    const reply = await pending;
    expect(reply).toBe('You spent ₹1200.');
    expect(svc.streamingContent()).toBe('');
    expect(svc.isLoading()).toBeFalse();
    expect(svc.messages()).toHaveSize(2);
    expect(svc.messages()[1].content).toBe('You spent ₹1200.');
  });

  it('assembles streamed tool_calls fragments into a confirmation card', async () => {
    const { svc, executor } = build();
    const sse = sseStream();
    spyOn(globalThis, 'fetch').and.resolveTo(sse.response);

    const pending = svc.sendMessage('Recharge Game wallet with 200');
    await flush();

    sse.push(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-9","type":"function","function":{"name":"wallet_recharge","arguments":""}}]}}]}\n\n',
    );
    sse.push(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"wallet\\":\\"Game"}}]}}]}\n\n',
    );
    sse.push(
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":" wallet\\",\\"amount\\":200}"}}]}}]}\n\n',
    );
    sse.push('data: [DONE]\n\n');
    sse.close();

    await pending;
    expect(executor.preview).toHaveBeenCalledWith(
      jasmine.objectContaining({
        id: 'call-9',
        name: 'wallet_recharge',
        arguments: { wallet: 'Game wallet', amount: 200 },
      }),
    );
    expect(svc.pendingActionId()).toBe('action-1');
    expect(svc.streamingContent()).toBe('');
  });

  it('buffers JSON-fallback tool intents without flashing raw JSON to streamingContent', async () => {
    const { svc, executor } = build();
    const sse = sseStream();
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'unknown parameter: tools' }, 400)),
      Promise.resolve(sse.response),
    );

    const pending = svc.sendMessage('Create a Travel wallet');
    await flush();

    sse.push('data: {"choices":[{"delta":{"content":"{\\"tool\\":\\"create_wallet\\","}}]}\n\n');
    await flush();
    expect(svc.streamingContent()).toBe('');

    sse.push(
      'data: {"choices":[{"delta":{"content":"\\"arguments\\":{\\"name\\":\\"Travel\\"}}"}}]}\n\n',
    );
    sse.push('data: [DONE]\n\n');
    sse.close();

    await pending;
    expect(executor.preview).toHaveBeenCalledWith(
      jasmine.objectContaining({
        name: 'create_wallet',
        arguments: { name: 'Travel' },
      }),
    );
    expect(svc.pendingActionId()).toBe('action-1');
    expect(svc.streamingContent()).toBe('');
  });

  it('surfaces mid-stream rate-limit errors cleanly and clears streamingContent', async () => {
    const { svc } = build();
    const sse = sseStream();
    spyOn(globalThis, 'fetch').and.resolveTo(sse.response);

    const pending = svc.sendMessage('hi');
    await flush();

    sse.push('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n');
    await flush();
    expect(svc.streamingContent()).toBe('Hello');

    sse.push('data: {"error":{"code":429,"message":"Rate limit exceeded"}}}\n\n');
    sse.close();

    await expectAsync(pending).toBeRejectedWithError(/rate-limiting/);
    expect(svc.streamingContent()).toBe('');
    expect(svc.isLoading()).toBeFalse();
    expect(svc.error()).toMatch(/rate-limiting/);
  });
});

describe('AiFinancialAssistantService Gemini provider', () => {
  it('uses x-goog-api-key, streams visible tokens, and preserves thoughtSignature across confirm', async () => {
    const { svc, executor } = build({
      aiProvider: 'gemini',
      apiKey: 'AQ.test-gemini-key',
      aiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      aiModel: 'gemini-3.5-flash-lite',
    });

    const firstSse = sseStream();
    const secondSse = sseStream();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(firstSse.response),
      Promise.resolve(secondSse.response),
    );

    const pendingTurn = svc.sendMessage('Recharge Game wallet with 200');
    await flush();

    const [firstUrl, firstInit] = fetchSpy.calls.argsFor(0) as [string, RequestInit];
    expect(firstUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse',
    );
    const firstHeaders = firstInit.headers as Record<string, string>;
    expect(firstHeaders['x-goog-api-key']).toBe('AQ.test-gemini-key');
    expect(firstHeaders['Authorization']).toBeUndefined();

    const firstBody = JSON.parse(String(firstInit.body)) as {
      systemInstruction?: { parts?: unknown[] };
      tools?: Array<{ functionDeclarations?: Array<{ parameters?: Record<string, unknown> }> }>;
    };
    expect(firstBody.systemInstruction?.parts?.length).toBeGreaterThan(0);
    expect(
      firstBody.tools?.[0]?.functionDeclarations?.every(
        (fn) => fn.parameters && !('additionalProperties' in fn.parameters),
      ),
    ).toBeTrue();

    firstSse.push(
      'data: {"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":"thinking..."}]}}]}\n\n',
    );
    await flush();
    expect(svc.streamingContent()).toBe('');

    firstSse.push(
      'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"wallet_recharge","args":{"wallet":"Game wallet","amount":200}},"thoughtSignature":"sig-123"}]},"finishReason":"STOP"}]}\n\n',
    );
    firstSse.close();
    await pendingTurn;

    expect(executor.preview).toHaveBeenCalledWith(
      jasmine.objectContaining({
        name: 'wallet_recharge',
        arguments: { wallet: 'Game wallet', amount: 200 },
      }),
    );
    expect(svc.pendingActionId()).toBe('action-1');

    const confirmPending = svc.confirmAction('action-1');
    await flush();

    secondSse.push(
      'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Recharged "}]} }]}\n\n',
    );
    await flush();
    expect(svc.streamingContent()).toBe('Recharged ');

    secondSse.push(
      'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Game wallet."}]},"finishReason":"STOP"}]}\n\n',
    );
    secondSse.close();
    await confirmPending;

    const secondBody = JSON.parse(String((fetchSpy.calls.argsFor(1)[1] as RequestInit).body)) as {
      contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    const modelTurn = secondBody.contents.find((c) => c.role === 'model');
    expect(modelTurn?.parts.some((p) => p['thoughtSignature'] === 'sig-123')).toBeTrue();
    const fnRespTurn = secondBody.contents.find((c) =>
      c.parts.some((p) => 'functionResponse' in p),
    );
    expect(fnRespTurn?.parts[0]['functionResponse']).toEqual(
      jasmine.objectContaining({ name: 'wallet_recharge' }),
    );
    expect(svc.messages()[2].content).toBe('Recharged Game wallet.');
  });

  it('fails over immediately from Gemini (0) to OpenRouter on 429 and remembers cooldown', async () => {
    const { svc } = build({
      defaultAiProvider: 0,
      geminiApiKey: 'AQ.gemini-key',
      geminiModel: 'gemini-3.5-flash-lite',
      apiKey: 'or-backup-key',
      aiBaseUrl: 'https://openrouter.ai/api/v1',
      aiModel: 'openai/gpt-4o-mini',
    });

    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: { code: 429, message: 'quota exhausted' } }, 429)),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'From OpenRouter.' } }] })),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'Second turn direct.' } }] })),
    );

    const firstReply = await svc.sendMessage('hello');
    expect(firstReply).toBe('From OpenRouter.');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.calls.argsFor(0)[0])).toContain('generativelanguage.googleapis.com');
    expect(String(fetchSpy.calls.argsFor(1)[0])).toBe(
      'https://openrouter.ai/api/v1/chat/completions',
    );
    expect(svc.error()).toBeNull();

    // During Gemini's cooldown, the next turn starts on OpenRouter directly.
    const secondReply = await svc.sendMessage('again');
    expect(secondReply).toBe('Second turn direct.');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(String(fetchSpy.calls.argsFor(2)[0])).toBe(
      'https://openrouter.ai/api/v1/chat/completions',
    );
  });

  it('fails over from OpenRouter (1) to Gemini on 429 and keeps Gemini native tools enabled', async () => {
    const { svc, executor } = build({
      defaultAiProvider: 1,
      apiKey: 'or-primary-key',
      aiBaseUrl: 'https://openrouter.ai/api/v1',
      aiModel: 'nvidia/nemotron',
      geminiApiKey: 'AQ.gemini-backup',
      geminiModel: 'gemini-3.5-flash-lite',
    });

    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'rate limit' }, 429)),
      Promise.resolve(
        jsonResponse({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ functionCall: { name: 'create_wallet', args: { name: 'Backup' } } }],
              },
              finishReason: 'STOP',
            },
          ],
        }),
      ),
    );

    await svc.sendMessage('Create Backup wallet');

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.calls.argsFor(0)[0])).toBe(
      'https://openrouter.ai/api/v1/chat/completions',
    );
    expect(String(fetchSpy.calls.argsFor(1)[0])).toContain('generativelanguage.googleapis.com');
    expect(executor.preview).toHaveBeenCalledWith(
      jasmine.objectContaining({ name: 'create_wallet', arguments: { name: 'Backup' } }),
    );
  });
});

describe('extractJsonObject', () => {
  it('extracts an object surrounded by prose and code fences', () => {
    const text = 'Sure! ```json\n{"a": 1}\n``` hope that helps';
    expect(extractJsonObject(text)).toEqual({ a: 1 });
  });

  it('ignores braces inside string values', () => {
    const text = 'x {"note": "curly } brace"} y';
    expect(extractJsonObject(text)).toEqual({ note: 'curly } brace' });
  });

  it('returns null when there is no JSON object', () => {
    expect(extractJsonObject('no json here')).toBeNull();
    expect(extractJsonObject('[1,2,3]')).toBeNull();
    expect(extractJsonObject('')).toBeNull();
  });
});

describe('AiFinancialAssistantService batched tool calls', () => {
  const FOUR_CATEGORIES = [
    { name: 'create_category', args: { name: 'Utility', kind: 'expense' } },
    { name: 'create_category', args: { name: 'Transport', kind: 'expense' } },
    { name: 'create_category', args: { name: 'Health', kind: 'expense' } },
    { name: 'create_category', args: { name: 'Housing', kind: 'expense' } },
  ];

  it('prepares four calls from one response as a single confirmation card', async () => {
    const { svc, executor } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReplies(FOUR_CATEGORIES)),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'All four are in.' } }] })),
    );

    const reply = await svc.sendMessage('Add categories utility, transport, health and housing');

    expect(reply).toContain('Create category ×4');
    const card = svc.messages()[1].action;
    expect(card).toBeDefined();
    expect(card?.steps).toHaveSize(4);
    expect(card?.fields).toHaveSize(4);
    expect(card?.fields[0].label).toBe('1. Name');
    expect(card?.fields[3].label).toBe('4. Name');
    expect(executor.execute).not.toHaveBeenCalled();
    expect(svc.pendingActionId()).toBe(card!.id);

    await svc.confirmAction(card!.id);

    // One write for the whole batch, carrying the four prepared steps…
    expect(executor.execute).toHaveBeenCalledTimes(1);
    const sent = executor.execute.calls.mostRecent().args[0] as { steps?: unknown[] };
    expect(sent.steps).toHaveSize(4);

    // …replayed as ONE assistant message with four tool results.
    const body = JSON.parse(String((fetchSpy.calls.argsFor(1)[1] as RequestInit).body)) as {
      messages: Array<{ role: string; tool_calls?: unknown[]; tool_call_id?: string }>;
    };
    const echo = body.messages.find((m) => m.role === 'assistant' && m.tool_calls);
    expect(echo?.tool_calls).toHaveSize(4);
    expect(body.messages.filter((m) => m.role === 'tool')).toHaveSize(4);
    expect(svc.messages()[1].action?.status).toBe('done');
    expect(svc.pendingActionId()).toBeNull();
    expect(svc.error()).toBeNull();
  });

  it('tells every call in the batch when the user cancels', async () => {
    const { svc, executor } = build();
    const fetchSpy = spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(toolReplies(FOUR_CATEGORIES)),
      Promise.resolve(jsonResponse({ choices: [{ message: { content: 'Nothing was saved.' } }] })),
    );

    await svc.sendMessage('Add categories utility, transport, health and housing');
    const card = svc.messages()[1].action;
    await svc.cancelAction(card!.id);

    expect(executor.execute).not.toHaveBeenCalled();
    const body = JSON.parse(String((fetchSpy.calls.argsFor(1)[1] as RequestInit).body)) as {
      messages: Array<{ role: string; tool_call_id?: string; content?: string }>;
    };
    const outcomes = body.messages.filter((m) => m.role === 'tool');
    expect(outcomes).toHaveSize(4);
    expect(outcomes.every((m) => String(m.content).includes('cancelled'))).toBeTrue();
    expect(svc.messages()[1].action?.status).toBe('cancelled');
    expect(svc.pendingActionId()).toBeNull();
  });

  it('aborts the whole batch when one call cannot be prepared', async () => {
    const { svc, executor } = build();
    executor.preview.and.callFake((call: { name: string; arguments: Record<string, unknown> }) => {
      if (call.arguments['name'] === 'Health') throw new Error('Category name is blocked.');
      return {
        id: 'action-1',
        tool: call.name,
        entity: 'category',
        verb: 'create',
        title: 'Create category',
        summary: `Create the category "${call.arguments['name']}".`,
        fields: [{ label: 'Name', value: String(call.arguments['name']) }],
        args: call.arguments,
        status: 'pending',
      };
    });
    const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(toolReplies(FOUR_CATEGORIES));

    const reply = await svc.sendMessage('Add categories utility, transport, health and housing');

    // No card, no write: the failure went back to the model instead.
    expect(svc.pendingActionId()).toBeNull();
    expect(svc.messages().some((m) => m.action)).toBeFalse();
    expect(executor.execute).not.toHaveBeenCalled();
    expect(reply).not.toContain('confirm to save');
    // Every bounded round retried the preview; none of them wrote.
    expect(fetchSpy).toHaveBeenCalledTimes(5);
  });
});

describe('AiFinancialAssistantService JSON fallback batching', () => {
  it('turns a JSON array of intents into one confirmation card', async () => {
    const { svc, executor } = build();
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'unknown parameter: tools' }, 400)),
      Promise.resolve(
        jsonResponse({
          choices: [
            {
              message: {
                content:
                  'Here you go:\n```json\n' +
                  '[{"tool":"create_category","arguments":{"name":"Utility","kind":"expense"}},' +
                  '{"tool":"create_category","arguments":{"name":"Transport","kind":"expense"}}]\n```',
              },
            },
          ],
        }),
      ),
    );

    await svc.sendMessage('Add categories utility and transport');

    const card = svc.messages()[1].action;
    expect(card).toBeDefined();
    expect(svc.pendingActionId()).toBe(card!.id);
    expect(card?.steps).toHaveSize(2);
    expect(card?.title).toBe('Create category ×2');
    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('still reads a lone intent object as a single call', async () => {
    const { svc } = build();
    spyOn(globalThis, 'fetch').and.returnValues(
      Promise.resolve(jsonResponse({ error: 'unknown parameter: tools' }, 400)),
      Promise.resolve(
        jsonResponse({
          choices: [
            {
              message: { content: 'Sure:\n{"tool":"create_wallet","arguments":{"name":"Travel"}}' },
            },
          ],
        }),
      ),
    );

    await svc.sendMessage('Create a Travel wallet');

    const card = svc.messages()[1].action;
    expect(card?.steps).toBeUndefined();
    expect(card?.tool).toBe('create_wallet');
    expect(svc.pendingActionId()).toBe(card!.id);
  });
});

describe('AiFinancialAssistantService bill scans', () => {
  const EXTRACTION = {
    title: 'Zomato',
    total_amount: '500',
    // Lower-case on purpose: matching against the user's categories is
    // case-insensitive, exactly like quick-add's auto-match.
    category_name: 'food',
    category_alternatives: [] as string[],
    raw_output: '{"title":"Zomato"}',
    finish_reason: 'stop',
    image_bytes: 2048,
    latency_ms: 120,
    parsed_json: null,
  };

  it('turns a scanned bill into a confirmation card without asking the model', async () => {
    const { svc, executor, billScanner } = build();
    billScanner.extractBill.and.resolveTo(EXTRACTION);
    const fetchSpy = spyOn(globalThis, 'fetch').and.resolveTo(
      jsonResponse({ choices: [{ message: { content: 'Saved it.' } }] }),
    );

    await svc.scanBill(new File(['x'], 'bill.jpg', { type: 'image/jpeg' }));

    // The image is read once; the proposal itself never hits the model.
    expect(billScanner.extractBill).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();

    // One standard card, built from the parsed fields…
    expect(executor.preview).toHaveBeenCalledTimes(1);
    const call = executor.preview.calls.mostRecent().args[0] as {
      name: string;
      arguments: Record<string, unknown>;
    };
    expect(call.name).toBe('add_transaction');
    expect(call.arguments).toEqual({
      direction: 'out',
      amount: 500,
      category: 'Food',
      notes: 'Zomato',
    });
    expect(svc.messages()[0].content).toBe('Add a transaction from this bill');
    expect(svc.messages()[1].content).toBe('Bill scanned: Zomato · ₹500 · Food.');

    const card = svc.messages()[1].action;
    expect(card).toBeDefined();
    expect(svc.pendingActionId()).toBe(card!.id);

    // …and nothing is written until the user confirms.
    await svc.confirmAction(card!.id);
    expect(executor.execute).toHaveBeenCalledTimes(1);
    expect(svc.messages()[1].action?.status).toBe('done');
    expect(svc.pendingActionId()).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1); // only the model's follow-up
  });

  it('surfaces a parse failure as a chat message instead of a card', async () => {
    const { svc, executor, billScanner } = build();
    billScanner.extractBill.and.resolveTo({
      ...EXTRACTION,
      title: null,
      total_amount: null,
      raw_output: 'I could not read this image.',
    });
    const fetchSpy = spyOn(globalThis, 'fetch');

    await svc.scanBill(new File(['x'], 'bill.jpg', { type: 'image/jpeg' }));

    expect(svc.pendingActionId()).toBeNull();
    expect(executor.preview).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const last = svc.messages()[svc.messages().length - 1];
    expect(last.role).toBe('assistant');
    expect(last.content).toContain('could not be parsed');
    expect(last.content).toContain('I could not read this image.');
  });

  it('drops a suggested category the user does not have', async () => {
    const { svc, executor, billScanner } = build();
    billScanner.extractBill.and.resolveTo({ ...EXTRACTION, category_name: 'Zomato Delivery' });

    await svc.scanBill(new File(['x'], 'bill.jpg', { type: 'image/jpeg' }));

    const call = executor.preview.calls.mostRecent().args[0] as {
      arguments: Record<string, unknown>;
    };
    expect(call.arguments['category']).toBeUndefined();
    expect(call.arguments['notes']).toBe('Zomato');
    expect(svc.pendingActionId()).toBe('action-1');
  });

  it('sends nothing when the user declines the AI consent dialog', async () => {
    const { svc, billScanner } = build({ granted: false });
    const fetchSpy = spyOn(globalThis, 'fetch');

    await svc.scanBill(new File(['x'], 'bill.jpg', { type: 'image/jpeg' }));

    expect(billScanner.extractBill).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(svc.messages()).toHaveSize(0);
    expect(svc.error()).toBeNull();
  });
});
