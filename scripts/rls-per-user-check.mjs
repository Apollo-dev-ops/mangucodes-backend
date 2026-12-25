/**
 * Prove the per-user and service-context RLS policies (F-01 phase 2).
 *
 * Runs as the runtime role and checks, inside rolled-back transactions:
 *   1. every converted private table has owner_access and no app_access
 *   2. no context            -> owner tables read 0 rows (fail closed)
 *   3. own user context      -> own rows are visible
 *   4. another user's rows   -> not visible
 *   5. insert for another user -> rejected by WITH CHECK
 *   6. both-side tables     -> a follow/block is visible to either side only
 *   7. service context      -> a cross-user row is reachable, and the flag
 *                              disappears again when the request ends
 *
 * Usage:
 *   APP_DATABASE_URL=postgresql://mangucodes_app:...@host/db \
 *   node scripts/rls-per-user-check.mjs
 *
 * Exit codes: 0 pass, 1 a check failed, 2 the database is unreachable or the
 * runtime role is missing.
 */
import pg from "pg";

const url = process.env.APP_DATABASE_URL || process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("APP_DATABASE_URL (or SUPABASE_DATABASE_URL / DATABASE_URL) is not set");
  process.exit(2);
}

const ssl = /127\.0\.0\.1|localhost/.test(url) ? false : { rejectUnauthorized: false };
const client = new pg.Client({ connectionString: url, ssl, connectionTimeoutMillis: 15_000 });

const OWNER = 900001;
const OTHER = 900002;

