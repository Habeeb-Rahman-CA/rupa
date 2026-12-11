-- =============================================================================
-- Migration 0049: People phone format validation
--
-- Adds a CHECK constraint on people.phone so it must be E.164 format
-- (optional, but if present must start with '+' followed by 1-15 digits).
-- Existing rows with invalid phone formats are not altered; the constraint
-- only applies to new or updated rows.
-- =============================================================================

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'people_phone_e164_check'
      and conrelid = 'public.people'::regclass
  ) then
    alter table public.people
      add constraint people_phone_e164_check
        check (phone is null or phone ~ '^\+[1-9]\d{1,14}$');
  end if;
end $$;
