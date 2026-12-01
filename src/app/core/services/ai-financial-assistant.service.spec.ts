import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';

import { AiFinancialAssistantService, extractJsonObject } from './ai-financial-assistant.service';
import { AiConsentService } from './ai-consent.service';
import { AiFinancialContextService, FinancialSnapshot } from './ai-financial-context.service';
import { AiKeyVaultService } from './ai-key-vault.service';
import { AppSettingsService } from './app-settings.service';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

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
    { name: 'Food', kind: 'expense', spentThisMonth: 700 },
    { name: 'Sadaqah', kind: 'savings', spentThisMonth: 0 },
  ],
  trend: [],
  topMerchants: [],
  subscriptions: [],
  debts: { iOwe: 0, theyOwe: 0, open: [] },
  budgets: [],
  anomalies: [],
  transactionCount: 42,
};

interface BuildOptions {
  apiKey?: string;
  granted?: boolean;
  handler?: TableHandler;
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
          aiModel: () => null,
          aiBaseUrl: () => 'https://provider.test/v1',
          aiHeaders: () => null,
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
        provide: AuthService,
        useValue: { user: () => ({ id: OWNER }), isAuthenticated: () => true },
      },
      { provide: SupabaseService, useValue: { client } },
      { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of(false) }) } },
    ],
  });

  return { svc: TestBed.inject(AiFinancialAssistantService), calls };
}

/** Resolves after pending fire-and-forget promises (message persistence) settle. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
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
