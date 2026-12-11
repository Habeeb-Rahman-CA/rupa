-- =============================================================================
-- Migration 0053: People name max length
--
-- Adds a CHECK constraint on people.name so it cannot exceed 100 characters.
-- Very long names could break UI layouts; this keeps them bounded.
-- =============================================================================

alter table public.people
  add constraint people_name_max_length_check
    check (char_length(name) <= 100);
