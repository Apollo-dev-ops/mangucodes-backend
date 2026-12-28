import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { getDb } from "../server/db";
import {
  IDEMPOTENCY_HEADER,
  forgetIdempotencyKey,
  idempotencyHeadersForOps,
  idempotencyKeyForRequest,
  resetIdempotencyKeysForTests,
} from "../lib/_core/idempotency";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
let db: Db;
const scopePrefix = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

beforeAll(async () => {
  const handle = await getDb();
  if (!handle) throw new Error("no db");
  db = handle;
  const migration = readFileSync(
    new URL("../drizzle/migrations/0042_idempotency_keys.sql", import.meta.url),
    "utf8",
  );
  const statements = migration
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (const statement of statements) {
    // The local test database has no Supabase anon/authenticated roles.
    if (/^REVOKE\b/i.test(statement)) continue;
    await db.execute(sql.raw(statement));
  }
});

afterAll(async () => {
  try {
    await db.execute(sql`DELETE FROM idempotency_keys WHERE "scope" LIKE ${`${scopePrefix}%`}`);
  } catch {
    // ignore cleanup failure
  }
});

describe("client idempotency keys", () => {
  it("reuses one key for a retry of the same action and input", () => {
    resetIdempotencyKeysForTests();
    const first = idempotencyKeyForRequest("messages.send", { text: "hi" }, 1_000);
    const retry = idempotencyKeyForRequest("messages.send", { text: "hi" }, 2_000);
    expect(retry).toBe(first);
    expect(first).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
  });

  it("gives a new key for a different action, input, or an expired window", () => {
    resetIdempotencyKeysForTests();
    const a = idempotencyKeyForRequest("messages.send", { text: "hi" }, 1_000);
    const otherInput = idempotencyKeyForRequest("messages.send", { text: "bye" }, 1_100);
    const otherPath = idempotencyKeyForRequest("posts.create", { text: "hi" }, 1_200);
    const later = idempotencyKeyForRequest("messages.send", { text: "hi" }, 1_000 + 6 * 60_000);
    expect(otherInput).not.toBe(a);
    expect(otherPath).not.toBe(a);
    expect(later).not.toBe(a);
  });

  it("forgets a key on request", () => {
    resetIdempotencyKeysForTests();
    const first = idempotencyKeyForRequest("messages.send", { text: "hi" }, 1_000);
    forgetIdempotencyKey("messages.send", { text: "hi" });
    const next = idempotencyKeyForRequest("messages.send", { text: "hi" }, 1_100);
    expect(next).not.toBe(first);
  });

  it("sends a key only for a batch with exactly one mutation", () => {
    resetIdempotencyKeysForTests();
    const single = idempotencyHeadersForOps([
      { type: "mutation", path: "messages.send", input: { text: "hi" } },
    ]);
    expect(single[IDEMPOTENCY_HEADER]).toMatch(/^mng-/);

    expect(idempotencyHeadersForOps([{ type: "query", path: "auth.me", input: undefined }])).toEqual({});
    expect(
      idempotencyHeadersForOps([
        { type: "mutation", path: "messages.send", input: { text: "a" } },
        { type: "mutation", path: "messages.send", input: { text: "b" } },
      ]),
    ).toEqual({});
  });
});

describe("idempotency store", () => {
  it("replays the stored result for the same key and input", async () => {
    const { claimIdempotencyKey, completeIdempotencyKey } = await import("../server/_core/idempotency");
    const scope = `${scopePrefix}:replay`;
    const first = await claimIdempotencyKey({ key: "key-replay-1", scope, requestHash: "hash-a" });
    expect(first.state).toBe("claimed");
    await completeIdempotencyKey(scope, "key-replay-1", { messageId: 42 });
    const replay = await claimIdempotencyKey({ key: "key-replay-1", scope, requestHash: "hash-a" });
    expect(replay).toEqual({ state: "replay", response: { messageId: 42 } });
  });

  it("refuses the same key with a different input", async () => {
    const { claimIdempotencyKey, completeIdempotencyKey } = await import("../server/_core/idempotency");
    const scope = `${scopePrefix}:conflict`;
    await claimIdempotencyKey({ key: "key-conflict-1", scope, requestHash: "hash-a" });
    await completeIdempotencyKey(scope, "key-conflict-1", { ok: true });
    const changed = await claimIdempotencyKey({ key: "key-conflict-1", scope, requestHash: "hash-b" });
    expect(changed).toEqual({ state: "conflict" });
  });

  it("reports an in-flight attempt and lets a failed attempt retry", async () => {
    const { claimIdempotencyKey, releaseIdempotencyKey } = await import("../server/_core/idempotency");
    const scope = `${scopePrefix}:inflight`;
    expect((await claimIdempotencyKey({ key: "key-inflight-1", scope, requestHash: "h" })).state).toBe("claimed");
    expect((await claimIdempotencyKey({ key: "key-inflight-1", scope, requestHash: "h" })).state).toBe("in_flight");
    await releaseIdempotencyKey(scope, "key-inflight-1");
    expect((await claimIdempotencyKey({ key: "key-inflight-1", scope, requestHash: "h" })).state).toBe("claimed");
  });

  it("reclaims a key after its stored result expires", async () => {
    const { claimIdempotencyKey } = await import("../server/_core/idempotency");
    const scope = `${scopePrefix}:expired`;
    await db.execute(sql`
      INSERT INTO idempotency_keys ("key", "scope", "requestHash", "status", "response", "expiresAt")
      VALUES ('key-expired-1', ${scope}, 'old-hash', 'done', '{"old":true}'::jsonb, now() - interval '1 minute')
    `);
    expect((await claimIdempotencyKey({ key: "key-expired-1", scope, requestHash: "new-hash" })).state).toBe("claimed");
  });
});
