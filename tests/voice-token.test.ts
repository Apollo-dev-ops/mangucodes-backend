import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../server/_core/nvidia", () => ({ isNvidiaConfigured: vi.fn(() => true), MAX_GENERATION_TOKENS: 8192 }));

import { getDb } from "../server/db";
import { inArray } from "drizzle-orm";
import { channelMembers, channels, conversationMembers, conversations, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
let userId = 0;
let otherUserId = 0;
let conversationId = 0;
let channelId = 0;
const conversationIds: number[] = [];
const channelIds: number[] = [];
const userIds: number[] = [];

const ctxFor = (id: number | null) =>
  ({
    user: id
      ? ({
          id,
          openId: `vt-${id}`,
          email: `vt${id}@example.test`,
          name: `Voice ${id}`,
          loginMethod: "email/password",
          role: "user",
          isBot: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        } as TrpcContext["user"])
      : null,
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  }) as TrpcContext;

beforeAll(async () => {
  db = (await getDb())!;
  const [u1] = await db.insert(users).values({ openId: `vt-a-${Date.now()}`, name: "Voice A", role: "user" }).returning();
  const [u2] = await db.insert(users).values({ openId: `vt-b-${Date.now()}`, name: "Voice B", role: "user" }).returning();
  userId = u1.id;
  otherUserId = u2.id;
  userIds.push(u1.id, u2.id);

  const [conv] = await db.insert(conversations).values({ kind: "direct", title: null }).returning();
  conversationId = conv.id;
  conversationIds.push(conv.id);
  await db.insert(conversationMembers).values([
    { conversationId: conv.id, userId: u1.id, requestStatus: "accepted" },
  ]);

  const [ch] = await db.insert(channels).values({ name: "Voice channel", slug: `voice-${Date.now()}`, type: "general", visibility: "public" }).returning();
  channelId = ch.id;
  channelIds.push(ch.id);
  const [chConv] = await db.insert(conversations).values({ kind: "channel", channelId: ch.id, title: "Voice channel" }).returning();
  conversationIds.push(chConv.id);
  await db.insert(channelMembers).values({ channelId: ch.id, userId: u1.id });
});

afterAll(async () => {
  if (!db) return;
  if (conversationIds.length) await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
  if (channelIds.length) await db.delete(channelMembers).where(inArray(channelMembers.channelId, channelIds));
  if (conversationIds.length) await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  if (channelIds.length) await db.delete(channels).where(inArray(channels.id, channelIds));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("voice.token room authorization", () => {
  beforeEach(() => {
    vi.stubEnv("LIVEKIT_URL", "wss://example.livekit.cloud");
    vi.stubEnv("LIVEKIT_API_KEY", "key");
    vi.stubEnv("LIVEKIT_API_SECRET", "secret");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("requires authentication", async () => {
    const caller = appRouter.createCaller(ctxFor(null));
    await expect(caller.voice.token({ room: "r1" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("throws PRECONDITION_FAILED when not configured", async () => {
    vi.stubEnv("LIVEKIT_URL", "");
    vi.stubEnv("LIVEKIT_API_KEY", "");
    vi.stubEnv("LIVEKIT_API_SECRET", "");
    const caller = appRouter.createCaller(ctxFor(userId));
    await expect(caller.voice.token({ room: "r1" })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("returns a jwt for an ad-hoc room", async () => {
    const caller = appRouter.createCaller(ctxFor(userId));
    const res = await caller.voice.token({ room: "r1" });
    expect(res.room).toBe("r1");
    expect(res.token.split(".").length).toBe(3);
  });

  it("allows a member to mint a token for their conversation room", async () => {
    const caller = appRouter.createCaller(ctxFor(userId));
    const res = await caller.voice.token({ room: `conv-${conversationId}` });
    expect(res.room).toBe(`conv-${conversationId}`);
    expect(res.token.split(".").length).toBe(3);
  });

  it("refuses a non-member of a conversation room", async () => {
    const caller = appRouter.createCaller(ctxFor(otherUserId));
    await expect(caller.voice.token({ room: `conv-${conversationId}` })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("allows a member to mint a token for their channel room", async () => {
    const caller = appRouter.createCaller(ctxFor(userId));
    const res = await caller.voice.token({ room: `channel-${channelId}` });
    expect(res.room).toBe(`channel-${channelId}`);
    expect(res.token.split(".").length).toBe(3);
  });

  it("refuses a non-member of a channel room", async () => {
    const caller = appRouter.createCaller(ctxFor(otherUserId));
    await expect(caller.voice.token({ room: `channel-${channelId}` })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
