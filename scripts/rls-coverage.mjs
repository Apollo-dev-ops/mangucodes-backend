/**
 * Report RLS coverage for the runtime role (F-01).
 *
 * Usage:
 *   DB_URL=postgresql://... node scripts/rls-coverage.mjs
 *   DB_URL=... node scripts/rls-coverage.mjs --role mangucodes_app
 *
 * Exit codes:
 *   0  every public table has RLS enabled and a policy for the role
 *   1  at least one public table is not covered
 *   2  the database is unreachable
 */
import pg from "pg";

const url = process.env.DB_URL || process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("DB_URL (or SUPABASE_DATABASE_URL / DATABASE_URL) is not set");
  process.exit(2);
}

const roleFlag = process.argv.indexOf("--role");
const role = roleFlag > -1 ? process.argv[roleFlag + 1] : "mangucodes_app";

const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 15_000 });

try {
  const client = await pool.connect();
  const tables = await client.query(
    `select c.relname,
            c.relrowsecurity as rls,
            coalesce((
              select count(*) from pg_policy p where p.polrelid = c.oid
            ), 0)::int as policies,
            coalesce((
              select count(*) from pg_policy p
              where p.polrelid = c.oid
                and (
                  0 = any(p.polroles)
                  or exists (select 1 from pg_roles r where r.rolname = $1 and r.oid = any(p.polroles))
                )
            ), 0)::int as role_policies
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where c.relkind = 'r' and n.nspname = 'public'
     order by c.relname`,
    [role],
  );

  const rows = tables.rows;
  const roleMissing = await client.query("select 1 from pg_roles where rolname = $1", [role]);
  if (roleMissing.rowCount === 0) {
    console.error(`role ${role} does not exist; run drizzle/migrations/0012_rls_app_role_policies.sql`);
    client.release();
    process.exit(1);
  }

  const uncovered = rows.filter((row) => !row.rls || row.role_policies === 0);
  const bypass = await client.query(
    "select rolbypassrls, rolsuper from pg_roles where rolname = $1",
    [role],
  );
  const { rolbypassrls, rolsuper } = bypass.rows[0];

  console.log(`role: ${role} (bypassrls=${rolbypassrls}, superuser=${rolsuper})`);

  // A role that bypasses RLS makes every policy below meaningless, so this is
  // a hard failure, not a warning.
  if (rolbypassrls || rolsuper) {
    console.error(`role ${role} bypasses RLS (bypassrls=${rolbypassrls}, superuser=${rolsuper}); policies do not apply`);
    client.release();
    process.exit(1);
  }

  console.log(`public tables: ${rows.length}`);
  console.log(`tables with RLS off: ${rows.filter((row) => !row.rls).length}`);
  console.log(`tables with no policy for ${role}: ${rows.filter((row) => row.role_policies === 0).length}`);
  console.log(`tables with no policy at all: ${rows.filter((row) => row.policies === 0).length}`);

  if (uncovered.length) {
    console.error(`uncovered: ${uncovered.map((row) => row.relname).join(", ")}`);
    client.release();
    process.exit(1);
  }

  console.log("coverage complete");
  client.release();
} catch (error) {
  console.error(`RLS coverage check failed: ${error instanceof Error ? error.message : error}`);
  process.exit(2);
} finally {
  await pool.end();
}
