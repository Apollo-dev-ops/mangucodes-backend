-- Miko long-term memory.
-- A memory is one short fact the user saved on purpose. It is separate from
-- chat history: deleting a conversation never deletes a memory, and deleting a
-- memory never deletes a conversation. The user can turn memory off and remove
-- any memory at any time. This migration is additive only.

create table if not exists miko_memories (
  id serial primary key,
  "userId" integer not null,
  content varchar(500) not null,
  "createdAt" timestamp not null default now(),
  "updatedAt" timestamp not null default now()
);

create index if not exists miko_memories_user_idx
  on miko_memories ("userId", "createdAt");

create table if not exists miko_preferences (
  "userId" integer primary key,
  "memoryEnabled" boolean not null default true,
  "updatedAt" timestamp not null default now()
);

-- The attachments table stores the target type in a text column with no check
-- constraint. Miko chat files use the value 'miko'; no column change is needed.

-- Row level security. Supabase turns RLS on for every new table, so a policy
-- is required or the runtime role reads and writes nothing.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'miko_memories' and policyname = 'owner_access'
  ) then
    create policy owner_access on public.miko_memories for all to mangucodes_app
      using (("userId" = public.current_user_id()) or public.is_service_request())
      with check (("userId" = public.current_user_id()) or public.is_service_request());
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'miko_preferences' and policyname = 'owner_access'
  ) then
    create policy owner_access on public.miko_preferences for all to mangucodes_app
      using (("userId" = public.current_user_id()) or public.is_service_request())
      with check (("userId" = public.current_user_id()) or public.is_service_request());
  end if;
end $$;

grant usage, select on sequence miko_memories_id_seq to mangucodes_app;

-- Rollback:
-- drop policy if exists owner_access on miko_preferences;
-- drop policy if exists owner_access on miko_memories;
-- drop table if exists miko_preferences;
-- drop table if exists miko_memories;
