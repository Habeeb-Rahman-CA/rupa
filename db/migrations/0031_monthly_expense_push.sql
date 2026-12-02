-- =============================================================================
-- Migration 0031: Monthly expense push notification category
--
-- Adds 'monthly_expense' as a push category so users can opt in/out of the
-- monthly summary of the previous month's spending, sent on the 1st of each
-- month at 8 AM (IST).
--
-- The existing cron job (every 15 minutes) invokes the push-notifications
-- Edge Function, which now also checks whether today is the 1st and sums the
-- previous calendar month's expenses — one notification per user per month.
-- De-duplication is handled by push_notification_log with ref
-- 'monthly-expense:<YYYY-MM>' (the previous month), so multiple cron ticks
-- inside the 8 AM hour on the 1st never send twice.
--
-- Mirrors the constraint updates in 0024 / 0025.
-- =============================================================================

-- Add 'monthly_expense' to the category check constraint on push_preferences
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
    'monthly_expense'
  ));

-- Add 'monthly_expense' to the category check constraint on push_notification_log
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
    'monthly_expense'
  ));
