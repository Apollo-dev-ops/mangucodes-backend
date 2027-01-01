import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { recordAdminAccess } from "../server/_core/adminAccessAudit";

let admin: { db: AdminDb; pool: any };

beforeAll(async () => {
  admin = makeAdminDb();
});

afterAll(async () => {
  try {
    await admin.db.execute(sql`DELETE FROM security_audit_log WHERE "eventType" LIKE 'admin.access.test.%'`);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "42501") throw e;
  }
  await admin.pool.end();
});

describe("administrative access auditing", () => {
  it("records an admin access event", async () => {
    await recordAdminAccess({ actorId: 42, action: "test.read", targetId: 7, metadata: { foo: "bar" } });

    const rows = await admin.db.execute(sql`
      SELECT "eventType", "actorId", "targetId", outcome, metadata
      FROM security_audit_log
      WHERE "eventType" = 'admin.access.test.read'
      ORDER BY id DESC LIMIT 1
    `);
    expect(rows.rows.length).toBe(1);
    const row = rows.rows[0] as any;
    expect(Number(row.actorId)).toBe(42);
    expect(String(row.targetId)).toBe("7");
    expect(row.outcome).toBe("success");
  });
});
