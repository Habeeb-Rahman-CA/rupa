-- =============================================================================
-- Migration 0048: User currency setting
--
-- Adds a `currency` column to app_settings so users can set their preferred
-- display currency (e.g. USD, EUR, GBP, JPY). All currency formatting in the
-- UI (signedMoney pipe) reads this value and falls back to the browser locale
-- when unset.
-- =============================================================================

alter table public.app_settings
  add column if not exists currency text;

-- Backfill the global row with a sensible default so existing deployments
-- keep showing INR until the user changes it.
update public.app_settings
set currency = coalesce(currency, 'INR')
where owner_id is null;
