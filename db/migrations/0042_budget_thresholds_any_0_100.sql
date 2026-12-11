-- =============================================================================
-- Migration 0042: Budget thresholds allow any 0-100 integer
--
-- Relaxes the check constraint on budgets.thresholds from the fixed set
-- {50, 75, 90, 100} to any integer between 0 and 100, so users can set
-- custom notification milestones (e.g. 25%).
-- =============================================================================

create or replace function public.valid_budget_thresholds(thresholds integer[])
returns boolean
language sql
immutable
as $$
  select coalesce(bool_and(val >= 0 and val <= 100), true)
  from unnest(thresholds) as t(val)
$$;

alter table public.budgets
  drop constraint if exists budgets_thresholds_check,
  add constraint budgets_thresholds_check
    check (public.valid_budget_thresholds(thresholds));
