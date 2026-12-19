import { TestBed } from '@angular/core/testing';
import { VoiceExpenseParserService } from './voice-expense-parser.service';
import { AppSettingsService } from '@core/platform/app-settings.service';
import { Category } from '@core/models/domain.models';

/**
 * Regression test for: "500 income to payback category and 200 expense to
 * grocery category" coming back as two expenses — one with no category.
 *
 * Two independent causes: `normalizeDirection` only matched direction
 * *keywords*, and the model is asked for exactly "in"/"out" — neither string
 * contains a keyword ("in".includes("income") is false), so every correct "in"
 * fell through to 'out'. And the category list handed to the model was
 * `relevantCategories()`, filtered by the sheet's current txKind (expense), so
 * income categories like "Payback" were never offered.
 */
describe('VoiceExpenseParserService direction mapping', () => {
  const categories: Category[] = [
    { id: 'c1', owner_id: 'u1', name: 'Food & Dining', kind: 'expense', created_at: '2026-01-01' },
    { id: 'c2', owner_id: 'u1', name: 'Groceries', kind: 'expense', created_at: '2026-01-02' },
    { id: 'c3', owner_id: 'u1', name: 'Payback', kind: 'income', created_at: '2026-01-03' },
    { id: 'c4', owner_id: 'u1', name: 'Salary', kind: 'income', created_at: '2026-01-04' },
  ];

  function buildService(apiKey = 'test-key'): VoiceExpenseParserService {
    return TestBed.configureTestingModule({
      providers: [
        VoiceExpenseParserService,
        {
          provide: AppSettingsService,
          useValue: {
            aiApiKey: () => apiKey,
            aiModel: () => null,
            aiBaseUrl: () => null,
            aiHeaders: () => null,
          },
        },
      ],
    }).inject(VoiceExpenseParserService);
  }

  function mockModelReply(content: string): jasmine.Spy {
    return spyOn(globalThis, 'fetch').and.returnValue(
      Promise.resolve(
        new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
  }

  it('keeps the model’s "in" instead of demoting income to expense', async () => {
    const service = buildService();
    mockModelReply(
      JSON.stringify([
        { amount: 500, direction: 'in', category: 'Payback', notes: null },
        { amount: 200, direction: 'out', category: 'food', notes: null },
      ]),
    );

    const { entries } = await service.parse(
      '500 income to payback category and 200 expense to grocery category. no sorry food category',
      categories,
    );

    expect(entries.length).toBe(2);
    expect(entries[0]).toEqual({
      amount: 500,
      direction: 'in',
      category: 'Payback',
      notes: null,
    });
    expect(entries[1].direction).toBe('out');
    expect(entries[1].category).toBe('Food & Dining');
  });

  it('accepts spelled-out directions as well as "in"/"out"', async () => {
    const service = buildService();
    mockModelReply(
      JSON.stringify([
        { amount: 500, direction: 'income', category: 'Salary', notes: null },
        { amount: 200, direction: 'expense', category: 'Groceries', notes: null },
      ]),
    );

    const { entries } = await service.parse('500 salary, 200 groceries', categories);

    expect(entries.map((e) => e.direction)).toEqual(['in', 'out']);
  });

  it('keeps a category name the model echoes that is not configured yet', async () => {
    const service = buildService();
    mockModelReply(
      JSON.stringify([{ amount: 400, direction: 'in', category: 'Freelance', notes: null }]),
    );

    const { entries } = await service.parse('400 freelance work received', categories);

    // Kept verbatim so the preview offers it as a "+ Freelance" option.
    expect(entries[0].category).toBe('Freelance');
  });

  it('offers income and expense categories and asks for verbatim new names', async () => {
    const service = buildService();
    const fetchSpy = mockModelReply('[]');

    await service.parse('anything at all', categories);

    const init = fetchSpy.calls.mostRecent().args[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    const prompt: string = body.messages[0].content;

    expect(prompt).toContain('Payback');
    expect(prompt).toContain('Salary');
    expect(prompt).toContain('Groceries');
    expect(prompt).toContain('verbatim');
    expect(prompt).toContain('"in" or "out"');
  });

  describe('without an API key (regex fallback)', () => {
    it('reads direction from the clause the amount sits in', async () => {
      const service = buildService('');

      const { entries } = await service.parse(
        '200 expense to groceries and 500 income from salary',
        categories,
      );

      // A whole-transcript scan saw "income" first and called this expense an
      // income; only the clause around the amount matters here.
      expect(entries).toEqual([
        { amount: 200, direction: 'out', category: 'Groceries', notes: null },
      ]);
    });

    it('still recognises an income phrasing written before the amount', async () => {
      const service = buildService('');

      const { entries } = await service.parse('payback of 500 today', categories);

      expect(entries[0].direction).toBe('in');
    });
  });
});
