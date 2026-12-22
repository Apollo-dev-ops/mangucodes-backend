import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

/**
 * R-16: security_audit_log must be append-only for the runtime role.
 *
 * The tRPC suite connects with the owner URL (it seeds and cleans fixtures), so
 * this file opens its own connection with APP_DATABASE_URL, the restricted
 * runtime role, and proves the privilege boundary from the role's own view.
 */
const url = process.env.APP_DATABASE_URL;

const ssl = url && /127\.0\.0\.1|localhost/.test(url) ? false : { rejectUnauthorized: false };

describe.skipIf(!url)("R-16 audit log is append-only for the runtime role", () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url, ssl, connectionTimeoutMillis: 15_000 });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end().catch(() => {});
  });

  it("connects as a role that does not bypass RLS and does not own the table", async () => {
    const role = await client.query(
      "select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user",
    );
    const me = role.rows[0];
    expect(me.rolsuper).toBe(false);
    expect(me.rolbypassrls).toBe(false);

    const owner = await client.query(
      `select r.rolname
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_roles r on r.oid = c.relowner
        where n.nspname = 'public' and c.relname = 'security_audit_log'`,
    );
    expect(owner.rows.length).toBe(1);
    expect(owner.rows[0].rolname).not.toBe(me.name);
  });

  it("holds SELECT and INSERT only", async () => {
    const result = await client.query(
      `select
         has_table_privilege(current_user, 'public.security_audit_log', 'SELECT')     as select,
         has_table_privilege(current_user, 'public.security_audit_log', 'INSERT')     as insert,
         has_table_privilege(current_user, 'public.security_audit_log', 'UPDATE')     as update,
         has_table_privilege(current_user, 'public.security_audit_log', 'DELETE')     as delete,
         has_table_privilege(current_user, 'public.security_audit_log', 'TRUNCATE')   as truncate,
         has_table_privilege(current_user, 'public.security_audit_log', 'REFERENCES') as references,
         has_table_privilege(current_user, 'public.security_audit_log', 'TRIGGER')    as trigger`,
    );
    const p = result.rows[0];
    expect(p).toMatchObject({
      select: true,
      insert: true,
      update: false,
      delete: false,
      truncate: false,
      references: false,
      trigger: false,
    });

    const publicGrants = await client.query(
      `select privilege_type from information_schema.role_table_grants
        where table_schema = 'public' and table_name = 'security_audit_log'
          and grantee = 'PUBLIC'`,
    );
    expect(publicGrants.rows).toEqual([]);
  });

  it("has read and append policies only", async () => {
    const policies = await client.query(
      `select policyname, cmd from pg_policies
        where schemaname = 'public' and tablename = 'security_audit_log'`,
    );
    const byName = Object.fromEntries(policies.rows.map((row: any) => [row.policyname, row.cmd]));
    expect(byName.audit_read).toBe("SELECT");
    expect(byName.audit_append).toBe("INSERT");
    expect(byName.app_access).toBeUndefined();
    expect(Object.values(byName)).not.toContain("UPDATE");
    expect(Object.values(byName)).not.toContain("DELETE");
    expect(Object.values(byName)).not.toContain("ALL");
  });

  it("accepts an insert but rejects update, delete and truncate", async () => {
    await client.query("begin");
    try {
      const inserted = await client.query(
        `insert into security_audit_log ("eventType", outcome, metadata)
         values ('test.immutability', 'success', '{"phase":"phase0.1"}'::jsonb)
         returning id`,
      );
      expect(inserted.rowCount).toBe(1);
      const id = inserted.rows[0].id;

      const readBack = await client.query("select metadata from security_audit_log where id = $1", [id]);
      expect(readBack.rowCount).toBe(1);
      expect(readBack.rows[0].metadata).toEqual({ phase: "phase0.1" });

      // A refused statement aborts the transaction, so each attempt runs in its
      // own savepoint.
      const attempt = async (savepoint: string, statement: string, params: unknown[] = []) => {
        await client.query(`savepoint ${savepoint}`);
        try {
          await client.query(statement, params);
          return null;
        } catch (error) {
          await client.query(`rollback to savepoint ${savepoint}`);
          return error as { code?: string };
        }
      };

      expect(await attempt("try_update", "update security_audit_log set outcome = 'failure' where id = $1", [id]))
        .toMatchObject({ code: "42501" });
      expect(await attempt("try_delete", "delete from security_audit_log where id = $1", [id]))
        .toMatchObject({ code: "42501" });
      expect(await attempt("try_truncate", "truncate table security_audit_log"))
        .toMatchObject({ code: "42501" });
    } finally {
      await client.query("rollback");
    }
  });
});

if (!url) {
  // Do not hide this: the check is skipped, and CI must set APP_DATABASE_URL.
  console.warn("[audit-log-immutability] APP_DATABASE_URL is not set; the R-16 runtime-role checks did not run");
}
