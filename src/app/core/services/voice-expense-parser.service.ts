import { Injectable, inject } from '@angular/core';
import { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL } from './bill-scanner.service';
import { AiFailoverService } from './ai-failover.service';
import {
  GeminiResponsePayload,
  extractGeminiText,
  geminiEndpoint,
  geminiHeaders,
  toGeminiVoicePayload,
} from './gemini-api';
import { Category, PaymentMode } from '../../core/models/domain.models';
import { matchCategoryName } from '../../shared/utils/category-utils';

export interface VoiceEntry {
  amount: number;
  direction: 'in' | 'out';
  category: string | null;
  notes: string | null;
  /**
   * Payment details are never guessed from the transcript — they are stamped
   * by the preview dialog from the user's Payment Mode choice. Optional so a
   * raw parser result (or a legacy caller) still type-checks.
   */
  payment_mode?: PaymentMode;
  bank_account_id?: string | null;
}

export interface VoiceParseResult {
  entries: VoiceEntry[];
  rawText: string;
}

const OUT_KEYWORDS = [
  'expense',
  'spent',
  'paid',
  'pay',
  'cost',
  'bought',
  'purchase',
  'deduct',
  'withdraw',
  'debited',
];
const IN_KEYWORDS = [
  'income',
  'received',
  'got',
  'salary',
  'payback',
  'credited',
  'deposited',
  'refund',
  'earned',
];

@Injectable({ providedIn: 'root' })
export class VoiceExpenseParserService {
  private readonly failover = inject(AiFailoverService);

