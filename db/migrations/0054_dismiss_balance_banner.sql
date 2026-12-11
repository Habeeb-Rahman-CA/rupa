-- =============================================================================
-- Migration 0054: Banner dismissal preference
--
-- Adds a `dismiss_balance_banner` column to app_settings so the "Set your
-- starting balance" banner dismissal is synced across devices instead of
-- being stored only in localStorage.
-- =============================================================================

alter table public.app_settings
  add column if not exists dismiss_balance_banner boolean not null default false;
