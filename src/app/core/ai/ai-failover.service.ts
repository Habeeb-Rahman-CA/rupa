import { Injectable, inject } from '@angular/core';
import { AiKeyVaultService } from './ai-key-vault.service';
import { AiProviderKind, AppSettingsService } from '@core/platform/app-settings.service';
import { DEFAULT_GEMINI_BASE_URL, DEFAULT_GEMINI_MODEL, isGeminiProvider } from './gemini-api';

export interface AiTarget {
  kind: AiProviderKind;
  apiKey: string;
  baseUrl: string;
  model: string;
  headers: Record<string, string> | null;
}

export interface AiTargetOverrides {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

const RETRY_BASE_MS = 2000;
const MAX_RATE_HOLD_MS = 60_000;
const TRANSIENT_COOLDOWN_MS = 15_000;

/**
 * Resolves the ordered list of configured AI providers (`0` = Gemini first,
 * `1` = OpenRouter/OpenAI first) and tracks per-provider cooldowns so a `429`
 * quota limit on one provider immediately fails over to the backup provider.
 */
@Injectable({ providedIn: 'root' })
export class AiFailoverService {
  private readonly settings = inject(AppSettingsService);
  private readonly vault = inject(AiKeyVaultService);

  private readonly coolingUntil: Record<AiProviderKind, number> = {
    gemini: 0,
    openai: 0,
  };

  hasConfiguredKey(): boolean {
    return !!(this.settings.aiApiKey().trim() || (this.settings.geminiApiKey?.() ?? '').trim());
  }

  /**
   * Returns configured targets in priority order: `[primary, backup]` when
   * both Gemini and OpenRouter/OpenAI keys exist, or `[single]` otherwise.
   * If the primary is currently cooling down after a 429/5xx and the backup
   * is healthy, the backup is tried first so subsequent turns don't re-hit an
   * exhausted quota.
   */
  resolveTargets(
    defaultOpenAiBaseUrl: string,
    defaultOpenAiModel: string,
    overrides?: AiTargetOverrides,
  ): AiTarget[] {
    if (overrides?.apiKey?.trim()) {
      const apiKey = overrides.apiKey.trim();
      const baseUrl = overrides.baseUrl ?? this.settings.aiBaseUrl();
      const gemini = isGeminiProvider(this.settings.aiProvider?.(), baseUrl, apiKey);
      return [
        {
          kind: gemini ? 'gemini' : 'openai',
          apiKey,
          baseUrl: cleanUrl(baseUrl || (gemini ? DEFAULT_GEMINI_BASE_URL : defaultOpenAiBaseUrl)),
          model:
            overrides.model ||
            this.settings.aiModel() ||
            (gemini ? DEFAULT_GEMINI_MODEL : defaultOpenAiModel),
          headers: gemini ? null : this.settings.aiHeaders(),
        },
      ];
    }

    const geminiKey = (this.settings.geminiApiKey?.() ?? '').trim();
    const openAiKey = this.settings.aiApiKey().trim();
    const configuredOpenAiBase = overrides?.baseUrl ?? this.settings.aiBaseUrl();
    const explicitProvider = this.settings.aiProvider?.();

    const geminiTarget: AiTarget | null = geminiKey
      ? {
          kind: 'gemini',
          apiKey: geminiKey,
          baseUrl: cleanUrl(this.settings.geminiBaseUrl?.() || DEFAULT_GEMINI_BASE_URL),
          model: overrides?.model || this.settings.geminiModel?.() || DEFAULT_GEMINI_MODEL,
          headers: null,
        }
      : null;

    let openAiTarget: AiTarget | null = null;
    if (openAiKey) {
      const legacyGemini =
        !geminiKey && isGeminiProvider(explicitProvider, configuredOpenAiBase, openAiKey);
      openAiTarget = legacyGemini
        ? {
            kind: 'gemini',
            apiKey: openAiKey,
            baseUrl: cleanUrl(configuredOpenAiBase || DEFAULT_GEMINI_BASE_URL),
            model: overrides?.model || this.settings.aiModel() || DEFAULT_GEMINI_MODEL,
            headers: this.settings.aiHeaders(),
          }
        : {
            kind: 'openai',
            apiKey: openAiKey,
            baseUrl: cleanUrl(configuredOpenAiBase || defaultOpenAiBaseUrl),
            model: overrides?.model || this.settings.aiModel() || defaultOpenAiModel,
            headers: this.settings.aiHeaders(),
          };
    }

    if (geminiTarget && openAiTarget && openAiTarget.kind === 'openai') {
      const defaultProvider = this.settings.defaultAiProvider?.() ?? 0;
      const primary = defaultProvider === 1 ? openAiTarget : geminiTarget;
      const secondary = defaultProvider === 1 ? geminiTarget : openAiTarget;
      if (
        this.cooldownRemainingMs(primary.kind) > 0 &&
        this.cooldownRemainingMs(secondary.kind) === 0
      ) {
        return [secondary, primary];
      }
      return [primary, secondary];
    }

    if (geminiTarget) return [geminiTarget];
    if (openAiTarget) return [openAiTarget];
    return [];
  }

  isBusyStatus(status: number): boolean {
    return status === 429 || status === 502 || status === 503 || status === 504;
  }

  isFailoverStatus(status: number): boolean {
    return this.isBusyStatus(status) || status === 402;
  }

  cooldownRemainingMs(kind: AiProviderKind): number {
    return Math.max(0, this.coolingUntil[kind] - Date.now());
  }

  markBusy(kind: AiProviderKind, status: number, retryAfterHeader?: string | null): number {
    const headerMs = parseRetryAfterMs(retryAfterHeader);
    const cooldownMs =
      headerMs !== null
        ? Math.min(headerMs, MAX_RATE_HOLD_MS)
        : status === 429 || status === 402
          ? MAX_RATE_HOLD_MS
          : TRANSIENT_COOLDOWN_MS;
    this.coolingUntil[kind] = Math.max(this.coolingUntil[kind], Date.now() + cooldownMs);
    return cooldownMs;
  }

  clearCooldown(kind: AiProviderKind): void {
    this.coolingUntil[kind] = 0;
  }

  retryDelayMs(response: Response, attempt: number): number {
    const parsed = parseRetryAfterMs(response.headers.get('retry-after'));
    if (parsed !== null) return parsed;
    return RETRY_BASE_MS * 2 ** (attempt - 1);
  }

  /** Strips all configured API keys and encrypted tokens from provider logs/errors. */
  redact(text: string): string {
    if (!text) return text;
    let out = text;
    for (const rawKey of [this.settings.aiApiKey(), this.settings.geminiApiKey?.() ?? '']) {
      const key = rawKey.trim();
      if (key) out = out.split(key).join('[redacted]');
    }
    out = out.replace(/enc:v1:[^\s"'<>]+/g, '[redacted]');
    if (this.vault.isEncrypted(out)) out = '[redacted]';
    return out;
  }
}

function cleanUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function parseRetryAfterMs(header: string | null | undefined): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return null;
}
