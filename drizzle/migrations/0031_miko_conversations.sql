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

-- Rollback:
-- drop table if exists miko_messages;
-- drop table if exists miko_conversations;
