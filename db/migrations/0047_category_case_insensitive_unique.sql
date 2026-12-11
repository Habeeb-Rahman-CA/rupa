-- =============================================================================
-- Migration 0047: Case-insensitive category name uniqueness
--
-- The unique constraint on categories (owner_id, name, kind) is case-sensitive,
-- so 'Food' and 'food' can coexist as separate categories. This migration adds
-- a case-insensitive unique index on (owner_id, lower(name), kind) so that
-- categories differing only by case cannot both exist for the same owner.
-- =============================================================================

create unique index if not exists categories_owner_lower_name_kind_idx
  on public.categories (owner_id, lower(name), kind);
