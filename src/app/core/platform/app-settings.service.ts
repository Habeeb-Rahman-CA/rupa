import { Injectable, effect, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';
import { AiKeyVaultService } from '@core/ai/ai-key-vault.service';

/**
 * The provider-config columns of `app_settings`.
 *
 * ALL of these live on the single GLOBAL row (owner_id IS NULL, migration
 * 0028): the app supplies the keys and provider settings and every user
 * reads the same values — there is no per-user config or UI for them.
 *
 * The integration is provider-agnostic: key, endpoint, model and extra
 * headers all come from these columns (migrations 0022/0023), so switching
 * provider or model is a row update — no code change. NULL/absent columns
 * fall back to the built-in defaults in `bill-scanner.service.ts` /
 * `speech-to-text.service.ts`.
 */
export type AiProviderKind = 'gemini' | 'openai';
/** 0 = Gemini primary, 1 = OpenRouter / OpenAI-compatible primary. */
export type DefaultAiProvider = 0 | 1;

export interface LocalAiEnvOverride {
  defaultProvider?: DefaultAiProvider;
  provider?: AiProviderKind;
  geminiApiKey?: string;
  geminiModel?: string;
  geminiBaseUrl?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface AppSettings {
  id?: string;
  owner_id?: string;
  /** Primary AI provider: 0 = Gemini, 1 = OpenRouter/OpenAI (migration 0055). */
  default_ai_provider?: number | null;
  /** Gemini API key on the global row (plain text; migration 0055). */
  gemini_api_key?: string | null;
  /** Gemini model id, e.g. 'gemini-3.5-flash-lite'. */
  gemini_model?: string | null;
  /** Gemini API base URL override (null → built-in default). */
  gemini_base_url?: string | null;
  /** AI provider key for OpenRouter / OpenAI-compatible gateway. */
  ai_api_key?: string | null;
  /** OpenAI-compatible base URL, e.g. 'https://api.openai.com/v1'. */
  ai_base_url?: string | null;
  /** Provider model id, e.g. 'gemini-3.5-flash-lite', 'gpt-4o-mini'. */
  ai_model?: string | null;
  /** Extra request headers merged over the defaults (migration 0023). */
  ai_headers?: Record<string, string> | null;
  /** STT provider: 'elevenlabs' | 'whisper' | 'openai' | null (→ elevenlabs). */
  stt_provider?: string | null;
  /** STT provider model id, e.g. 'scribe_v3', 'whisper-1'. */
  stt_model?: string | null;
  /** STT base url, without trailing path; overrides the provider default. */
  stt_base_url?: string | null;
  /** STT provider key, plain text (same rules as ai_api_key). */
  stt_api_key?: string | null;
  /** Preferred display currency ISO code (e.g. USD, EUR, GBP, JPY, INR). */
  currency?: string | null;
  /** Preferred display locale (e.g. en-US, en-GB, de-DE, fr-FR). */
  locale?: string | null;
  /** Whether the user has dismissed the starting-balance banner. */
  dismissBalanceBanner?: boolean | null;
}

@Injectable({
  providedIn: 'root',
})
export class AppSettingsService {
  private readonly supabase = inject(SupabaseService);
  private readonly auth = inject(AuthService);
  private readonly vault = inject(AiKeyVaultService);

  private readonly _aiApiKey = signal<string>('');
  readonly aiApiKey = this._aiApiKey.asReadonly();

  /** Null means "not configured" — consumers use their built-in default. */
  private readonly _aiBaseUrl = signal<string | null>(null);
  readonly aiBaseUrl = this._aiBaseUrl.asReadonly();

  private readonly _aiModel = signal<string | null>(null);
  readonly aiModel = this._aiModel.asReadonly();

  private readonly _aiHeaders = signal<Record<string, string> | null>(null);
  readonly aiHeaders = this._aiHeaders.asReadonly();

  private readonly _aiProvider = signal<AiProviderKind | null>(null);
  readonly aiProvider = this._aiProvider.asReadonly();

  private readonly _defaultAiProvider = signal<DefaultAiProvider>(0);
  readonly defaultAiProvider = this._defaultAiProvider.asReadonly();

  private readonly _geminiApiKey = signal<string>('');
  readonly geminiApiKey = this._geminiApiKey.asReadonly();

  private readonly _geminiModel = signal<string | null>(null);
  readonly geminiModel = this._geminiModel.asReadonly();

  private readonly _geminiBaseUrl = signal<string | null>(null);
  readonly geminiBaseUrl = this._geminiBaseUrl.asReadonly();

  /** Null means "use built-in default". */
  private readonly _sttProvider = signal<string | null>(null);
  readonly sttProvider = this._sttProvider.asReadonly();

  private readonly _sttModel = signal<string | null>(null);
  readonly sttModel = this._sttModel.asReadonly();

  private readonly _sttBaseUrl = signal<string | null>(null);
  readonly sttBaseUrl = this._sttBaseUrl.asReadonly();

  private readonly _sttApiKey = signal<string>('');
  /** Preferred display currency ISO code (e.g. USD, EUR, GBP, JPY, INR). */
  private readonly _currency = signal<string | null>(null);
  readonly currency = this._currency.asReadonly();
  /** Preferred display locale (e.g. en-US, en-GB, de-DE, fr-FR). */
  private readonly _locale = signal<string | null>(null);
  readonly locale = this._locale.asReadonly();
  /** Whether the user has dismissed the starting-balance banner. */
  private readonly _dismissBanner = signal<boolean | null>(null);
  readonly dismissBanner = this._dismissBanner.asReadonly();
  readonly sttApiKey = this._sttApiKey.asReadonly();

  constructor() {
    // Supabase is the source of truth: the shared config row is loaded on
    // sign-in and the signals are cleared on sign-out.
    effect(() => {
      if (this.auth.isAuthenticated()) {
        void this.loadRemoteSettings();
      } else {
        this.reset();
      }
    });
  }

  async loadRemoteSettings(): Promise<void> {
    const user = this.auth.user();
    if (!user) return;

    // One query for everything: the shared config row (owner_id IS NULL,
    // migration 0028) that every user reads — AI (bill scan / voice
    // parsing / assistant) and STT (voice input) alike. Per-user rows are ignored.
    const baseColumns =
      'ai_api_key, ai_base_url, ai_model, ai_headers, stt_provider, stt_model, stt_base_url, stt_api_key, currency, locale, dismiss_balance_banner';
    const providerColumns = 'default_ai_provider, gemini_api_key, gemini_model, gemini_base_url';
    let { data, error } = await this.supabase.client
      .from('app_settings')
      .select(`${providerColumns}, ${baseColumns}`)
      .is('owner_id', null)
      .maybeSingle();

    // Tolerate databases that haven't applied migration 0055 yet.
    if (error && isMissingMigration0055Column(error)) {
      const fallback = await this.supabase.client
        .from('app_settings')
        .select(baseColumns)
        .is('owner_id', null)
        .maybeSingle();
      data = fallback.data
        ? {
            default_ai_provider: null,
            gemini_api_key: null,
            gemini_model: null,
            gemini_base_url: null,
            ...fallback.data,
          }
        : null;
      error = fallback.error;
    }

    if (error) {
      console.error('Failed to load global app settings from Supabase', error);
      return;
    }

    await this.applyAiConfig(data ?? null);
    await this.applyLocalAiOverride();
    await this.applySttConfig(data ?? null);
    this._currency.set(data?.currency?.trim() || null);
    this._locale.set(data?.locale?.trim() || null);
    this._dismissBanner.set(data?.dismiss_balance_banner ?? null);
  }

  /**
   * Persist the dismiss-banner preference to the shared app_settings row so
   * it syncs across devices. Upserts the single global row.
   */
  async upsertDismissBanner(dismissed: boolean): Promise<void> {
    const { error } = await this.supabase.client.from('app_settings').upsert(
      {
        owner_id: null,
        dismiss_balance_banner: dismissed,
      },
      { onConflict: 'owner_id' },
    );
    if (error) throw error;
  }

  /**
   * Push the shared AI provider config (global row) into the signals.
   */
  private async applyAiConfig(
    row: Pick<
      AppSettings,
      | 'default_ai_provider'
      | 'gemini_api_key'
      | 'gemini_model'
      | 'gemini_base_url'
      | 'ai_api_key'
      | 'ai_base_url'
      | 'ai_model'
      | 'ai_headers'
    > | null,
  ): Promise<void> {
    this._defaultAiProvider.set(row?.default_ai_provider === 1 ? 1 : 0);
    this._geminiModel.set(row?.gemini_model?.trim() || null);
    this._geminiBaseUrl.set(row?.gemini_base_url?.trim() || null);
    this._geminiApiKey.set(await this.readKey(row?.gemini_api_key, 'Gemini'));

    this._aiProvider.set(null);
    this._aiBaseUrl.set(row?.ai_base_url?.trim() || null);
    this._aiModel.set(row?.ai_model?.trim() || null);

    const headers = row?.ai_headers;
    this._aiHeaders.set(headers && typeof headers === 'object' ? headers : null);

    this._aiApiKey.set(await this.readKey(row?.ai_api_key, 'AI'));
  }

  /**
   * Applies local `.env` overrides (served at `environment.aiEnvUrl` in dev
   * only) on top of the shared Supabase row so developers can switch primary
   * provider or supply a Gemini key locally without overwriting the OpenRouter
   * fallback loaded from Supabase.
   */
  async applyLocalAiOverride(envUrl: string | null = environment.aiEnvUrl): Promise<void> {
    if (!envUrl || typeof fetch !== 'function') return;
    try {
      const response = await fetch(envUrl, { cache: 'no-store' });
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (!response.ok || !contentType.includes('application/json')) return;
      const env = (await response.json()) as LocalAiEnvOverride | null;
      if (!env || typeof env !== 'object') return;

      if (env.defaultProvider === 0 || env.defaultProvider === 1) {
        this._defaultAiProvider.set(env.defaultProvider);
      } else if (env.provider === 'gemini') {
        this._defaultAiProvider.set(0);
      } else if (env.provider === 'openai') {
        this._defaultAiProvider.set(1);
      }

      if (typeof env.geminiApiKey === 'string' && env.geminiApiKey.trim()) {
        this._geminiApiKey.set(env.geminiApiKey.trim());
      }
      if (typeof env.geminiModel === 'string' && env.geminiModel.trim()) {
        this._geminiModel.set(env.geminiModel.trim());
      }
      if (typeof env.geminiBaseUrl === 'string' && env.geminiBaseUrl.trim()) {
        this._geminiBaseUrl.set(env.geminiBaseUrl.trim());
      }

      if (typeof env.apiKey === 'string' && env.apiKey.trim()) {
        this._aiApiKey.set(env.apiKey.trim());
      }
      if (typeof env.baseUrl === 'string' && env.baseUrl.trim()) {
        this._aiBaseUrl.set(env.baseUrl.trim());
        this._aiHeaders.set(null);
      }
      if (typeof env.model === 'string' && env.model.trim()) {
        this._aiModel.set(env.model.trim());
      }
    } catch {
      // Missing/unreadable local override simply keeps the Supabase row.
    }
  }

  /**
   * Push the shared STT provider config (global row) into the signals.
   */
  private async applySttConfig(
    row: Pick<AppSettings, 'stt_provider' | 'stt_model' | 'stt_base_url' | 'stt_api_key'> | null,
  ): Promise<void> {
    this._sttProvider.set(row?.stt_provider?.trim() || null);
    this._sttModel.set(row?.stt_model?.trim() || null);
    this._sttBaseUrl.set(row?.stt_base_url?.trim() || null);

    this._sttApiKey.set(await this.readKey(row?.stt_api_key, 'STT'));
  }

  /**
   * Reads a key column of the global row into memory. Plain text passes
   * through the device vault unchanged; `enc:v1:…` ciphertext created by
   * THIS device decrypts; anything unreadable (foreign device ciphertext)
   * degrades to "not configured" instead of crashing.
   */
  private async readKey(stored: string | null | undefined, label: string): Promise<string> {
    const value = stored?.trim() ?? '';
    if (!value) return '';
    try {
      return await this.vault.decrypt(value);
    } catch (e) {
      console.error(`Failed to read global ${label} API key`, e);
      return '';
    }
  }

  private reset(): void {
    this._aiApiKey.set('');
    this._aiBaseUrl.set(null);
    this._aiModel.set(null);
    this._aiHeaders.set(null);
    this._aiProvider.set(null);
    this._defaultAiProvider.set(0);
    this._geminiApiKey.set('');
    this._geminiModel.set(null);
    this._geminiBaseUrl.set(null);
    this._sttProvider.set(null);
    this._sttModel.set(null);
    this._sttBaseUrl.set(null);
    this._sttApiKey.set('');
    this._currency.set(null);
    this._locale.set(null);
    this._dismissBanner.set(null);
  }
}

function isMissingMigration0055Column(error: { code?: string; message?: string }): boolean {
  if (error.code === '42703') return true;
  const msg = (error.message ?? '').toLowerCase();
  return (
    msg.includes('default_ai_provider') ||
    msg.includes('gemini_api_key') ||
    msg.includes('gemini_model') ||
    msg.includes('gemini_base_url')
  );
}
