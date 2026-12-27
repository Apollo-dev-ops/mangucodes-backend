import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import {
  appendMessage,
  createConversation,
  deleteAllConversations,
  deleteConversation,
  getConversation,
  listConversations,
  recentHistory,
  renameConversation,
  setPinned,
  titleFromMessage,
} from "../server/miko/conversations";
import { allowanceForLevel } from "../server/ai/usage/allowanceConfig";

function makeCtx(role: "user" | "admin" | null, id = 501): TrpcContext {
  const user = role
    ? ({
        id,
        openId: `open-${id}`,
        email: `u${id}@example.com`,
        name: "Test user",
        loginMethod: "email/password",
        role,
        isBot: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      } as TrpcContext["user"])
    : null;
  return {
    user,
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

async function clearConversations() {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`delete from miko_messages where "conversationId" in (select id from miko_conversations where "userId" in (501, 502))`);
  await db.execute(sql`delete from miko_conversations where "userId" in (501, 502)`);
}

beforeEach(async () => {
  await clearConversations();
});

afterAll(async () => {
  await clearConversations();
});

describe("conversation titles", () => {
  it("uses the first message and shortens long text", () => {
    expect(titleFromMessage("  How do I   reverse a list? ")).toBe("How do I reverse a list?");
    expect(titleFromMessage("")).toBe("New chat");
    const long = titleFromMessage("a".repeat(200));
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("conversation store", () => {
  it("creates, lists and reads a conversation for its owner", async () => {
    const db = await getDb();
    if (!db) return;
    const created = await createConversation(501, "Lists in Python");
    await appendMessage({ conversationId: created.id, role: "user", content: "How do lists work?" });
    await appendMessage({ conversationId: created.id, role: "assistant", content: "A list holds items.", model: "test-model", activity: ["completed"] });

    const list = await listConversations(501);
    expect(list.some((c) => c.id === created.id)).toBe(true);
    const row = list.find((c) => c.id === created.id);
    expect(row?.messageCount).toBe(2);

    const found = await getConversation(501, created.id);
    expect(found?.messages.length).toBe(2);
    expect(found?.messages[1].model).toBe("test-model");

    const history = await recentHistory(created.id);
    expect(history.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("hides a conversation from another user", async () => {
    const db = await getDb();
    if (!db) return;
    const created = await createConversation(501, "Private notes");
    expect(await getConversation(502, created.id)).toBeNull();
    expect(await renameConversation(502, created.id, "Hijacked")).toBe(false);
    expect(await deleteConversation(502, created.id)).toBe(false);
    expect(await setPinned(502, created.id, true)).toBe(false);
    expect(await getConversation(501, created.id)).not.toBeNull();
  });

  it("renames, pins and deletes", async () => {
    const db = await getDb();
    if (!db) return;
    const created = await createConversation(501);
    expect(await renameConversation(501, created.id, "Renamed chat")).toBe(true);
    expect(await setPinned(501, created.id, true)).toBe(true);
    const list = await listConversations(501);
    const row = list.find((c) => c.id === created.id);
    expect(row?.title).toBe("Renamed chat");
    expect(row?.pinned).toBe(true);
    expect(await deleteConversation(501, created.id)).toBe(true);
    expect(await getConversation(501, created.id)).toBeNull();
  });

  it("clears every conversation for one user only", async () => {
    const db = await getDb();
    if (!db) return;
    await createConversation(501, "One");
    await createConversation(502, "Two");
    const removed = await deleteAllConversations(501);
    expect(removed).toBeGreaterThan(0);
    const otherUser = await listConversations(502);
    expect(otherUser.some((c) => c.title === "Two")).toBe(true);
  });
});

describe("miko router access", () => {
  it("refuses chat and conversation list without a session", async () => {
    const caller = appRouter.createCaller(makeCtx(null));
    await expect(caller.miko.conversations.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.miko.chat({ userMessage: "hello" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("refuses a conversation of another user by id", async () => {
    const db = await getDb();
    if (!db) return;
    const created = await createConversation(501, "Mine");
    const caller = appRouter.createCaller(makeCtx("user", 502));
    await expect(caller.miko.conversations.get({ id: created.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller.miko.conversations.remove({ id: created.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("allowance", () => {
  it("is the same for every member", () => {
    expect(allowanceForLevel(1).dailyTokens).toBe(allowanceForLevel(6).dailyTokens);
    expect(allowanceForLevel(1).dailyTokens).toBe(200000);
  });
});

describe("platform router access", () => {
  it("refuses every admin workspace to a normal user", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(caller.platform.overview()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.platform.models()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.platform.usage()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.platform.security()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.platform.integrations.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.platform.tools()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses an anonymous caller", async () => {
    const caller = appRouter.createCaller(makeCtx(null));
    await expect(caller.platform.overview()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("serves real state to an administrator", async () => {
    const db = await getDb();
    if (!db) return;
    const caller = appRouter.createCaller(makeCtx("admin"));
    const overview = await caller.platform.overview();
    expect(overview.counts.mikoConversations).toBeGreaterThanOrEqual(0);
    expect(overview.providers.length).toBe(2);
    expect(overview.providers.every((p) => p.connectivityTested === false)).toBe(true);

    const usage = await caller.platform.usage();
    expect(usage.costTracked).toBe(false);
    expect(Array.isArray(usage.days)).toBe(true);

    const models = await caller.platform.models();
    expect(models.registry.length).toBeGreaterThan(0);
    expect(models.registry.every((m) => typeof m.id === "string")).toBe(true);

    const tools = await caller.platform.tools();
    expect(tools.tools.length).toBeGreaterThan(0);
    expect(tools.auditWriterConnected).toBe(true);
  });
});
