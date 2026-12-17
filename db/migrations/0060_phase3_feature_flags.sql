-- =============================================================================
-- Migration 0060: Phase 3 feature flags
--
-- Seeds advanced/infra flags into application_features.
-- Idempotent ON CONFLICT (feature_key) DO NOTHING.
-- =============================================================================

insert into public.application_features (feature_key, feature_name, description, is_enabled)
values
  ('INTEREST_TRACKING',  'Interest Tracking',  'Enables interest (riba) tracking.',  true),
  ('REPORTS',  'Reports',  'Enables reporting.',  true),
  ('APP_LOCK',  'App Lock (MPIN)',  'Enables the MPIN app-lock section in Settings.',  true),
  ('DATA_RESET',  'Data Reset',  'Enables the reset user data card in Settings.',  true),
  ('OPENING_BALANCE',  'Opening Balance',  'Enables the opening-balance sheet on the dashboard.',  true)
on conflict (feature_key) do nothing;
