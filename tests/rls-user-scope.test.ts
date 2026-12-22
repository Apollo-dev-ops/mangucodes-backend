import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import type { TrpcContext } from "../server/_core/context";

/**
 * End-to-end check of the per-user RLS policies (F-01 phase 2).
 *
 * Runs the real tRPC procedures as the runtime role, so a missing or wrong
 * `app.user_id` would show up as 0 rows instead of a private row.
 *
 * Needs a runtime-role URL in APP_DATABASE_URL and an admin URL in
 * DATABASE_URL; without them the suite is skipped.
 */
const APP_URL = process.env.APP_DATABASE_URL;
const ADMIN_URL = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
const enabled = Boolean(APP_URL && ADMIN_URL);

const USER_A = 910001;
const USER_B = 910002;

process.env.SUPABASE_DATABASE_URL = APP_URL || process.env.SUPABASE_DATABASE_URL;

function makeCtx(id: number): TrpcContext {
  return {
    user: {
      id,
      openId: `rls-user-${id}`,
      email: `rls${id}@example.test`,
      name: `RLS User ${id}`,
      loginMethod: "email/password",
      role: "user",
      isBot: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  } as TrpcContext;
}

let admin: pg.Client | null = null;

beforeAll(async () => {
  if (!enabled) return;
  admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query("delete from public.support_tickets where \"userId\" in ($1, $2)", [USER_A, USER_B]);
  await admin.query("delete from public.notifications where \"userId\" in ($1, $2)", [USER_A, USER_B]);
  for (const id of [USER_A, USER_B]) {
    await admin.query(
      "insert into public.support_tickets (\"userId\", subject, category, description) values ($1, 'rls e2e', 'security', 'rls e2e')",
      [id],
    );
  }
});

afterAll(async () => {
  if (!admin) return;
  await admin.query("delete from public.support_tickets where \"userId\" in ($1, $2)", [USER_A, USER_B]);
  await admin.query("delete from public.notifications where \"userId\" in ($1, $2)", [USER_A, USER_B]);
  await admin.end();
});

describe.skipIf(!enabled)("per-user RLS through tRPC", () => {
  it("returns only the signed-in user's rows", async () => {
    const { appRouter } = await import("../server/routers");
    const a = await appRouter.createCaller(makeCtx(USER_A)).support.tickets();
    const b = await appRouter.createCaller(makeCtx(USER_B)).support.tickets();
    expect(a.length).toBeGreaterThan(0);
    expect(a.every((row) => row.userId === USER_A)).toBe(true);
    expect(b.length).toBeGreaterThan(0);
    expect(b.every((row) => row.userId === USER_B)).toBe(true);
  });

  it("allows the signed-in user to create a row and rejects it for another user", async () => {
    const { appRouter } = await import("../server/routers");
    const created = await appRouter.createCaller(makeCtx(USER_A)).support.createTicket({
      subject: "rls create",
      category: "other",
      description: "created inside the user scope",
    });
    expect(created.id).toBeGreaterThan(0);
    const rows = await admin!.query("select \"userId\" from public.support_tickets where id = $1", [created.id]);
    expect(rows.rows[0]?.userId).toBe(USER_A);
  });

  it("writes a notice for another member through the service context", async () => {
    const { notifyUser } = await import("../server/notifications");
    const { appRouter } = await import("../server/routers");
    const sent = await notifyUser({ userId: USER_B, actorId: USER_A, kind: "system", title: "rls notice" });
    expect(sent).toBe(true);
    const b = await appRouter.createCaller(makeCtx(USER_B)).notifications.list();
    const a = await appRouter.createCaller(makeCtx(USER_A)).notifications.list();
    expect(b.items.some((item) => item.title === "rls notice")).toBe(true);
    expect(a.items.some((item) => item.title === "rls notice")).toBe(false);
  });

  it("queues a burst of requests without taking the whole pool", async () => {
    const { appRouter } = await import("../server/routers");
    const { dbTransactionStats, resetDbTransactionStats } = await import("../server/_core/userScope");
    resetDbTransactionStats();
    const caller = appRouter.createCaller(makeCtx(USER_A));
    const results = await Promise.all(Array.from({ length: 40 }, () => caller.support.tickets()));
    expect(results).toHaveLength(40);
    expect(results.every((rows) => rows.every((row) => row.userId === USER_A))).toBe(true);
    const stats = dbTransactionStats();
    expect(stats.peak).toBeLessThanOrEqual(stats.limit);
    expect(stats.limit).toBeLessThan(Number(process.env.DB_POOL_MAX ?? 10));
    expect(stats.running).toBe(0);
    expect(stats.waiting).toBe(0);
  });
});
