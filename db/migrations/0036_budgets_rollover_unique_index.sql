-- =============================================================================
-- Migration 0036: Prevent duplicate budget rollover rows under concurrency
--
-- BudgetsService.rolloverRecurring() checks the in-memory budget list for an
-- existing row for the target period before inserting the next period. With
-- two tabs open at once, both tabs see the same (empty) snapshot, both pass
-- the check, and both insert an identical row for the same period.
--
-- A partial unique index on (owner_id, name, category_id, start_date) where
-- recurring = true makes the database the single source of truth: the second
-- insert hits a unique_violation (23505) and the service swallows it as a
-- benign "already rolled over" instead of surfacing an error or leaving a
-- duplicate row.
-- =============================================================================

create index if not exists budgets_recurring_period_unique_idx
  on public.budgets (owner_id, name, category_id, start_date)
  where recurring = true;
