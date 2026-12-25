/**
 * Prove security_audit_log is append-only for the runtime role (R-16).
 *
 * Runs as the runtime role and checks:
 *   1. the connected role is not superuser and not BYPASSRLS
 *   2. the role does not own security_audit_log
 *   3. table privileges are exactly SELECT + INSERT (no UPDATE, DELETE,
 *      TRUNCATE, REFERENCES, TRIGGER), and PUBLIC holds none
 *   4. policies: audit_read (SELECT) and audit_append (INSERT), no app_access,
 *      and no UPDATE or DELETE policy
 *   5. INSERT succeeds, while UPDATE, DELETE and TRUNCATE fail with 42501
 *      (insufficient_privilege), all inside a rolled-back transaction
 *
 * Usage:
 *   APP_DATABASE_URL=postgresql://mangucodes_app:...@host/db \
 *   node scripts/audit-log-immutability.mjs
 *
 * Exit codes: 0 pass, 1 a check failed, 2 the database is unreachable, the
 * runtime role is missing, or APP_DATABASE_URL is not set.
 */
import pg from "pg";

const url = process.env.APP_DATABASE_URL;
if (!url) {
  console.error("APP_DATABASE_URL is not set; this check must run as the runtime role");
  process.exit(2);
}

const ssl = /127\.0\.0\.1|localhost/.test(url) ? false : { rejectUnauthorized: false };
const client = new pg.Client({ connectionString: url, ssl, connectionTimeoutMillis: 15_000 });

const TABLE = "public.security_audit_log";

let failures = 0;
function check(name, ok, detail = "") {
  if (ok) {
    console.log(`PASS  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name}${detail ? ` (${detail})` : ""}`);
  }
}

function isDenied(error) {
  return error?.code === "42501";
}

try {
  await client.connect();

  const role = await client.query(
    "select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user",
  );
  const me = role.rows[0] ?? {};
  check(
    "runtime role is not superuser and does not bypass RLS",
    me.rolsuper === false && me.rolbypassrls === false,
    JSON.stringify(me),
  );

  const owner = await client.query(
    `select r.rolname
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_roles r on r.oid = c.relowner
      where n.nspname = 'public' and c.relname = 'security_audit_log'`,
  );
  const ownerName = owner.rows[0]?.rolname ?? null;
  check(
    "runtime role does not own the audit table",
    ownerName !== null && ownerName !== me.name,
    `owner=${ownerName}`,
  );

  const privileges = await client.query(
    `select
       has_table_privilege(current_user, $1, 'SELECT')     as can_select,
       has_table_privilege(current_user, $1, 'INSERT')     as can_insert,
       has_table_privilege(current_user, $1, 'UPDATE')     as can_update,
       has_table_privilege(current_user, $1, 'DELETE')     as can_delete,
       has_table_privilege(current_user, $1, 'TRUNCATE')   as can_truncate,
       has_table_privilege(current_user, $1, 'REFERENCES') as can_references,
       has_table_privilege(current_user, $1, 'TRIGGER')    as can_trigger`,
    [TABLE],
  );
  const p = privileges.rows[0];
  check("runtime role can SELECT the audit log", p.can_select === true);
  check("runtime role can INSERT into the audit log", p.can_insert === true);
  for (const key of ["can_update", "can_delete", "can_truncate", "can_references", "can_trigger"]) {
    check(`runtime role cannot ${key.replace("can_", "").toUpperCase()}`, p[key] === false, `${key}=${p[key]}`);
  }

  const publicGrants = await client.query(
    `select grantee, privilege_type
       from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'security_audit_log'
        and grantee = 'PUBLIC'`,
  );
  check("PUBLIC holds no privilege on the audit log", publicGrants.rowCount === 0);

  const policies = await client.query(
    `select policyname, cmd from pg_policies
      where schemaname = 'public' and tablename = 'security_audit_log'
      order by policyname`,
  );
  const names = policies.rows.map((row) => row.policyname);
  const commands = policies.rows.map((row) => row.cmd);
  check("audit_read (SELECT) and audit_append (INSERT) policies exist", names.includes("audit_read") && names.includes("audit_append"), names.join(","));
  check("no app_access policy remains on the audit log", !names.includes("app_access"), names.join(","));
  check("no UPDATE or DELETE policy exists on the audit log", !commands.includes("UPDATE") && !commands.includes("DELETE") && !commands.includes("ALL"), commands.join(","));

  // Behaviour: the runtime role can append, and cannot change or remove rows.
  await client.query("begin");
  try {
    const inserted = await client.query(
      `insert into security_audit_log ("eventType", outcome, metadata)
       values ('test.immutability', 'success', '{"phase":"phase0.1"}'::jsonb)
       returning id`,
    );
    check("INSERT of an audit event succeeds", inserted.rowCount === 1);
    const id = inserted.rows[0].id;

    const readable = await client.query("select count(*)::int as c from security_audit_log where id = $1", [id]);
    check("the inserted row is readable", readable.rows[0].c === 1, `count=${readable.rows[0].c}`);

    let updateError = null;
    let deleteError = null;
    let truncateError = null;
    // Each refused statement aborts the transaction, so wrap every attempt in
    // its own savepoint and step back to it before the next attempt.
    const attempt = async (savepoint, sqlText, params = []) => {
      await client.query(`savepoint ${savepoint}`);
      try {
        await client.query(sqlText, params);
        return null;
      } catch (error) {
        await client.query(`rollback to savepoint ${savepoint}`);
        return error;
      }
    };
    updateError = await attempt("try_update", "update security_audit_log set outcome = 'failure' where id = $1", [id]);
    deleteError = await attempt("try_delete", "delete from security_audit_log where id = $1", [id]);
    truncateError = await attempt("try_truncate", "truncate table security_audit_log");

    check("UPDATE of an audit row is denied", isDenied(updateError), updateError ? updateError.code : "update succeeded");
    check("DELETE of an audit row is denied", isDenied(deleteError), deleteError ? deleteError.code : "delete succeeded");
    check("TRUNCATE of the audit table is denied", isDenied(truncateError), truncateError ? truncateError.code : "truncate succeeded");
  } finally {
    await client.query("rollback");
  }

  console.log(failures === 0 ? "audit log immutability check passed" : `${failures} check(s) failed`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (error) {
  console.error(`audit log immutability check failed to run: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 2;
} finally {
  await client.end().catch(() => {});
}
