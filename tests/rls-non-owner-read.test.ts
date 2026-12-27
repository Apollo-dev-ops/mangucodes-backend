import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

/**
 * R-01: a connection that runs as the least-privilege role (`mangucodes_app`,
 * NOSUPERUSER, NOBYPASSRLS) and carries another member's `app.user_id` must
 * not be able to read a row that belongs to a different member.
 *
 * The suite needs a runtime-role URL in APP_DATABASE_URL and an admin URL in
 * DATABASE_URL / SUPABASE_DATABASE_URL; without them it is skipped.
 */
const APP_URL = process.env.APP_DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
const enabled = Boolean(APP_URL && ADMIN_URL);

const USER_A = 930001;
const USER_B = 930002;

let admin: pg.Client | null = null;
let app: pg.Client | null = null;

beforeAll(async () => {
  if (!enabled) return;
  admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query("delete from public.support_tickets where \"userId\" in ($1, $2)", [USER_A, USER_B]);
  // Seed one row owned by USER_A through the admin (BYPASSRLS) connection.
  await admin.query(
    "insert into public.support_tickets (\"userId\", subject, category, description) values ($1, 'rls non-owner read', 'security', 'private to A')",
    [USER_A],
  );

  app = new pg.Client({ connectionString: APP_URL });
  await app.connect();
});

afterAll(async () => {
  if (admin) {
    await admin.query("delete from public.support_tickets where \"userId\" in ($1, $2)", [USER_A, USER_B]).catch(() => {});
    await admin.end().catch(() => {});
  }
  if (app) await app.end().catch(() => {});
});

describe.skipIf(!enabled)("non-owner connection cannot read another user's rows", () => {
  it("connects as a non-bypass role", async () => {
    const role = await app!.query(
      "select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user",
    );
    const me = role.rows[0];
    expect(me.rolsuper).toBe(false);
    expect(me.rolbypassrls).toBe(false);
  });

  it("sees its own rows but not another member's rows", async () => {
    // Positive control: with USER_A's context the seeded row is visible.
    await app!.query("begin");
    try {
      await app!.query("select set_config('app.user_id', $1, true)", [String(USER_A)]);
      const own = await app!.query(
        "select count(*)::int as n from public.support_tickets where \"userId\" = $1",
        [USER_A],
      );
      expect(own.rows[0].n).toBe(1);

      // Switch to USER_B's context: the same row must disappear.
      await app!.query("select set_config('app.user_id', $1, true)", [String(USER_B)]);
      const other = await app!.query(
        "select count(*)::int as n from public.support_tickets where \"userId\" = $1",
        [USER_A],
      );
      expect(other.rows[0].n).toBe(0);

      // And nothing is visible at all from USER_B's point of view.
      const all = await app!.query("select count(*)::int as n from public.support_tickets");
      expect(all.rows[0].n).toBe(0);
    } finally {
      await app!.query("rollback");
    }
  });

  it("sees no rows with no user context at all", async () => {
    await app!.query("begin");
    try {
      // No set_config: current_user_id() is NULL, so the policy matches nothing.
      const res = await app!.query("select count(*)::int as n from public.support_tickets");
      expect(res.rows[0].n).toBe(0);
    } finally {
      await app!.query("rollback");
    }
  });
});
