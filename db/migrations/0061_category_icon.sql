-- Optional user-selected Lucide icon name for categories.
-- NULL falls back to automatic name-based icon detection on the client.
alter table public.categories
  add column if not exists icon text;
