/**
 * R-18: read-only production verification of migration 0014.
 *
 * 0014 creates `current_user_id()` and `is_service_request()` and replaces the
 * role-wide `app_access` policy with an `owner_access` policy on the private
 * tables. The checks below read the catalog only. They never write.
 *
 * Usage:
 *   DB_URL=postgresql://... node scripts/verify-migration-0014.mjs
 *
 * Exit codes:
 *   0  every 0014 marker is present (migration applied)
 *   1  a marker is missing (migration not applied, or partially applied)
 *   2  the database is unreachable
 */
import pg from "pg";

const url = process.env.DB_URL || process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("DB_URL (or SUPABASE_DATABASE_URL / DATABASE_URL) is not set");
  process.exit(2);
}

/** Every table 0014 names. Each must gain owner_access and lose app_access. */
const TABLES = [
  "auth_sessions",
  "notifications",
  "commons_notification_prefs",
  "enrollments",
  "course_enrollments",
  "lesson_progress",
  "practice_submissions",
  "contest_registrations",
  "event_registrations",
  "kahoot_registrations",
  "post_votes",
  "commons_poll_votes",
  "social_follows",
  "commons_user_blocks",
  "commons_thread_followers",
  "commons_typing_indicators",
  "github_connections",
  "github_oauth_states",
  "discord_connections",
  "discord_oauth_states",
  "attachments",
  "reports",
  "commons_moderation_reports",
  "commons_moderation_actions",
  "offline_entitlements",
  "library_shelf",
  "legal_acceptances",
  "flashcard_reviews",
  "support_tickets",
  "commons_saved_items",
  "commons_saved_collections",
];

const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 15_000 });
let failures = 0;
// Read only: every statement below is a SELECT against the catalog.
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
};

try {
  const client = await pool.connect();
  const meta = await client.query("select current_database() as db, version() as version");
  console.log(`database: ${meta.rows[0].db}`);
  console.log(`server: ${meta.rows[0].version.split(" ").slice(0, 2).join(" ")}`);

  // 1. The two helper functions 0014 creates.
  for (const fn of ["current_user_id", "is_service_request"]) {
    const res = await client.query(
      `select p.prosecdef, pg_get_function_result(p.oid) as result
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = $1`,
      [fn],
    );
    check(res.rowCount > 0, `function public.${fn}()`);
    if (res.rowCount > 0) console.log(`     returns ${res.rows[0].result}`);
  }

  // 2. The runtime role keeps EXECUTE on neither function through PUBLIC.
  const publicExec = await client.query(
    `select p.proname
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('current_user_id','is_service_request')
        and has_function_privilege('public', p.oid, 'EXECUTE')`,
  );
  check(publicExec.rowCount === 0, "PUBLIC has no EXECUTE on the 0014 helpers", `found ${publicExec.rowCount}`);

  // 3. owner_access replaces app_access on the sampled private tables.
  const policies = await client.query(
    `select tablename, policyname, cmd, qual is not null as has_using
       from pg_policies
      where schemaname = 'public' and tablename = any($1)
      order by tablename, policyname`,
    [TABLES],
  );
  for (const table of TABLES) {
    const rows = policies.rows.filter((row) => row.tablename === table);
    const owner = rows.find((row) => row.policyname === "owner_access");
    const app = rows.find((row) => row.policyname === "app_access");
    check(Boolean(owner), `${table} has owner_access`, rows.map((r) => r.policyname).join(",") || "no policies");
    check(!app, `${table} no longer has app_access`);
  }

  // 4. The whole 0014 set is present, not just a sample.
  check(
    policies.rows.filter((row) => row.policyname === "owner_access").length === TABLES.length,
    `all ${TABLES.length} tables have owner_access`,
    `found ${policies.rows.filter((row) => row.policyname === "owner_access").length}`,
  );

  client.release();
  console.log(failures === 0 ? "MIGRATION 0014: APPLIED" : `MIGRATION 0014: ${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  console.error(`verification failed: ${error instanceof Error ? error.message : error}`);
  process.exit(2);
} finally {
  await pool.end();
}
