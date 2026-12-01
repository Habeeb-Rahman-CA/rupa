-- =============================================================================
-- Migration 0029: AI Financial Assistant conversations
--
-- Components:
--   * ai_conversations — one row per chat thread.
--       owner_id  the user who owns the thread (RLS-scoped, cascade delete).
--       title     shown in the conversation list; seeded from the first
--                 message by the client (default 'New conversation').
--   * ai_messages — the ordered messages inside a thread.
--       role      'user' | 'assistant' | 'system'.
--       content   plain text (chat) — the assistant never stores raw
--                 transactions here, only whatever the model replied.
--
-- Privacy notes:
--   * Both tables are owner-only via RLS (auth.uid() = owner_id), matching
--     every other user-data table in this app.
--   * Deleting a user (or signing the cascade out of auth.users) removes the
--     whole conversation history with it.
--   * Only aggregated snapshots are ever sent to the AI provider — these rows
--     are the app's own conversation log, not provider payloads.
--
-- Ordering:
--   * conversations are listed by updated_at desc (newest thread first); the
--     client bumps updated_at whenever a message is written.
--   * messages are read by created_at asc; id breaks ties so a burst of
--     messages written in the same millisecond keeps a stable order.
-- =============================================================================

-- --------------------------- ai_conversations -------------------------------

create table if not exists public.ai_conversations (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  title       text not null default 'New conversation',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists ai_conversations_owner_updated_idx
  on public.ai_conversations (owner_id, updated_at desc);

alter table public.ai_conversations enable row level security;

drop policy if exists ai_conversations_owner_all on public.ai_conversations;
create policy ai_conversations_owner_all on public.ai_conversations
  for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- ------------------------------ ai_messages ---------------------------------

create table if not exists public.ai_messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null
                     references public.ai_conversations(id) on delete cascade,
  owner_id         uuid not null references auth.users(id) on delete cascade,
  role             text not null check (role in ('user', 'assistant', 'system')),
  content          text not null default '',
  created_at       timestamptz not null default now()
);

create index if not exists ai_messages_conversation_created_idx
  on public.ai_messages (conversation_id, created_at, id);

create index if not exists ai_messages_owner_created_idx
  on public.ai_messages (owner_id, created_at desc);

alter table public.ai_messages enable row level security;

drop policy if exists ai_messages_owner_all on public.ai_messages;
create policy ai_messages_owner_all on public.ai_messages
  for all
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
