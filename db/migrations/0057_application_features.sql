-- =============================================================================
-- Migration 0057: Application feature flags
--
-- Creates the application_features table used to enable/disable app features
-- (e.g. export / import) without a code deploy. Both features are enabled by
-- default. Frontend/backend toggle enforcement is not implemented yet.
-- =============================================================================

create table if not exists public.application_features (
  id           serial primary key,
  feature_key  varchar(100) not null unique,
  feature_name varchar(150) not null,
  description  varchar(500),
  is_enabled   boolean not null default true,
  created_at   timestamptz not null default now(),
  modified_at  timestamptz
);

insert into public.application_features (feature_key, feature_name, description, is_enabled)
values
  ('IMPORT',  'Import',  'Enables data import functionality.',  true),
  ('EXPORT',  'Export',  'Enables data export functionality.',  true)
on conflict (feature_key) do nothing;

alter table public.application_features enable row level security;

create policy "authenticated users can view application features"
  on public.application_features
  for select
  to authenticated
  using (true);