  /**
   * Parses a voice transcript that may contain multiple expense/income entries
   * into a list of structured entries, reusing the configured AI chat model.
   * Falls back to a lightweight regex parser when the AI call fails.
   */
  async parse(utterance: string, categories: Category[]): Promise<VoiceParseResult> {
    const trimmed = utterance.trim();
    if (!trimmed) return { entries: [], rawText: '' };

    const targets = this.failover.resolveTargets(DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL);
    if (targets.length === 0) {
      return { entries: this.fallbackParse(trimmed, categories), rawText: trimmed };
    }

    const systemPrompt = this.buildSystemPrompt(categories);
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      const hasFallback = i < targets.length - 1;
      const gemini = target.kind === 'gemini';

      try {
        const response = await fetch(
          gemini
            ? geminiEndpoint(target.baseUrl, target.model)
            : `${target.baseUrl}/chat/completions`,
          {
            method: 'POST',
            headers: gemini
              ? geminiHeaders(target.apiKey, target.headers)
              : {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${target.apiKey}`,
                  ...(target.headers ?? {}),
                },
            body: JSON.stringify(
              gemini
                ? toGeminiVoicePayload(systemPrompt, trimmed)
                : {
                    model: target.model,
                    messages: [
                      { role: 'system', content: systemPrompt },
                      { role: 'user', content: trimmed },
                    ],
                    temperature: 0.2,
                  },
            ),
          },
        );

        if (!response.ok) {
          if (this.failover.isFailoverStatus(response.status)) {
            this.failover.markBusy(
              target.kind,
              response.status,
              response.headers.get('retry-after'),
            );
            if (hasFallback) continue;
          }
          throw new Error(`AI provider error (${response.status})`);
        }

        this.failover.clearCooldown(target.kind);
        const data = await response.json();
        const content = gemini
          ? extractGeminiText(data as GeminiResponsePayload).text
          : (data.choices?.[0]?.message?.content?.trim() ?? '');
        const entries = this.extractJsonArray(content, categories);
        return { entries, rawText: trimmed };
      } catch {
        if (hasFallback) {
          this.failover.markBusy(target.kind, 503);
          continue;
        }
        return { entries: this.fallbackParse(trimmed, categories), rawText: trimmed };
      }
    }

    return { entries: this.fallbackParse(trimmed, categories), rawText: trimmed };
  }

  private buildSystemPrompt(categories: Category[]): string {
    const categoryList = categories.map((c) => c.name).join(', ');
    return (
      'You parse voice expense notes into a JSON array of entries. Each entry: ' +
      '{amount (number), direction (exactly "in" or "out"), ' +
      'category (the closest match from the list below — match on meaning too, e.g. "dining" or "groceries" → "Food"; ' +
      'if the speaker names a category that is not in the list, echo that name verbatim so it can be offered as a new one; ' +
      'use null only when the speaker mentions no category at all), notes (optional string)}. ' +
      'The transcript can mix income and expense, so give each entry its own direction ' +
      '("in" for income/received/salary/payback, "out" for expense/spent/paid), and when the speaker ' +
      'corrects themselves ("no, sorry, …" or "I meant …"), keep the corrected value for that entry. ' +
      'Output ONLY a JSON array, e.g. ' +
      '[{"amount":500,"direction":"in","category":"Salary","notes":null},{"amount":200,"direction":"out","category":"Food","notes":"groceries"}]. ' +
      `Categories: ${categoryList}. No other text.`
    );
  }

  private extractJsonArray(text: string, categories: Category[]): VoiceEntry[] {
    if (!text) return [];
    const start = text.indexOf('[');
    if (start === -1) return [];

    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '[') depth++;
      else if (text[i] === ']') {
        depth--;
        if (depth === 0) {
          try {
            const arr = JSON.parse(text.slice(start, i + 1));
            if (Array.isArray(arr)) {
              return arr
                .map((item) => this.normalizeEntry(item, categories))
                .filter((e): e is VoiceEntry => e !== null);
            }
          } catch {
            return [];
          }
        }
      }
    }
    return [];
  }

  private normalizeEntry(item: any, categories: Category[]): VoiceEntry | null {
    if (!item || typeof item !== 'object') return null;
    const amount = Number(item.amount);
    if (!amount || amount <= 0) return null;

    const direction = this.normalizeDirection(item.direction);
    const category = this.matchCategory(item.category, categories);
    const notes = item.notes ? String(item.notes).trim() || null : null;

    return { amount, direction, category, notes };
  }

  /**
   * Normalizes whatever the model returned onto the app's direction.
   *
   * Keyword matching alone is not enough: the prompt asks for exactly "in" or
   * "out", and neither string contains any of the keywords ("in".includes(
   * "income") is false), so a perfectly correct "in" fell through to 'out' and
   * every income entry came back as an expense. Exact values are checked first,
   * then the keywords.
   */
  private normalizeDirection(value: any): 'in' | 'out' {
    const raw = String(value ?? '')
      .trim()
      .toLowerCase();
    if (raw === 'in' || raw === 'income') return 'in';
    if (raw === 'out' || raw === 'expense') return 'out';
    if (IN_KEYWORDS.some((k) => raw.includes(k))) return 'in';
    if (OUT_KEYWORDS.some((k) => raw.includes(k))) return 'out';
    return 'out';
  }

  /**
   * Maps the model's suggested label onto one of the user's categories the
   * same way the bill scanner does: exact (case-insensitive) first, then a
   * whole-word match, so "food" resolves to "Food". An unmatched suggestion is
   * kept as-is instead of being dropped — the preview shows it as a "+ new
   * category" option and saving creates it, mirroring QuickAddSheet's pre-fill.
   */
  private matchCategory(suggested: any, categories: Category[]): string | null {
    if (suggested === null || suggested === undefined) return null;
    const name = String(suggested).trim();
    if (!name) return null;
    return matchCategoryName(name, categories) ?? name;
  }

  /**
   * Lightweight single-entry fallback when the AI is unavailable. Handles one
   * amount plus direction keywords; multi-entry voice needs the AI path.
   */
  private fallbackParse(utterance: string, categories: Category[]): VoiceEntry[] {
    const amountMatch = utterance.match(/(\d+(?:[.,]\d+)?)/);
    if (!amountMatch) return [];
    const amount = Number(amountMatch[1].replace(',', '.'));
    if (!amount || amount <= 0) return [];

    // Direction and category are read from the clause this amount sits in:
    // scanning the whole transcript would let a later "income" flip an earlier
    // expense ("200 expense … 500 income") and would borrow a category that
    // belongs to the next entry. When the clause has no direction word of its
    // own, a short look-back covers phrasings like "income of 500".
    const start = amountMatch.index ?? 0;
    const after = utterance.slice(start + amountMatch[0].length);
    const nextAmount = after.match(/\d+(?:[.,]\d+)?/);
    const end = start + amountMatch[0].length + (nextAmount?.index ?? after.length);
    const forward = utterance.slice(start, end).toLowerCase();
    const backward = utterance.slice(Math.max(0, start - 20), start).toLowerCase();

    const direction = IN_KEYWORDS.some((k) => forward.includes(k))
      ? 'in'
      : OUT_KEYWORDS.some((k) => forward.includes(k))
        ? 'out'
        : IN_KEYWORDS.some((k) => backward.includes(k))
          ? 'in'
          : 'out';
    const category = this.matchCategoryFromText(forward, categories);
    return [{ amount, direction, category, notes: null }];
  }

  /**
   * Scans the (lowercased) utterance for any configured category name and
   * returns the first (longest-first) case-insensitive match, mirroring the
   * bill-scanner/QuickAddSheet category mapping so a spoken word like
   * "groceries" resolves to the existing "Groceries" category instead of null.
   */
  private matchCategoryFromText(textLower: string, categories: Category[]): string | null {
    const sorted = [...categories].sort((a, b) => b.name.length - a.name.length);
    for (const c of sorted) {
      if (textLower.includes(c.name.toLowerCase())) return c.name;
    }
    return null;
  }
}
