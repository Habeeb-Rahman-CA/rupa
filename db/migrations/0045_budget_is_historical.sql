-- =============================================================================
-- Migration 0045: Budget historical flag
--
-- Adds `is_historical` to budgets so rolled-forward recurring budgets can
-- mark their predecessor rows as historical. This prevents same-named
-- current/historical rows from being indistinguishable in the UI.
-- =============================================================================

alter table public.budgets
  add column if not exists is_historical boolean not null default false;

create index if not exists budgets_owner_historical_idx
  on public.budgets (owner_id, is_historical);

-- Backfill: any budget whose end_date is in the past and is not the current
-- period's row for its (name, category_id) is historical.
update public.budgets
set is_historical = true
where end_date < current_date
  and is_historical = false;
