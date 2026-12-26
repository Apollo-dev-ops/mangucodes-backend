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

-- Rollback:
-- drop table if exists miko_preferences;
-- drop table if exists miko_memories;
