-- =============================================================================
-- Migration 0055: AI provider selector column on app_settings
--
-- Mirrors `stt_provider` (migration 0027) so switching the AI provider between
-- OpenAI-compatible gateways (OpenRouter, OpenAI, …) and native Google Gemini
-- (supporting both `AQ.` auth keys via `x-goog-api-key` and `AIza` keys) is a
-- single global-row update in Supabase — no code change, no deploy:
--
--   update public.app_settings
--      set ai_provider = 'gemini',          -- 'gemini' | 'openai' | null
--          ai_api_key  = '<gemini key>',
--          ai_model    = 'gemini-3.5-flash-lite',
--          ai_base_url = null,              -- optional override; null = default
--          ai_headers  = null,
--          updated_at  = now()
--    where owner_id is null;
--
-- To switch back to OpenRouter:
--
--   update public.app_settings
--      set ai_provider = 'openai',
--          ai_api_key  = '<openrouter key>',
--          ai_base_url = 'https://openrouter.ai/api/v1',
--          ai_model    = '<model id>',
--          ai_headers  = null,
--          updated_at  = now()
--    where owner_id is null;
--
-- Nullable: NULL auto-detects Gemini when `ai_base_url` points to
-- `generativelanguage.googleapis.com` with an `AQ.` key or native path, and
-- otherwise uses OpenAI-compatible `{ai_base_url}/chat/completions`.
-- =============================================================================

alter table public.app_settings
  add column if not exists ai_provider text;

alter table public.app_settings
  drop constraint if exists app_settings_ai_provider_check,
  add constraint app_settings_ai_provider_check
    check (ai_provider is null or ai_provider in ('openai', 'gemini'));
