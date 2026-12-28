import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../server/db";
import { sql } from "drizzle-orm";
import { runRetention, classifyEvent } from "../server/_core/auditRetention";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;

beforeAll(async () => {
  const d = await getDb();
  if (!d) throw new Error("no db");
  db = d;
});

async function cleanup() {
  try {
    await db.execute(sql`DELETE FROM security_audit_log WHERE "eventType" LIKE 'test.retention.%'`);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "42501") return;
    throw e;
  }
  try {
    await db.execute(sql`DELETE FROM security_audit_log WHERE "eventType" = 'audit_retention.run'`);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "42501") return;
    throw e;
  }
}

afterAll(async () => {
  await cleanup();
});

describe("audit retention classifier", () => {
  it("classifies event types", () => {
    expect(classifyEvent("auth.signin")).toBe("auth");
    expect(classifyEvent("csrf.rejected")).toBe("auth");
    expect(classifyEvent("permission.denied")).toBe("auth");
    expect(classifyEvent("moderation.report_resolved")).toBe("moderation");
    expect(classifyEvent("admin.role_grant")).toBe("admin");
    expect(classifyEvent("bot.created")).toBe("admin");
    expect(classifyEvent("something.else")).toBe("other");
  });
});

describe("audit retention job", () => {
  it("dry run reports candidates and deletes nothing", async () => {
    await cleanup();
    const oldDate = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
    await db.execute(sql`
      INSERT INTO security_audit_log ("eventType", outcome, "createdAt")
      VALUES ('test.retention.old', 'success', ${oldDate})
    `);
    const url = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
    if (!url) throw new Error("no db url");
    const summary = await runRetention({ databaseUrl: url, dryRun: true, apply: false });
    const other = summary.results.find((r) => r.retentionClass === "other");
    expect(other).toBeDefined();
    expect((other?.candidates ?? 0) >= 1).toBe(true);
    expect(summary.totalDeleted).toBe(0);
    // row still present
    const rows = await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM security_audit_log WHERE "eventType" = 'test.retention.old'
    `);
    expect((rows.rows[0] as any).n).toBe(1);
  });

  it("apply deletes old rows per class and inserts an audit row", async () => {
    await cleanup();
    const oldDate = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
    const newDate = new Date();
    await db.execute(sql`
      INSERT INTO security_audit_log ("eventType", outcome, "createdAt")
      VALUES ('test.retention.old', 'success', ${oldDate})
    `);
    await db.execute(sql`
      INSERT INTO security_audit_log ("eventType", outcome, "createdAt")
      VALUES ('test.retention.new', 'success', ${newDate})
    `);
    const url = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
    if (!url) throw new Error("no db url");
    const summary = await runRetention({
      databaseUrl: url,
      apply: true,
      classes: ["other"],
      daysOverride: { other: 90 },
    });
    expect(summary.totalDeleted).toBeGreaterThanOrEqual(1);
    expect(summary.auditRowsInserted).toBe(1);
    // old row gone
    const oldRows = await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM security_audit_log WHERE "eventType" = 'test.retention.old'
    `);
    expect((oldRows.rows[0] as any).n).toBe(0);
    // new row remains
    const newRows = await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM security_audit_log WHERE "eventType" = 'test.retention.new'
    `);
    expect((newRows.rows[0] as any).n).toBe(1);
    // audit row present
    const auditRows = await db.execute(sql`
      SELECT metadata FROM security_audit_log WHERE "eventType" = 'audit_retention.run' ORDER BY id DESC LIMIT 1
    `);
    expect(auditRows.rows.length).toBe(1);
  });
});
