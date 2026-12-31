import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { conversationMembers, conversations, liveRoomMembers, liveRooms, messages, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: AdminDb;
const userIds: number[] = [];
const roomIds: number[] = [];
const conversationIds: number[] = [];
let hostId = 0;

const ctxFor = (id: number) =>
  ({
    user: {
      id,
      openId: `phase6-${id}`,
      email: `phase6-${id}@example.test`,
      name: `Phase6 ${id}`,
      loginMethod: "email/password",
      role: "user",
      isBot: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  }) as TrpcContext;

beforeAll(async () => {
  db = makeAdminDb().db;
  const [user] = await db
    .insert(users)
    .values({ openId: `phase6-host-${Date.now()}`, name: "Phase6 Host", role: "user" })
    .returning();
  hostId = user.id;
  userIds.push(hostId);
});

beforeEach(() => {
  vi.stubEnv("LIVEKIT_URL", "wss://example.livekit.cloud");
  vi.stubEnv("LIVEKIT_API_KEY", "key");
  vi.stubEnv("LIVEKIT_API_SECRET", "secret");
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  if (!db) return;
  if (roomIds.length) {
    await db.delete(liveRoomMembers).where(inArray(liveRoomMembers.liveRoomId, roomIds));
    await db.delete(liveRooms).where(inArray(liveRooms.id, roomIds));
  }
  if (conversationIds.length) {
    await db.delete(messages).where(inArray(messages.conversationId, conversationIds));
    await db.delete(conversationMembers).where(inArray(conversationMembers.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("Phase 6 collaboration room kinds", () => {
  it("creates meeting, voice, study and pair rooms and returns the kind", async () => {
    const caller = appRouter.createCaller(ctxFor(hostId));
    for (const kind of ["meeting", "voice", "study", "pair"] as const) {
      const room = await caller.live.create({
        name: `Phase6 ${kind} ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`,
        kind,
        visibility: "public",
      });
      roomIds.push(room.id);
      if (room.conversationId) conversationIds.push(room.conversationId);
      expect(room.kind).toBe(kind);

      const fetched = await caller.live.get({ roomId: room.roomId });
      expect(fetched.kind).toBe(kind);
      expect(fetched.role).toBe("host");
    }
  });

  it("defaults a room to meeting when kind is omitted", async () => {
    const caller = appRouter.createCaller(ctxFor(hostId));
    const room = await caller.live.create({
      name: `Phase6 default ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`,
      visibility: "public",
    });
    roomIds.push(room.id);
    if (room.conversationId) conversationIds.push(room.conversationId);
    expect(room.kind).toBe("meeting");
    const [row] = await db.select().from(liveRooms).where(eq(liveRooms.id, room.id));
    expect(row.kind).toBe("meeting");
  });

  it("rejects an unknown room kind", async () => {
    const caller = appRouter.createCaller(ctxFor(hostId));
    await expect(
      caller.live.create({
        name: `Phase6 bad ${Date.now()}`,
        kind: "webinar" as any,
        visibility: "public",
      }),
    ).rejects.toBeTruthy();
  });

  it("includes the kind in public room lists", async () => {
    const caller = appRouter.createCaller(ctxFor(hostId));
    const room = await caller.live.create({
      name: `Phase6 list ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`,
      kind: "study",
      visibility: "public",
    });
    roomIds.push(room.id);
    if (room.conversationId) conversationIds.push(room.conversationId);
    const list = await caller.live.listPublic();
    expect(list.some((item: any) => item.roomId === room.roomId && item.kind === "study")).toBe(true);
  });
});
