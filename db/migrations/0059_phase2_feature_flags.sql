-- =============================================================================
-- Migration 0059: Phase 2 feature flags
--
-- Seeds money-feature flags into application_features.
-- Idempotent ON CONFLICT (feature_key) DO NOTHING.
-- =============================================================================

insert into public.application_features (feature_key, feature_name, description, is_enabled)
values
  ('CATEGORIES',  'Categories',  'Enables category management.',  true),
  ('PEOPLE',  'People',  'Enables people / contacts management.',  true),
  ('BANK_ACCOUNTS',  'Bank Accounts & Cards',  'Enables bank account and card management.',  true),
  ('WALLETS',  'Wallets',  'Enables wallet management.',  true),
  ('TRANSACTIONS',  'Transactions',  'Enables transaction management.',  true),
  ('TRANSFERS',  'Transfers',  'Enables transfers between accounts and wallets.',  true),
  ('DEBTS',  'Debts',  'Enables debt tracking.',  true),
  ('MONEY_HELD',  'Money Held',  'Enables money-held tracking.',  true),
  ('SUBSCRIPTIONS',  'Subscriptions',  'Enables subscription tracking.',  true),
  ('BUDGETS',  'Budgets',  'Enables budget management.',  true),
  ('QUICK_ADD',  'Quick Add',  'Enables the quick-add FAB and transaction entry sheet.',  true),
  ('VOICE_INPUT',  'Voice Input',  'Enables voice transcription in the AI assistant.',  true),
  ('BILL_SCANNING',  'Bill Scanning',  'Enables bill image scanning in the AI assistant.',  true)
on conflict (feature_key) do nothing;
