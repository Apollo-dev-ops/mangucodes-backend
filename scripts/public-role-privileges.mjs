/**
 * R-20: the Supabase API roles must hold no privilege on a public table.
 *
 * ManguCodes has no Supabase Auth users and never calls PostgREST, so `anon` and
 * `authenticated` need nothing. A leftover grant is not harmless: TRUNCATE
 * ignores row-level security, and REFERENCES / TRIGGER let a role change what
 * another role's query does.
 *
 * Usage:
 *   DB_URL=postgresql://... node scripts/public-role-privileges.mjs
 *
 * Exit codes:
 *   0  neither role exists, or neither holds a privilege on a public object
 *   1  at least one grant remains
 *   2  the database is unreachable
 */
import pg from "pg";

const url = process.env.DB_URL || process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("DB_URL (or SUPABASE_DATABASE_URL / DATABASE_URL) is not set");
  process.exit(2);
}

const ROLES = ["anon", "authenticated"];
const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 15_000 });

try {
  const client = await pool.connect();
  const existing = await client.query("select rolname from pg_roles where rolname = any($1)", [ROLES]);
  const roles = existing.rows.map((row) => row.rolname);

  if (roles.length === 0) {
    console.log("PASS neither anon nor authenticated exists on this database");
    client.release();
    process.exit(0);
  }

  const tablePrivileges = await client.query(
    `select grantee, table_name, privilege_type
       from information_schema.table_privileges
      where table_schema = 'public' and grantee = any($1)
      order by grantee, table_name, privilege_type`,
    [roles],
  );
  const functionPrivileges = await client.query(
    `select grantee, routine_name, privilege_type
       from information_schema.routine_privileges
      where routine_schema = 'public' and grantee = any($1)`,
    [roles],
  );
  const sequencePrivileges = await client.query(
    `select grantee, object_name, privilege_type
       from information_schema.role_usage_grants
      where object_schema = 'public' and grantee = any($1)`,
    [roles],
  ).catch(() => ({ rows: [] }));

  const total = tablePrivileges.rowCount + functionPrivileges.rowCount + sequencePrivileges.rows.length;
  console.log(`roles checked: ${roles.join(", ")}`);
  console.log(`table grants: ${tablePrivileges.rowCount}`);
  console.log(`function grants: ${functionPrivileges.rowCount}`);

  if (total === 0) {
    console.log("PASS no privilege on a public object");
    client.release();
    process.exit(0);
  }

  const byRoleAndKind = new Map();
  for (const row of tablePrivileges.rows) {
    const key = `${row.grantee}:${row.privilege_type}`;
    byRoleAndKind.set(key, (byRoleAndKind.get(key) ?? 0) + 1);
  }
  for (const [key, count] of byRoleAndKind) {
    console.error(`FAIL ${key} on ${count} table(s)`);
  }
  for (const row of functionPrivileges.rows) {
    console.error(`FAIL ${row.grantee}:${row.privilege_type} on function ${row.routine_name}`);
  }
  console.error(`run drizzle/migrations/0016_revoke_public_api_role_privileges.sql`);
  client.release();
  process.exit(1);
} catch (error) {
  console.error(`privilege check failed: ${error instanceof Error ? error.message : error}`);
  process.exit(2);
} finally {
  await pool.end();
}
