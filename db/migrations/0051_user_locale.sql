-- =============================================================================
-- Migration 0051: User locale setting
--
-- Adds a `locale` column to app_settings so users can set their preferred
-- display locale (e.g. en-US, en-GB, de-DE, fr-FR). All date formatting in
-- the UI reads this value and falls back to the browser locale when unset.
-- =============================================================================

alter table public.app_settings
  add column if not exists locale text;

-- Backfill the global row with a sensible default so existing deployments
-- keep showing en-IN until the user changes it.
update public.app_settings
set locale = coalesce(locale, 'en-IN')
where owner_id is null;
