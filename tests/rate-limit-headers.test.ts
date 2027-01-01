import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { eq, inArray, sql } from "drizzle-orm";

import { getDb } from "../server/db";
import { channelMembers, channels, conversationMembers, conversations, messages, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import { registerFirebaseAuthRoutes } from "../server/_core/firebaseAuth";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
let server: Server | null = null;
const userIds: number[] = [];
const channelIds: number[] = [];
const conversationIds: number[] = [];

async function clearKeys(prefix: string) {
  await db.execute(sql`delete from rate_limit_counters where "key" like ${`${prefix}%`}`);
}

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-rl-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  return user;
}

function ctxFor(user: { id: number } & Record<string, unknown>, res: Partial<TrpcContext["res"]>): TrpcContext {
  return {
    user: { ...user, isBot: false } as unknown as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: res as TrpcContext["res"],
  } as TrpcContext;
}

async function authServer(): Promise<string> {
  const app = express();
  app.use(express.json());
  registerFirebaseAuthRoutes(app);
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return `http://127.0.0.1:${address.port}`;
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  await clearKeys("google-login-ip:");
});

afterAll(async () => {
  if (!db) return;
  await clearKeys("google-login-ip:");
  await clearKeys("messages:");
  if (conversationIds.length) {
    await db.delete(messages).where(inArray(messages.conversationId, conversationIds));
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (channelIds.length) await db.delete(channelMembers).where(inArray(channelMembers.channelId, channelIds));
  if (channelIds.length) await db.delete(channels).where(inArray(channels.id, channelIds));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
  if (server) {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    server = null;
  }
});

describe("Retry-After on 429 (M1)", () => {
  it("sets the header on an auth route rate limit", async () => {
    await clearKeys("google-login-ip:");
    while (Date.now() % 60000 > 30000) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const base = await authServer();
    const body = JSON.stringify({ idToken: "too-short" });
    let lastStatus = 0;
    let lastRetryAfter: string | null = null;

    for (let attempt = 0; attempt < 31; attempt += 1) {
      const response = await fetch(`${base}/api/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      lastStatus = response.status;
      lastRetryAfter = response.headers.get("retry-after");
      expect([400, 429]).toContain(response.status);
    }

    expect(lastStatus).toBe(429);
    expect(lastRetryAfter).not.toBeNull();
    const seconds = Number(lastRetryAfter);
    expect(Number.isInteger(seconds)).toBe(true);
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(15 * 60);
  });

  it("sets the header on a tRPC message rate limit", async () => {
    const owner = await makeUser("Rate owner");
    const guest = await makeUser("Rate guest");
    const slug = `rate-channel-${Date.now()}`;
    const created = await appRouter
      .createCaller(ctxFor({ ...owner, role: "admin" }, {}))
      .commons.channels.create({ name: "Rate channel", slug, visibility: "public" });
    channelIds.push(created.id);
    const [conv] = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.channelId, created.id))
      .limit(1);
    conversationIds.push(conv.id);

    const setHeader = vi.fn();
    const guestCaller = appRouter.createCaller(ctxFor(guest, { setHeader }));

    // Wait for a fresh 60s rate-limit window so the 30 sends stay in one window.
    while (Date.now() % 60000 > 5000) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    for (let attempt = 0; attempt < 30; attempt += 1) {
      await guestCaller.commons.messages.send({ conversationId: conv.id, content: `message ${attempt}` });
    }

    await expect(
      guestCaller.commons.messages.send({ conversationId: conv.id, content: "one too many" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

    expect(setHeader).toHaveBeenCalledWith("Retry-After", expect.any(String));
    const value = setHeader.mock.calls[0][1] as string;
    expect(Number.isInteger(Number(value))).toBe(true);
    expect(Number(value)).toBeGreaterThan(0);
  }, 180000);
});
