-- =============================================================================
-- Migration 0041: Push cron secret rotation support
--
-- Adds a `cron_secret_previous` key to push_config so that during secret
-- rotation both the old and new cron secrets are accepted for a grace
-- period. The scheduler can be updated to the new secret first, then the
-- old one removed once all schedulers have picked it up.
-- =============================================================================

insert into public.push_config (name, value)
values ('cron_secret_previous', '')
on conflict (name) do nothing;
