-- =============================================================================
-- Migration 0039: Budget category FK restrict on delete
--
-- Previously category_id on budgets used ON DELETE SET NULL, so deleting a
-- category silently converted any category-specific budget into an overall
-- budget (spending limit for all expenses) with no warning to the user.
--
-- This migration changes the FK to ON DELETE RESTRICT so a category that is
-- referenced by one or more budgets cannot be deleted until those budgets are
-- reassigned or removed first.
-- =============================================================================

alter table public.budgets
  drop constraint if exists budgets_category_id_fkey,
  add constraint budgets_category_id_fkey
    foreign key (category_id) references public.categories(id)
    on delete restrict;
