-- =============================================================================
-- Migration 0055: Dual AI provider selector & Gemini config on app_settings
--
-- Keeps the existing `ai_api_key` / `ai_base_url` / `ai_model` / `ai_headers`
-- columns (migration 0023) for OpenRouter / OpenAI-compatible gateways, and
-- adds dedicated Gemini columns plus `default_ai_provider` so BOTH providers
-- can stay configured on the single global row (owner_id IS NULL, 0028) for
-- automatic quota/rate-limit failover:
--
--   default_ai_provider  0 = Gemini primary (falls back to OpenRouter on 429/5xx)
--                        1 = OpenRouter primary (falls back to Gemini on 429/5xx)
--   gemini_api_key       Google AI Studio / Gemini key (`AQ.` or `AIza...`)
--   gemini_model         nullable; defaults to 'gemini-3.5-flash-lite'
--   gemini_base_url      nullable; defaults to
--                        'https://generativelanguage.googleapis.com/v1beta'
--
-- Example Supabase update (global row):
--
--   update public.app_settings
--      set default_ai_provider = 0,
--          gemini_api_key      = '<gemini key>',
--          gemini_model        = 'gemini-3.5-flash-lite',
--          updated_at          = now()
--    where owner_id is null;
--
-- To make OpenRouter primary instead (keeping Gemini as fallback):
--
--   update public.app_settings
--      set default_ai_provider = 1,
--          updated_at          = now()
--    where owner_id is null;
-- =============================================================================

alter table public.app_settings
  add column if not exists default_ai_provider smallint not null default 0,
  add column if not exists gemini_api_key text,
  add column if not exists gemini_model text,
  add column if not exists gemini_base_url text;

alter table public.app_settings
  drop constraint if exists app_settings_default_ai_provider_check,
  add constraint app_settings_default_ai_provider_check
    check (default_ai_provider in (0, 1));
