import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { cleanupExpiredData } from "../server/_core/retentionPolicy";

let admin: { db: AdminDb; pool: any };
const userIds: number[] = [];

beforeAll(async () => {
  admin = makeAdminDb();
});

afterAll(async () => {
  if (userIds.length) {
    try {
      const ids = sql.join(userIds.map((id) => sql`${id}`), sql`, `);
      await admin.db.execute(sql`DELETE FROM auth_sessions WHERE "userId" IN (${ids})`);
      await admin.db.execute(sql`DELETE FROM profiles WHERE "userId" IN (${ids})`);
      await admin.db.execute(sql`DELETE FROM users WHERE id IN (${ids})`);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "42501") throw e;
    }
  }
  try {
    await admin.db.execute(sql`DELETE FROM idempotency_keys WHERE scope = 'test.retention'`);
    await admin.db.execute(sql`DELETE FROM rate_limit_counters WHERE key = 'test.retention'`);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "42501") throw e;
  }
  await admin.pool.end();
});

describe("retention policy cleanup", () => {
  it("removes expired rows", async () => {
    // expired idempotency key
    await admin.db.execute(sql`
      INSERT INTO idempotency_keys (key, scope, "requestHash", status, "expiresAt")
      VALUES ('k1', 'test.retention', 'h', 'done', now() - interval '2 days')
      ON CONFLICT (scope, key) DO NOTHING
    `);
    // stale rate counter
    await admin.db.execute(sql`
      INSERT INTO rate_limit_counters (key, "windowStart", count)
      VALUES ('test.retention', now() - interval '2 days', 1)
      ON CONFLICT (key, "windowStart") DO NOTHING
    `);
    // expired session
    const u = await admin.db.execute(sql`
      INSERT INTO users ("openId", name, email, "loginMethod", "emailVerified", role)
      VALUES (${`test-ret-${Date.now()}`}, 'ret', ${`ret-${Date.now()}@example.com`}, 'email/password', true, 'user')
      RETURNING id
    `);
    const uid = Number((u.rows[0] as any).id);
    userIds.push(uid);
    await admin.db.execute(sql`
      INSERT INTO auth_sessions ("userId", "tokenHash", "expiresAt")
      VALUES (${uid}, ${`th-${Date.now()}`}, now() - interval '40 days')
    `);

    const result = await cleanupExpiredData();
    expect(result.idempotencyKeys).toBeGreaterThanOrEqual(1);
    expect(result.rateLimitCounters).toBeGreaterThanOrEqual(1);
    expect(result.sessions).toBeGreaterThanOrEqual(1);
  });
});
