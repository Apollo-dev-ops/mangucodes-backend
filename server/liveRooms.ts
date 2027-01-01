import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { conversations, conversationMembers, liveRoomFiles, liveRoomMembers, liveRoomNotes, liveRooms, users } from "../drizzle/schema";
import { getDb } from "./db";
import { withServiceAccess } from "./_core/userScope";
import { canManageCommunity, getCommunityMembership } from "./commons/permissions";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { recordAuditEvent } from "./_core/auditLog";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

type RoomRole = "host" | "cohost" | "moderator" | "speaker" | "participant" | "audience";

const PRESENCE_WINDOW_MS = 60_000;
const ROLE_RANK: Record<RoomRole, number> = { host: 50, cohost: 40, moderator: 30, speaker: 20, participant: 10, audience: 0 };

/** Roles that may publish camera and microphone, plus share a screen. */
const PUBLISH_ROLES: RoomRole[] = ["host", "cohost", "moderator", "speaker", "participant"];

async function requireDb(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database is not available." });
  return db;
}

function hashPasscode(passcode: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(passcode, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPasscode(passcode: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  try {
    return timingSafeEqual(Buffer.from(hash, "hex"), scryptSync(passcode, salt, 64));
  } catch {
    return false;
  }
}

function generateRoomId(): string {
  return `lr_${randomBytes(8).toString("hex")}`;
}

function livekitConfigured() {
  return Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
}

function roomSummary(row: typeof liveRooms.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    roomId: row.roomId,
    topic: row.topic,
    kind: row.kind,
    visibility: row.visibility,
    communityId: row.communityId,
    channelId: row.channelId,
    capacity: row.capacity,
    status: row.status,
    createdBy: row.createdBy,
    conversationId: row.conversationId,
    createdAt: row.createdAt,
  };
}

async function findRoom(db: Db, identifier: string) {
  const byId = await db.select().from(liveRooms).where(eq(liveRooms.roomId, identifier)).limit(1);
  if (byId[0]) return byId[0];
  const byName = await db.select().from(liveRooms).where(eq(liveRooms.name, identifier)).limit(1);
  return byName[0] ?? null;
}

async function getMembership(db: Db, liveRoomId: number, userId: number) {
  const rows = await withServiceAccess(async () => await db
    .select()
    .from(liveRoomMembers)
    .where(and(eq(liveRoomMembers.liveRoomId, liveRoomId), eq(liveRoomMembers.userId, userId)))
    .limit(1));
  return rows[0] ?? null;
}

async function assertRoomAccess(
  db: Db,
  room: typeof liveRooms.$inferSelect,
  user: { id: number; role: string },
  passcode?: string,
): Promise<RoomRole> {
  if (room.status !== "open") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This room has ended." });
  }
  const existing = await getMembership(db, room.id, user.id);
  if (existing) return existing.role as RoomRole;
  if (room.createdBy === user.id || user.role === "admin") return "host";
  if (room.communityId) {
    const member = await getCommunityMembership(db, room.communityId, user.id);
    if (member?.status === "active") return "participant";
  }
  if (room.visibility === "private") {
    if (!passcode || !room.passcodeHash || !verifyPasscode(passcode, room.passcodeHash)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "This room needs the correct passcode." });
    }
  }
  return "participant";
}

async function activeMemberCount(db: Db, liveRoomId: number): Promise<number> {
  const since = new Date(Date.now() - PRESENCE_WINDOW_MS);
  const rows = await withServiceAccess(async () => await db
    .select({ count: sql<number>`count(*)::int` })
    .from(liveRoomMembers)
    .where(
      and(
        eq(liveRoomMembers.liveRoomId, liveRoomId),
        isNull(liveRoomMembers.leftAt),
        gt(liveRoomMembers.lastSeenAt, since),
      ),
    ));
  return rows[0]?.count ?? 0;
}

