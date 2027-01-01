-- Row security policies for tables that had none.
--
-- Supabase switches row level security on for every new table. A table with
-- row security on and no policy lets the runtime role read and write nothing,
-- and a refused statement also kills the request transaction, so the next
-- query in the same request fails too.
--
-- This migration only adds the missing policies. It is additive, touches no
-- stored row, and can run again safely: a table that already has any policy is
-- left alone.

do $$
declare
  target record;
begin
  for target in
    select * from (values
      -- One row per user: the user owns the row.
      ('ai_daily_usage', 'owner'),
      ('ai_reservations', 'owner'),
      ('ai_storage_quotas', 'owner'),
      ('push_tokens', 'owner'),
      ('reminders', 'owner'),
      ('judge_appeals', 'owner'),
      -- Shared state that the server writes for everyone.
      ('ai_global_state', 'app'),
      ('ai_provider_state', 'app'),
      ('error_events', 'app'),
      ('judge_benchmark_cases', 'app'),
      ('judge_benchmark_datasets', 'app'),
      ('judge_evaluations', 'app'),
      ('judge_review_decisions', 'app'),
      ('judge_rubric_versions', 'app'),
      ('judge_shadow_results', 'app'),
      ('live_rooms', 'app'),
      ('role_audit_log', 'app'),
      ('role_definitions', 'app')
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

-- `role_assignments` has a policy for the direct database role only, so the
-- runtime role sees nothing. The server is the only client that reads it.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'role_assignments' and policyname = 'app_access'
  ) then
    create policy app_access on public.role_assignments
      for all to mangucodes_app using (true) with check (true);
  end if;
end $$;

-- Rollback:
-- drop policy if exists app_access on role_assignments;
-- drop policy if exists owner_access on ai_daily_usage;
-- drop policy if exists owner_access on ai_reservations;
-- drop policy if exists owner_access on ai_storage_quotas;
-- drop policy if exists owner_access on push_tokens;
-- drop policy if exists owner_access on reminders;
-- drop policy if exists owner_access on judge_appeals;
-- drop policy if exists app_access on ai_global_state;
-- drop policy if exists app_access on ai_provider_state;
-- drop policy if exists app_access on error_events;
-- drop policy if exists app_access on judge_benchmark_cases;
-- drop policy if exists app_access on judge_benchmark_datasets;
-- drop policy if exists app_access on judge_evaluations;
-- drop policy if exists app_access on judge_review_decisions;
-- drop policy if exists app_access on judge_rubric_versions;
-- drop policy if exists app_access on judge_shadow_results;
-- drop policy if exists app_access on live_rooms;
-- drop policy if exists app_access on role_audit_log;
-- drop policy if exists app_access on role_definitions;
