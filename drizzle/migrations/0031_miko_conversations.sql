-- Miko conversation store.
-- Each conversation belongs to exactly one user. Messages cascade on delete.
-- This migration is additive only: it creates new tables and touches no
-- existing table or stored row.

create table if not exists miko_conversations (
  id serial primary key,
  "userId" integer not null,
  title varchar(120) not null default 'New chat',
  "pinned" boolean not null default false,
  "archivedAt" timestamp,
  "lastMessageAt" timestamp not null default now(),
  "createdAt" timestamp not null default now(),
  "updatedAt" timestamp not null default now()
);

create index if not exists miko_conversations_user_idx
  on miko_conversations ("userId", "lastMessageAt");

create table if not exists miko_messages (
  id serial primary key,
  "conversationId" integer not null
    references miko_conversations (id) on delete cascade,
  role text not null,
  content text not null,
  model varchar(120),
  activity jsonb,
  usage jsonb,
  error text,
  "createdAt" timestamp not null default now(),
  constraint miko_messages_role_check check (role in ('user', 'assistant'))
);

create index if not exists miko_messages_conversation_idx
  on miko_messages ("conversationId", "id");

-- Row level security. Supabase turns RLS on for every new table, so a policy
-- is required or the runtime role reads and writes nothing.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'miko_conversations' and policyname = 'owner_access'
  ) then
    create policy owner_access on public.miko_conversations for all to mangucodes_app
      using (("userId" = public.current_user_id()) or public.is_service_request())
      with check (("userId" = public.current_user_id()) or public.is_service_request());
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'miko_messages' and policyname = 'owner_access'
  ) then
    create policy owner_access on public.miko_messages for all to mangucodes_app
      using (
        exists (
          select 1 from public.miko_conversations c
          where c.id = miko_messages."conversationId"
        ) or public.is_service_request()
      )
      with check (
        exists (
          select 1 from public.miko_conversations c
          where c.id = miko_messages."conversationId"
        ) or public.is_service_request()
      );
  end if;
end $$;

-- The runtime role needs the id sequences as well as the tables.
grant usage, select on sequence miko_conversations_id_seq to mangucodes_app;
grant usage, select on sequence miko_messages_id_seq to mangucodes_app;

-- Rollback:
-- drop policy if exists owner_access on miko_messages;
-- drop policy if exists owner_access on miko_conversations;
-- drop table if exists miko_messages;
-- drop table if exists miko_conversations;
