-- =============================================================================
-- Migration 0030: release notifications
--
-- Adds 'release' to the push_notification_log category check so the Edge
-- Function can broadcast "a new version is available" to every subscribed
-- user when CI deploys a new build.
--
-- De-duplication rides on the log's unique (owner_id, category, ref) key:
-- ref is 'v<version>' (e.g. 'v1.1.0'), so each release is announced exactly
-- once per user — retried CI runs and repeat pushes to main that do not bump
-- the version never send a second notification.
--
-- Release notes are app-wide announcements: they intentionally ignore the
-- per-category opt-outs in push_preferences. The user's browser-level
-- notification permission still applies (a blocked/denied device gets
-- nothing, same as every other push).
--
-- Mirrors the constraint updates in 0018 / 0024 / 0025.
-- =============================================================================

alter table public.push_notification_log
  drop constraint if exists push_notification_log_category_check;

alter table public.push_notification_log
  add constraint push_notification_log_category_check
  check (category in (
    'renewals',
    'low_balance',
    'budget',
    'daily_expense',
    'daily_confirm',
    'release'
  ));