async function listParticipants(db: Db, liveRoomId: number) {
  const since = new Date(Date.now() - PRESENCE_WINDOW_MS);
  const rows = await withServiceAccess(async () => await db
    .select({
      userId: liveRoomMembers.userId,
      role: liveRoomMembers.role,
      muted: liveRoomMembers.muted,
      cameraOn: liveRoomMembers.cameraOn,
      handRaised: liveRoomMembers.handRaised,
      joinedAt: liveRoomMembers.joinedAt,
      lastSeenAt: liveRoomMembers.lastSeenAt,
      name: users.name,
    })
    .from(liveRoomMembers)
    .leftJoin(users, eq(users.id, liveRoomMembers.userId))
    .where(
      and(
        eq(liveRoomMembers.liveRoomId, liveRoomId),
        isNull(liveRoomMembers.leftAt),
        gt(liveRoomMembers.lastSeenAt, since),
      ),
    )
    .orderBy(liveRoomMembers.joinedAt));
  return rows;
}

async function mintToken(room: string, user: { id: number; name: string | null }, role: RoomRole) {
  if (!livekitConfigured()) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Voice and video are not configured. Ask an administrator to set the LiveKit keys.",
    });
  }
  const canPublish = PUBLISH_ROLES.includes(role);
  const { AccessToken } = await import("livekit-server-sdk");
  const at = new AccessToken(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!, {
    identity: String(user.id),
    name: user.name ?? `user-${user.id}`,
    ttl: "1h",
    metadata: JSON.stringify({ role }),
  });
  at.addGrant({ roomJoin: true, room, canPublish, canSubscribe: true });
  const token = await at.toJwt();
  return { token, url: process.env.LIVEKIT_URL!, room };
}

async function canModerateRoom(db: Db, room: typeof liveRooms.$inferSelect, user: { id: number; role: string; name?: string | null }) {
  if (room.createdBy === user.id || user.role === "admin") return true;
  const membership = await getMembership(db, room.id, user.id);
  return !!membership && ["host", "cohost", "moderator"].includes(membership.role);
}

