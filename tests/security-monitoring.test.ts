import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { getSecurityMonitoringSummary } from "../server/_core/securityMonitoring";
import { recordAuditEvent } from "../server/_core/auditLog";

let admin: { db: AdminDb; pool: any };

beforeAll(async () => {
  admin = makeAdminDb();
});

afterAll(async () => {
  try {
    await admin.db.execute(sql`DELETE FROM security_audit_log WHERE "eventType" LIKE 'test.monitoring.%'`);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "42501") throw e;
  }
  await admin.pool.end();
});

describe("security monitoring summary", () => {
  it("aggregates events in the window", async () => {
    await admin.db.execute(sql`
      INSERT INTO security_audit_log ("eventType", outcome, "createdAt")
      VALUES ('test.monitoring.denied', 'denied', now())
    `);
    await recordAuditEvent({ eventType: "test.monitoring.ok", outcome: "success" });

    const summary = await getSecurityMonitoringSummary(60);
    expect(summary.totalEvents).toBeGreaterThanOrEqual(2);
    expect(summary.deniedCount).toBeGreaterThanOrEqual(1);
    expect(summary.byEventType.some((e) => e.eventType === "test.monitoring.denied")).toBe(true);
    expect(summary.recentDenied.length).toBeGreaterThanOrEqual(1);
  });
});