const CONVERTED = [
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

let failures = 0;
function check(name, ok, detail = "") {
  if (ok) {
    console.log(`PASS  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` (${detail})` : ""}`);
  }
}

try {
  await client.connect();

  const role = await client.query("select current_user as name, rolbypassrls, rolsuper from pg_roles where rolname = current_user");
  const me = role.rows[0];
  check("runtime role does not bypass RLS", me && me.rolbypassrls === false && me.rolsuper === false, JSON.stringify(me));

  const policies = await client.query(
    `select tablename, policyname from pg_policies
     where schemaname = 'public' and policyname in ('app_access', 'owner_access')
       and tablename = any($1::text[])
     order by tablename, policyname`,
    [CONVERTED],
  );
  const owners = policies.rows.filter((row) => row.policyname === "owner_access").map((row) => row.tablename);
  const stillApp = policies.rows.filter((row) => row.policyname === "app_access").map((row) => row.tablename);
  const missing = CONVERTED.filter((table) => !owners.includes(table));
  check(
    `all ${CONVERTED.length} private tables have owner_access and no app_access`,
    missing.length === 0 && stillApp.length === 0,
    `missing=${missing.join(",")} app=${stillApp.join(",")}`,
  );

  // A policy with only a SELECT branch would let this pass but block inserts.
  const commandKinds = await client.query(
    `select tablename, cmd from pg_policies
     where schemaname = 'public' and policyname = 'owner_access' and tablename = any($1::text[])`,
    [CONVERTED],
  );
  const notAll = commandKinds.rows.filter((row) => row.cmd !== "ALL").map((row) => `${row.tablename}:${row.cmd}`);
  check("every owner policy covers all commands", notAll.length === 0, notAll.join(","));

  // No context: fail closed.
  const noContext = await client.query("select count(*)::int as c from public.support_tickets");
  check("no user context reads no rows", noContext.rows[0].c === 0, `count=${noContext.rows[0].c}`);

  const noContextNotifications = await client.query("select count(*)::int as c from public.notifications");
  check("no context reads no notifications", noContextNotifications.rows[0].c === 0, `count=${noContextNotifications.rows[0].c}`);

  // Own context: the policy allows a row for the signed-in user.
  await client.query("begin");
  try {
    await client.query("select set_config('app.user_id', $1, true)", [String(OWNER)]);
    await client.query(
      "insert into public.support_tickets (\"userId\", subject, category, description) values ($1, 'rls check', 'security', 'rls check')",
      [OWNER],
    );
    const mine = await client.query("select count(*)::int as c from public.support_tickets");
    check("own row is visible inside user context", mine.rows[0].c === 1, `count=${mine.rows[0].c}`);

    let rejected = false;
    try {
      await client.query(
        "insert into public.support_tickets (\"userId\", subject, category, description) values ($1, 'rls check', 'security', 'rls check')",
        [OTHER],
      );
    } catch (error) {
      rejected = error.code === "42501";
    }
    check("insert for another user is rejected", rejected);
  } finally {
    await client.query("rollback");
  }

  // A different user must not see the first user's row. The row is rolled back
  // above, so insert one again inside this transaction and switch identity in a
  // savepoint after the write.
  await client.query("begin");
  try {
    await client.query("select set_config('app.user_id', $1, true)", [String(OWNER)]);
    await client.query(
      "insert into public.support_tickets (\"userId\", subject, category, description) values ($1, 'rls check', 'security', 'rls check')",
      [OWNER],
    );
    await client.query("savepoint switch_user");
    await client.query("select set_config('app.user_id', $1, true)", [String(OTHER)]);
    const other = await client.query("select count(*)::int as c from public.support_tickets");
    check("a different user reads no rows of the first user", other.rows[0].c === 0, `count=${other.rows[0].c}`);
  } finally {
    await client.query("rollback");
  }

  // A follow belongs to both sides. The owner policy names both columns, so a
  // third member cannot see it.
  await client.query("begin");
  try {
    await client.query("select set_config('app.user_id', $1, true)", [String(OWNER)]);
    await client.query(
      "insert into public.social_follows (\"followerId\", \"followingId\", status) values ($1, $2, 'accepted')",
      [OWNER, OTHER],
    );
    const asFollower = await client.query("select count(*)::int as c from public.social_follows");
    await client.query("savepoint switch_side");
    await client.query("select set_config('app.user_id', $1, true)", [String(OTHER)]);
    const asFollowed = await client.query("select count(*)::int as c from public.social_follows");
    await client.query("savepoint switch_third");
    await client.query("select set_config('app.user_id', '900003', true)");
    const asThird = await client.query("select count(*)::int as c from public.social_follows");
    check(
      "a follow is visible to both sides and hidden from a third member",
      asFollower.rows[0].c === 1 && asFollowed.rows[0].c === 1 && asThird.rows[0].c === 0,
      `follower=${asFollower.rows[0].c} followed=${asFollowed.rows[0].c} third=${asThird.rows[0].c}`,
    );
  } finally {
    await client.query("rollback");
  }

  // Service context: a notification for another member becomes reachable, and
  // the flag is cleared again before the transaction ends.
  await client.query("begin");
  try {
    await client.query("select set_config('app.user_id', $1, true)", [String(OWNER)]);
    await client.query("savepoint service_window");
    await client.query("select set_config('app.service', 'on', true)");
    await client.query(
      "insert into public.notifications (\"userId\", title, kind) values ($1, 'service check', 'system')",
      [OTHER],
    );
    const visible = await client.query("select count(*)::int as c from public.notifications where \"userId\" = $1", [OTHER]);
    await client.query("select set_config('app.service', 'off', true)");
    await client.query("release savepoint service_window");
    const afterWindow = await client.query("select count(*)::int as c from public.notifications where \"userId\" = $1", [OTHER]);
    check(
      "service context reaches another member's notice, then stops",
      visible.rows[0].c === 1 && afterWindow.rows[0].c === 0,
      `during=${visible.rows[0].c} after=${afterWindow.rows[0].c}`,
    );
  } finally {
    await client.query("rollback");
  }

  console.log(failures === 0 ? "per-user RLS check passed" : `${failures} check(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (error) {
  console.error(`per-user RLS check failed to run: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 2;
} finally {
  await client.end().catch(() => {});
}
