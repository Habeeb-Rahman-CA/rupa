-- =============================================================================
-- Migration 0040: Category name max length check constraint
--
-- Adds a server-side backstop so no creation path (Quick Add, voice, bill
-- scanner, AI, etc.) can insert a category name longer than
-- MAX_CATEGORY_NAME_LENGTH (40). The client-side validation in
-- categories.service.ts and Quick Add Sheet should catch this first, but the
-- constraint guarantees consistency even if a client is bypassed or outdated.
-- =============================================================================

alter table public.categories
  add constraint categories_name_max_length_check
    check (char_length(name) <= 40);
