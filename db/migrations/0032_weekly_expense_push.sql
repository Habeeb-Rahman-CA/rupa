-- =============================================================================
-- Migration 0032: Weekly expense push notification category
--
-- Adds 'weekly_expense' as a push category so users can opt in/out of the
-- weekly summary of the previous week's spending (Mon–Sun), sent every
-- Monday at 8 AM (IST).
--
-- The existing cron job (every 15 minutes) invokes the push-notifications
-- Edge Function, which now also checks whether today is Monday and sums the
-- previous calendar week's expenses — one notification per user per week.
-- De-duplication is handled by push_notification_log with ref
-- 'weekly-expense:<YYYY-MM-DD>' (the Monday of the previous week), so
-- multiple cron ticks inside the 8 AM hour never send twice.
--
-- Mirrors the constraint updates in 0024 / 0025 / 0031.
-- =============================================================================

-- Add 'weekly_expense' to the category check constraint on push_preferences
alter table public.push_preferences
  drop constraint if exists push_preferences_category_check;

alter table public.push_preferences
  add constraint push_preferences_category_check
  check (category in (
    'renewals',
    'low_balance',
    'budget',
    'daily_expense',
    'daily_confirm',
    'monthly_expense',
    'weekly_expense'
  ));

-- Add 'weekly_expense' to the category check constraint on push_notification_log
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
    'release',
    'monthly_expense',
    'weekly_expense'
  ));