export const liveRoomsRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(80),
        topic: z.string().trim().max(160).optional(),
        visibility: z.enum(["public", "private"]).default("public"),
        kind: z.enum(["meeting", "voice", "study", "pair"]).default("meeting"),
        passcode: z.string().trim().min(4).max(64).optional(),
        communityId: z.number().int().optional(),
        channelId: z.number().int().optional(),
        capacity: z.number().int().min(2).max(100).default(25),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.visibility === "private" && !input.passcode) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A private room needs a passcode." });
      }
      const db = await requireDb();
      if (input.communityId) {
        const allowed = await canManageCommunity(db, input.communityId, ctx.user.id, ctx.user.role);
        if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You cannot open a room in this community." });
      }
      if (input.channelId && !input.communityId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A channel room needs its community." });
      }
      const roomId = generateRoomId();
      try {
        const created = await db.transaction(async (tx) => {
          const [inserted] = await tx
            .insert(liveRooms)
            .values({
              name: input.name,
              topic: input.topic ?? null,
              roomId,
              kind: input.kind,
              visibility: input.visibility,
              passcodeHash: input.passcode ? hashPasscode(input.passcode) : null,
              createdBy: ctx.user.id,
              communityId: input.communityId ?? null,
              channelId: input.channelId ?? null,
              capacity: input.capacity,
            })
            .returning();
          const [conv] = await withServiceAccess(async () => await tx
            .insert(conversations)
            .values({ kind: "group", title: input.name })
            .returning());
          await tx.update(liveRooms).set({ conversationId: conv.id }).where(eq(liveRooms.id, inserted.id));
          await tx.insert(conversationMembers).values({
            conversationId: conv.id,
            userId: ctx.user.id,
            requestStatus: "accepted",
          });
          await tx.insert(liveRoomMembers).values({
            liveRoomId: inserted.id,
            userId: ctx.user.id,
            role: "host",
            muted: false,
            cameraOn: false,
            lastSeenAt: new Date(),
          });
          return { ...inserted, conversationId: conv.id };
        });
        await recordAuditEvent({
          eventType: "live_room.created",
          actorId: ctx.user.id,
          targetId: created.roomId,
          outcome: "success",
          metadata: { visibility: created.visibility },
        });
        return roomSummary(created);
      } catch (error: any) {
        const code = error?.code ?? error?.cause?.code ?? error?.originalError?.code;
        const message = String(error?.message ?? error?.cause?.message ?? "");
        if (code === "23505" || /unique|duplicate key/i.test(message)) {
          throw new TRPCError({ code: "CONFLICT", message: "A room with that name already exists. Choose another name." });
        }
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not create the room." });
      }
    }),

  get: protectedProcedure
    .input(z.object({ roomId: z.string().trim().min(1).max(80), passcode: z.string().trim().max(64).optional() }))
    .query(async ({ ctx, input }) => {
      const db = await requireDb();
      const room = await findRoom(db, input.roomId);
      if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      let role: RoomRole;
      try {
        role = await assertRoomAccess(db, room, ctx.user, input.passcode);
      } catch (error) {
        // A private room link still needs the pre-join passcode screen.
        if (room.visibility === "private" && (error as TRPCError)?.code === "FORBIDDEN") {
          return {
            ...roomSummary(room),
            role: "participant" as RoomRole,
            participants: [],
            notesVersion: 0,
            joinable: room.status === "open",
            requiresPasscode: true,
          };
        }
        throw error;
      }
      const participants = await listParticipants(db, room.id);
      const notes = await db.select({ version: liveRoomNotes.version }).from(liveRoomNotes).where(eq(liveRoomNotes.liveRoomId, room.id)).limit(1);
      return {
        ...roomSummary(room),
        role,
        participants,
        notesVersion: notes[0]?.version ?? 0,
        joinable: room.status === "open" && participants.length < room.capacity,
        requiresPasscode: false,
      };
    }),

  getByName: protectedProcedure
    .input(z.object({ name: z.string().trim().min(1).max(80) }))
    .query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(liveRooms).where(eq(liveRooms.name, input.name)).limit(1);
      if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      const role = await assertRoomAccess(db, rows[0], ctx.user);
      return { ...roomSummary(rows[0]), role, participants: await listParticipants(db, rows[0].id) };
    }),

  listPublic: publicProcedure.query(async () => {
    const db = await requireDb();
    const rows = await db
      .select()
      .from(liveRooms)
      .where(and(eq(liveRooms.visibility, "public"), eq(liveRooms.status, "open")))
      .orderBy(desc(liveRooms.createdAt))
      .limit(50);
    return rows.map(roomSummary);
  }),

  list: publicProcedure.query(async () => {
    const db = await requireDb();
    const rows = await db.select().from(liveRooms).orderBy(desc(liveRooms.createdAt)).limit(50);
    return rows.map(roomSummary);
  }),

  /** Rooms the signed-in user hosts or joined. */
  listMine: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const memberRooms = await db
      .select({ room: liveRooms })
      .from(liveRoomMembers)
      .innerJoin(liveRooms, eq(liveRooms.id, liveRoomMembers.liveRoomId))
      .where(eq(liveRoomMembers.userId, ctx.user.id))
      .orderBy(desc(liveRooms.createdAt))
      .limit(30);
    return memberRooms.map((row) => roomSummary(row.room));
  }),

  listByCommunity: protectedProcedure
    .input(z.object({ communityId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const db = await requireDb();
      const member = await getCommunityMembership(db, input.communityId, ctx.user.id);
      if (!member || member.status !== "active") {
        throw new TRPCError({ code: "FORBIDDEN", message: "You are not a member of this community." });
      }
      const rows = await db
        .select()
        .from(liveRooms)
        .where(and(eq(liveRooms.communityId, input.communityId), eq(liveRooms.status, "open")))
        .orderBy(desc(liveRooms.createdAt))
        .limit(50);
      return rows.map(roomSummary);
    }),

  join: protectedProcedure
    .input(
      z.object({
        roomId: z.string().trim().min(1).max(80),
        passcode: z.string().trim().max(64).optional(),
        muted: z.boolean().optional(),
        cameraOn: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const room = await findRoom(db, input.roomId);
      if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      const role = await assertRoomAccess(db, room, ctx.user, input.passcode);
      const existing = await getMembership(db, room.id, ctx.user.id);
      if (!existing) {
        const count = await activeMemberCount(db, room.id);
        if (count >= room.capacity) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This room is full." });
        }
      }
      const media = await mintToken(room.roomId, { id: ctx.user.id, name: ctx.user.name }, role);
      await db
        .insert(liveRoomMembers)
        .values({
          liveRoomId: room.id,
          userId: ctx.user.id,
          role,
          muted: input.muted ?? true,
          cameraOn: input.cameraOn ?? false,
          joinedAt: new Date(),
          lastSeenAt: new Date(),
          leftAt: null,
        })
        .onConflictDoUpdate({
          target: [liveRoomMembers.liveRoomId, liveRoomMembers.userId],
          set: {
            muted: input.muted ?? true,
            cameraOn: input.cameraOn ?? false,
            lastSeenAt: new Date(),
            leftAt: null,
          },
        });
      if (room.conversationId) {
        await db
          .insert(conversationMembers)
          .values({ conversationId: room.conversationId, userId: ctx.user.id, requestStatus: "accepted" })
          .onConflictDoNothing();
      }
      await recordAuditEvent({
        eventType: "live_room.joined",
        actorId: ctx.user.id,
        targetId: room.roomId,
        outcome: "success",
        metadata: { role },
      });
      return {
        ...media,
        roomId: room.roomId,
        name: room.name,
        conversationId: room.conversationId,
        role,
      };
    }),

  /** Presence heartbeat. Returns the participant list and shared note version. */
  heartbeat: protectedProcedure
    .input(
      z.object({
        roomId: z.string().trim().min(1).max(80),
        muted: z.boolean().optional(),
        cameraOn: z.boolean().optional(),
        handRaised: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const room = await findRoom(db, input.roomId);
      if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      const membership = await getMembership(db, room.id, ctx.user.id);
      if (!membership) throw new TRPCError({ code: "FORBIDDEN", message: "Join the room first." });
      const update: Partial<typeof liveRoomMembers.$inferInsert> = { lastSeenAt: new Date(), leftAt: null };
      if (input.muted !== undefined) update.muted = input.muted;
      if (input.cameraOn !== undefined) update.cameraOn = input.cameraOn;
      if (input.handRaised !== undefined) update.handRaised = input.handRaised;
      await db
        .update(liveRoomMembers)
        .set(update)
        .where(and(eq(liveRoomMembers.liveRoomId, room.id), eq(liveRoomMembers.userId, ctx.user.id)));
      const participants = await listParticipants(db, room.id);
      const notes = await db.select({ version: liveRoomNotes.version }).from(liveRoomNotes).where(eq(liveRoomNotes.liveRoomId, room.id)).limit(1);
      return { participants, notesVersion: notes[0]?.version ?? 0, status: room.status, role: membership.role };
    }),

  leave: protectedProcedure
    .input(z.object({ roomId: z.string().trim().min(1).max(80) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const room = await findRoom(db, input.roomId);
      if (!room) return { ok: true };
      await db
        .update(liveRoomMembers)
        .set({ leftAt: new Date(), handRaised: false, cameraOn: false })
        .where(and(eq(liveRoomMembers.liveRoomId, room.id), eq(liveRoomMembers.userId, ctx.user.id)));
      await recordAuditEvent({
        eventType: "live_room.left",
        actorId: ctx.user.id,
        targetId: room.roomId,
        outcome: "success",
      });
      return { ok: true };
    }),

  setRole: protectedProcedure
    .input(z.object({ roomId: z.string().trim().min(1).max(80), userId: z.number().int(), role: z.enum(["cohost", "moderator", "speaker", "participant", "audience"]) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const room = await findRoom(db, input.roomId);
      if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      if (!(await canModerateRoom(db, room, ctx.user))) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only a host or moderator can change roles." });
      }
      const target = await getMembership(db, room.id, input.userId);
      if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "That person is not in this room." });
      if (target.role === "host") throw new TRPCError({ code: "FORBIDDEN", message: "The host role cannot be changed." });
      const actor = await getMembership(db, room.id, ctx.user.id);
      const actorRank = actor ? ROLE_RANK[actor.role as RoomRole] : (room.createdBy === ctx.user.id ? 50 : 0);
      if (ROLE_RANK[input.role] >= actorRank && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "You cannot grant a role at or above your own." });
      }
      await withServiceAccess(async () => await db
        .update(liveRoomMembers)
        .set({ role: input.role })
        .where(and(eq(liveRoomMembers.liveRoomId, room.id), eq(liveRoomMembers.userId, input.userId))));
      await recordAuditEvent({
        eventType: "live_room.role_changed",
        actorId: ctx.user.id,
        targetId: room.roomId,
        outcome: "success",
        metadata: { userId: input.userId, role: input.role },
      });
      return { ok: true };
    }),

  endRoom: protectedProcedure
    .input(z.object({ roomId: z.string().trim().min(1).max(80) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const room = await findRoom(db, input.roomId);
      if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      if (!(await canModerateRoom(db, room, ctx.user))) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only a host or moderator can end this room." });
      }
      await db.update(liveRooms).set({ status: "closed" }).where(eq(liveRooms.id, room.id));
      await withServiceAccess(async () => await db
        .update(liveRoomMembers)
        .set({ leftAt: new Date(), cameraOn: false })
        .where(and(eq(liveRoomMembers.liveRoomId, room.id), isNull(liveRoomMembers.leftAt))));
      await recordAuditEvent({
        eventType: "live_room.ended",
        actorId: ctx.user.id,
        targetId: room.roomId,
        outcome: "success",
      });
      return { ok: true };
    }),

  delete: protectedProcedure
    .input(z.object({ roomId: z.string().trim().min(1).max(32) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const room = await findRoom(db, input.roomId);
      if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      if (room.createdBy !== ctx.user.id && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only the room creator or an admin can delete it." });
      }
      await withServiceAccess(async () => await db.transaction(async (tx) => {
        await tx.delete(liveRoomFiles).where(eq(liveRoomFiles.liveRoomId, room.id));
        await tx.delete(liveRoomNotes).where(eq(liveRoomNotes.liveRoomId, room.id));
        await tx.delete(liveRoomMembers).where(eq(liveRoomMembers.liveRoomId, room.id));
        await tx.delete(liveRooms).where(eq(liveRooms.id, room.id));
        if (room.conversationId) await tx.delete(conversations).where(eq(conversations.id, room.conversationId));
      }));
      return { ok: true };
    }),

  notes: router({
    get: protectedProcedure
      .input(z.object({ roomId: z.string().trim().min(1).max(80) }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const room = await findRoom(db, input.roomId);
        if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
        await assertRoomAccess(db, room, ctx.user);
        const rows = await db.select().from(liveRoomNotes).where(eq(liveRoomNotes.liveRoomId, room.id)).limit(1);
        return rows[0] ?? { content: "", version: 0, updatedBy: room.createdBy, updatedAt: room.createdAt };
      }),
    save: protectedProcedure
      .input(z.object({ roomId: z.string().trim().min(1).max(80), content: z.string().max(50_000), version: z.number().int().min(0) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const room = await findRoom(db, input.roomId);
        if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
        const role = await assertRoomAccess(db, room, ctx.user);
        if (role === "audience") throw new TRPCError({ code: "FORBIDDEN", message: "Audience members can only view shared notes." });
        const current = await db.select().from(liveRoomNotes).where(eq(liveRoomNotes.liveRoomId, room.id)).limit(1);
        if (!current[0]) {
          if (input.version !== 0) throw new TRPCError({ code: "CONFLICT", message: "The notes changed. Reload before you save." });
          const [inserted] = await db
            .insert(liveRoomNotes)
            .values({ liveRoomId: room.id, content: input.content, version: 1, updatedBy: ctx.user.id })
            .returning();
          return { version: inserted.version, content: inserted.content, updatedAt: inserted.updatedAt };
        }
        if (current[0].version !== input.version) {
          throw new TRPCError({ code: "CONFLICT", message: "Someone else saved newer notes. Reload to see their changes." });
        }
        const [updated] = await db
          .update(liveRoomNotes)
          .set({ content: input.content, version: current[0].version + 1, updatedBy: ctx.user.id, updatedAt: new Date() })
          .where(and(eq(liveRoomNotes.id, current[0].id), eq(liveRoomNotes.version, input.version)))
          .returning();
        if (!updated) throw new TRPCError({ code: "CONFLICT", message: "Someone else saved newer notes. Reload to see their changes." });
        return { version: updated.version, content: updated.content, updatedAt: updated.updatedAt };
      }),
  }),

  files: router({
    list: protectedProcedure
      .input(z.object({ roomId: z.string().trim().min(1).max(80) }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const room = await findRoom(db, input.roomId);
        if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
        await assertRoomAccess(db, room, ctx.user);
        return db
          .select({
            id: liveRoomFiles.id,
            fileName: liveRoomFiles.fileName,
            contentType: liveRoomFiles.contentType,
            content: liveRoomFiles.content,
            externalUrl: liveRoomFiles.externalUrl,
            uploadedBy: liveRoomFiles.uploadedBy,
            createdAt: liveRoomFiles.createdAt,
            uploaderName: users.name,
          })
          .from(liveRoomFiles)
          .leftJoin(users, eq(users.id, liveRoomFiles.uploadedBy))
          .where(eq(liveRoomFiles.liveRoomId, room.id))
          .orderBy(desc(liveRoomFiles.createdAt))
          .limit(100);
      }),
    add: protectedProcedure
      .input(
        z.object({
          roomId: z.string().trim().min(1).max(80),
          fileName: z.string().trim().min(1).max(255),
          content: z.string().max(100_000).optional(),
          externalUrl: z.string().url().max(1000).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        if (!input.content && !input.externalUrl) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Provide file text or a link." });
        }
        const db = await requireDb();
        const room = await findRoom(db, input.roomId);
        if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
        const role = await assertRoomAccess(db, room, ctx.user);
        if (role === "audience") throw new TRPCError({ code: "FORBIDDEN", message: "Audience members can only view room files." });
        const [file] = await db
          .insert(liveRoomFiles)
          .values({
            liveRoomId: room.id,
            fileName: input.fileName,
            contentType: input.content ? "text/plain" : "text/uri-list",
            content: input.content ?? null,
            externalUrl: input.externalUrl ?? null,
            uploadedBy: ctx.user.id,
          })
          .returning();
        return { id: file.id };
      }),
    remove: protectedProcedure
      .input(z.object({ roomId: z.string().trim().min(1).max(80), fileId: z.number().int() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const room = await findRoom(db, input.roomId);
        if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
        const rows = await db
          .select()
          .from(liveRoomFiles)
          .where(and(eq(liveRoomFiles.id, input.fileId), eq(liveRoomFiles.liveRoomId, room.id)))
          .limit(1);
        if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "File not found." });
        const moderator = await canModerateRoom(db, room, ctx.user);
        if (rows[0].uploadedBy !== ctx.user.id && !moderator) {
          throw new TRPCError({ code: "FORBIDDEN", message: "You cannot remove this file." });
        }
        await db.delete(liveRoomFiles).where(eq(liveRoomFiles.id, rows[0].id));
        return { ok: true };
      }),
  }),

  /** Passcode-protected live room token, kept for the existing aliases. */
  token: protectedProcedure
    .input(
      z.object({
        roomId: z.string().trim().min(1).max(32).optional(),
        room: z.string().trim().min(1).max(80).optional(),
        passcode: z.string().trim().max(64).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const identifier = input.roomId ?? input.room;
      if (!identifier) throw new TRPCError({ code: "BAD_REQUEST", message: "Room is required." });
      const db = await requireDb();
      const room = await findRoom(db, identifier);
      if (room) {
        const role = await assertRoomAccess(db, room, ctx.user, input.passcode);
        return { ...(await mintToken(room.roomId, { id: ctx.user.id, name: ctx.user.name }, role)), room: room.roomId };
      }
      // Ad-hoc rooms keep working for the voice screen.
      return mintToken(identifier, { id: ctx.user.id, name: ctx.user.name }, "participant");
    }),
});

export type LiveRoomsRouter = typeof liveRoomsRouter;
