import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import {
  conversationMembers,
  conversations,
  liveRoomFiles,
  liveRoomMembers,
  liveRoomNotes,
  liveRooms,
  messages,
  users,
} from "../drizzle/schema";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const roomIds: number[] = [];
const conversationIds: number[] = [];
let host = 0;
let guest = 0;
let outsider = 0;

const ctxFor = (id: number | null) =>
  ({
    user: id
      ? ({
          id,
          openId: `lr-${id}`,
          email: `lr${id}@example.test`,
          name: `Live ${id}`,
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
  for (const label of ["host", "guest", "outsider"]) {
    const [row] = await db.insert(users).values({ openId: `lr-${label}-${Date.now()}-${Math.random()}`, name: `Live ${label}` }).returning();
    userIds.push(row.id);
  }
  [host, guest, outsider] = userIds;
});

afterAll(async () => {
  if (!db) return;
  if (roomIds.length) {
    await db.delete(liveRoomFiles).where(inArray(liveRoomFiles.liveRoomId, roomIds));
    await db.delete(liveRoomNotes).where(inArray(liveRoomNotes.liveRoomId, roomIds));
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

beforeEach(() => {
  vi.stubEnv("LIVEKIT_URL", "wss://example.livekit.cloud");
  vi.stubEnv("LIVEKIT_API_KEY", "key");
  vi.stubEnv("LIVEKIT_API_SECRET", "secret");
});
afterEach(() => vi.unstubAllEnvs());

async function makeRoom(options: { private?: boolean; capacity?: number } = {}) {
  const caller = appRouter.createCaller(ctxFor(host));
  const name = `Live room ${Date.now()} ${Math.random().toString(36).slice(2, 7)}`;
  const room = await caller.live.create({
    name,
    visibility: options.private ? "private" : "public",
    passcode: options.private ? "open-sesame" : undefined,
    capacity: options.capacity ?? 3,
  });
  roomIds.push(room.id);
  if (room.conversationId) conversationIds.push(room.conversationId);
  return room;
}

describe("live room access and presence", () => {
  it("lets a signed-in user see an open room and join it", async () => {
    const room = await makeRoom();
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    const view = await guestCaller.live.get({ roomId: room.roomId });
    expect(view.role).toBe("participant");
    expect(view.participants.some((participant) => participant.userId === host)).toBe(true);

    const joined = await guestCaller.live.join({ roomId: room.roomId, muted: true, cameraOn: false });
    expect(joined.token.split(".").length).toBe(3);
    expect(joined.conversationId).toBe(room.conversationId);

    const heartbeat = await guestCaller.live.heartbeat({ roomId: room.roomId, handRaised: true, muted: false });
    const me = heartbeat.participants.find((participant) => participant.userId === guest);
    expect(me?.handRaised).toBe(true);
    expect(me?.muted).toBe(false);
  });

  it("refuses a private room without the passcode and accepts the right one", async () => {
    const room = await makeRoom({ private: true });
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    const locked = await guestCaller.live.get({ roomId: room.roomId });
    expect(locked.requiresPasscode).toBe(true);
    expect(locked.participants).toEqual([]);
    await expect(guestCaller.live.join({ roomId: room.roomId, passcode: "wrong-code" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const joined = await guestCaller.live.join({ roomId: room.roomId, passcode: "open-sesame" });
    expect(joined.role).toBe("participant");
  });

  it("enforces the room capacity on the server", async () => {
    const room = await makeRoom({ capacity: 2 });
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    const outsiderCaller = appRouter.createCaller(ctxFor(outsider));
    await guestCaller.live.join({ roomId: room.roomId });
    await expect(outsiderCaller.live.join({ roomId: room.roomId })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("refuses joins after the host ends the room", async () => {
    const room = await makeRoom();
    const hostCaller = appRouter.createCaller(ctxFor(host));
    await hostCaller.live.endRoom({ roomId: room.roomId });
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    await expect(guestCaller.live.join({ roomId: room.roomId })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});

describe("live room roles and shared documents", () => {
  it("rejects a stale note save instead of overwriting newer text", async () => {
    const room = await makeRoom();
    const hostCaller = appRouter.createCaller(ctxFor(host));
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    await guestCaller.live.join({ roomId: room.roomId });

    const first = await hostCaller.live.notes.save({ roomId: room.roomId, content: "first", version: 0 });
    expect(first.version).toBe(1);
    await expect(guestCaller.live.notes.save({ roomId: room.roomId, content: "stale", version: 0 })).rejects.toMatchObject({ code: "CONFLICT" });
    const second = await guestCaller.live.notes.save({ roomId: room.roomId, content: "second", version: 1 });
    expect(second.version).toBe(2);
  });

  it("stops a participant from granting roles", async () => {
    const room = await makeRoom();
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    await guestCaller.live.join({ roomId: room.roomId });
    await expect(guestCaller.live.setRole({ roomId: room.roomId, userId: host, role: "audience" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets the host make someone audience and blocks their writes", async () => {
    const room = await makeRoom();
    const hostCaller = appRouter.createCaller(ctxFor(host));
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    await guestCaller.live.join({ roomId: room.roomId });
    await hostCaller.live.setRole({ roomId: room.roomId, userId: guest, role: "audience" });
    await expect(guestCaller.live.notes.save({ roomId: room.roomId, content: "no", version: 0 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(guestCaller.live.files.add({ roomId: room.roomId, fileName: "x.txt", content: "no" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("only lets the host or a moderator end the room", async () => {
    const room = await makeRoom();
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    await guestCaller.live.join({ roomId: room.roomId });
    await expect(guestCaller.live.endRoom({ roomId: room.roomId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("live room conversation", () => {
  it("uses the room conversation and denies non-members", async () => {
    const room = await makeRoom();
    const guestCaller = appRouter.createCaller(ctxFor(guest));
    await guestCaller.live.join({ roomId: room.roomId });
    const conversationId = room.conversationId!;
    expect(conversationId).toBeGreaterThan(0);

    await guestCaller.commons.messages.send({ conversationId, content: "Hello from the room" });
    const rows = await guestCaller.commons.messages.list({ conversationId, limit: 10 });
    expect(rows.some((row) => row.content === "Hello from the room")).toBe(true);

    const outsiderCaller = appRouter.createCaller(ctxFor(outsider));
    await expect(outsiderCaller.commons.messages.list({ conversationId, limit: 10 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
