import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

/**
 * R-01: a connection that runs as the least-privilege role (`mangucodes_app`,
 * NOSUPERUSER, NOBYPASSRLS) and carries another member's `app.user_id` must
 * not be able to read a row that belongs to a different member.
 *
 * The suite is self-contained: it needs one admin URL (DATABASE_URL or
 * SUPABASE_DATABASE_URL) and drops to the runtime role inside each transaction
 * with `SET LOCAL ROLE mangucodes_app`. It needs no runtime-role password and
 * no APP_DATABASE_URL. Without an admin URL it is skipped.
 */
const ADMIN_URL = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
const enabled = Boolean(ADMIN_URL);

const USER_A = 930001;
const USER_B = 930002;

let admin: pg.Client | null = null;

beforeAll(async () => {
  if (!enabled) return;
  admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query('delete from public.support_tickets where "userId" in ($1, $2)', [USER_A, USER_B]);
  // Seed one row owned by USER_A through the admin (BYPASSRLS) connection.
  await admin.query(
    "insert into public.support_tickets (\"userId\", subject, category, description) values ($1, 'rls non-owner read', 'security', 'private to A')",
    [USER_A],
  );
});

afterAll(async () => {
  if (!admin) return;
  await admin.query('delete from public.support_tickets where "userId" in ($1, $2)', [USER_A, USER_B]).catch(() => {});
  await admin.end().catch(() => {});
});

/**
 * Run `fn` inside a transaction as `mangucodes_app`. The membership grant and
 * the role switch are transaction local, so the admin connection returns to
 * its privileged role after the rollback.
 */
async function asAppRole<T>(fn: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = admin!;
  await db.query("begin");
  try {
    await db.query("grant mangucodes_app to current_user").catch(() => {});
    await db.query("set local role mangucodes_app");
    return await fn(db);
  } finally {
    await db.query("rollback").catch(() => {});
  }
}

describe.skipIf(!enabled)("non-owner connection cannot read another user's rows", () => {
  it("drops to a non-bypass role inside the transaction", async () => {
    await asAppRole(async (db) => {
      const role = await db.query(
        "select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user",
      );
      const me = role.rows[0];
      expect(me.name).toBe("mangucodes_app");
      expect(me.rolsuper).toBe(false);
      expect(me.rolbypassrls).toBe(false);
    });
  });

  it("sees its own rows but not another member's rows", async () => {
    await asAppRole(async (db) => {
      // Positive control: with USER_A's context the seeded row is visible.
      await db.query("select set_config('app.user_id', $1, true)", [String(USER_A)]);
      const own = await db.query(
        'select count(*)::int as n from public.support_tickets where "userId" = $1',
        [USER_A],
      );
      expect(own.rows[0].n).toBe(1);

      // Switch to USER_B's context: the same row must disappear.
      await db.query("select set_config('app.user_id', $1, true)", [String(USER_B)]);
      const other = await db.query(
        'select count(*)::int as n from public.support_tickets where "userId" = $1',
        [USER_A],
      );
      expect(other.rows[0].n).toBe(0);

      // And nothing is visible at all from USER_B's point of view.
      const all = await db.query("select count(*)::int as n from public.support_tickets");
      expect(all.rows[0].n).toBe(0);
    });
  });

  it("sees no rows with no user context at all", async () => {
    await asAppRole(async (db) => {
      // No set_config: current_user_id() is NULL, so the policy matches nothing.
      const res = await db.query("select count(*)::int as n from public.support_tickets");
      expect(res.rows[0].n).toBe(0);
    });
  });
});
