-- =============================================================================
-- Migration 0058: Phase 1 feature flags
--
-- Seeds AI_ASSISTANT and PUSH_NOTIFICATIONS into application_features.
-- Idempotent ON CONFLICT (feature_key) DO NOTHING.
-- =============================================================================

insert into public.application_features (feature_key, feature_name, description, is_enabled)
values
  ('AI_ASSISTANT',  'AI Assistant',  'Enables the AI financial assistant chat and quick actions.',  true),
  ('PUSH_NOTIFICATIONS',  'Push Notifications',  'Enables push notification settings and subscription management.',  true)
on conflict (feature_key) do nothing;
