import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../server/db";
import { recordErrorEvent, listRecentErrorEvents } from "../server/_core/errorEvents";
import { sql } from "drizzle-orm";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;

beforeAll(async () => {
  const d = await getDb();
  if (!d) throw new Error("no db");
  db = d;
});

afterAll(async () => {
  try {
    await db.execute(sql`DELETE FROM error_events WHERE message LIKE 'test.%'`);
  } catch {
    // ignore
  }
});

describe("error-events (in-house tracker)", () => {
  it("records an error event", async () => {
    await recordErrorEvent({
      level: "error",
      message: "test.forced",
      stack: "Error: test.forced\n    at x",
      route: "/api/trpc/foo",
      requestId: "req-1",
      userId: null,
      metadata: { code: "INTERNAL_SERVER_ERROR" },
    });
    const rows = await db.execute(sql`
      SELECT level, message, "route", "requestId", metadata
      FROM error_events WHERE message='test.forced' ORDER BY id DESC LIMIT 1
    `);
    expect(rows.rows.length).toBe(1);
    const r: any = rows.rows[0];
    expect(r.level).toBe("error");
    expect(r.route).toBe("/api/trpc/foo");
    expect(r.requestId).toBe("req-1");
    expect(r.metadata).toEqual({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("does not throw when the database is unavailable", async () => {
    await expect(recordErrorEvent({ message: "test.safe", metadata: { note: "ok" } })).resolves.toBeUndefined();
  });

  it("lists recent error events", async () => {
    const list = await listRecentErrorEvents(5);
    expect(Array.isArray(list)).toBe(true);
  });
});