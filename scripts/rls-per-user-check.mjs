/**
 * Prove the per-user RLS policies (F-01 phase 2).
 *
 * Runs as the runtime role and checks, inside one rolled-back transaction:
 *   1. no user context          -> owner tables read 0 rows
 *   2. own user context         -> own rows are visible
 *   3. another user's rows      -> not visible
 *   4. insert for another user  -> rejected by WITH CHECK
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
    [
      [
        "offline_entitlements",
        "library_shelf",
        "legal_acceptances",
        "flashcard_reviews",
        "support_tickets",
        "commons_saved_items",
        "commons_saved_collections",
      ],
    ],
  );
  const owners = policies.rows.filter((row) => row.policyname === "owner_access").map((row) => row.tablename).sort();
  const stillApp = policies.rows.filter((row) => row.policyname === "app_access").map((row) => row.tablename);
  check(
    "all seven owner tables have only owner_access",
    owners.length === 7 && stillApp.length === 0,
    `owner=${owners.join(",")} app=${stillApp.join(",")}`,
  );

  // No context: fail closed.
  const noContext = await client.query("select count(*)::int as c from public.support_tickets");
  check("no user context reads no rows", noContext.rows[0].c === 0, `count=${noContext.rows[0].c}`);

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

  console.log(failures === 0 ? "per-user RLS check passed" : `${failures} check(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (error) {
  console.error(`per-user RLS check failed to run: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 2;
} finally {
  await client.end().catch(() => {});
}
