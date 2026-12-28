-- Row security policies for tables created after 0012.
--
-- The least-privilege runtime role `mangucodes_app` can only read a table
-- when a policy allows it. Migration 0012 added `app_access` to every table
-- that existed at the time, but tables added by later migrations (xp ledger,
-- achievements, quests, seasons, rewards, live rooms experience, workspaces,
-- idempotency keys) never received a policy. RLS was switched on for them, so
-- the runtime role read 0 rows.
--
-- This migration only adds the missing policies. It is additive, touches no
-- stored row, and can run again safely: a table that already has any policy
-- is left alone.

do $$
declare
  target record;
begin
  for target in
    select * from (values
      -- One row per user: the user owns the row.
      ('live_room_members', 'owner'),
      ('member_achievements', 'owner'),
      ('member_quest_progress', 'owner'),
      ('member_streaks', 'owner'),
      ('reward_unlocks', 'owner'),
      ('seasonal_progress', 'owner'),
      ('streak_days', 'owner'),
      ('xp_ledger', 'owner'),
      -- Shared state that the server writes for everyone.
      ('achievement_definitions', 'app'),
      ('idempotency_keys', 'app'),
      ('live_room_files', 'app'),
      ('live_room_notes', 'app'),
      ('quests', 'app'),
      ('seasons', 'app'),
      ('workspaces', 'app'),
      ('xp_rules', 'app')
    ) as t(tablename, kind)
  loop
    continue when not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = target.tablename and c.relkind = 'r'
    );

    continue when exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = target.tablename
    );

    execute format('alter table public.%I enable row level security', target.tablename);

    if target.kind = 'owner' then
      execute format(
        'create policy owner_access on public.%I for all to mangucodes_app '
        'using (("userId" = public.current_user_id()) or public.is_service_request()) '
        'with check (("userId" = public.current_user_id()) or public.is_service_request())',
        target.tablename
      );
    else
      execute format(
        'create policy app_access on public.%I for all to mangucodes_app using (true) with check (true)',
        target.tablename
      );
    end if;
  end loop;
end $$;

-- Rollback:
-- drop policy if exists owner_access on live_room_members;
-- drop policy if exists owner_access on member_achievements;
-- drop policy if exists owner_access on member_quest_progress;
-- drop policy if exists owner_access on member_streaks;
-- drop policy if exists owner_access on reward_unlocks;
-- drop policy if exists owner_access on seasonal_progress;
-- drop policy if exists owner_access on streak_days;
-- drop policy if exists owner_access on xp_ledger;
-- drop policy if exists app_access on achievement_definitions;
-- drop policy if exists app_access on idempotency_keys;
-- drop policy if exists app_access on live_room_files;
-- drop policy if exists app_access on live_room_notes;
-- drop policy if exists app_access on quests;
-- drop policy if exists app_access on seasons;
-- drop policy if exists app_access on workspaces;
-- drop policy if exists app_access on xp_rules;