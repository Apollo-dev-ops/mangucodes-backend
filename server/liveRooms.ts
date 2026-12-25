import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { eq, and, or, desc } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { liveRooms } from "../drizzle/schema";
import { getDb } from "./db";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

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
    const calc = scryptSync(passcode, salt, 64);
    return timingSafeEqual(Buffer.from(hash, "hex"), calc);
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

async function mintToken(room: string, userId: number, name: string | null) {
  if (!livekitConfigured()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "LiveKit is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET." });
  }
  const { AccessToken } = await import("livekit-server-sdk");
  const at = new AccessToken(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!, {
    identity: String(userId),
    name: name ?? `user-${userId}`,
    ttl: "1h",
  });
  at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true });
  const token = await at.toJwt();
  return { token, url: process.env.LIVEKIT_URL!, room };
}

export const liveRoomsRouter = router({
  create: protectedProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(80),
        visibility: z.enum(["public", "private"]).default("public"),
        passcode: z.string().trim().min(4).max(64).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.visibility === "private" && !input.passcode) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A private room needs a passcode." });
      }
      const db = await requireDb();
      const roomId = generateRoomId();
      try {
        const [inserted] = await db
          .insert(liveRooms)
          .values({
            name: input.name,
            roomId,
            visibility: input.visibility,
            passcodeHash: input.passcode ? hashPasscode(input.passcode) : null,
            createdBy: ctx.user.id,
          })
          .returning();
        return {
          id: inserted.id,
          name: inserted.name,
          roomId: inserted.roomId,
          visibility: inserted.visibility,
          createdAt: inserted.createdAt,
        };
      } catch (error: any) {
        const code = error?.code ?? error?.cause?.code ?? error?.originalError?.code;
        const message = String(error?.message ?? error?.cause?.message ?? "");
        if (code === "23505" || /unique|duplicate key/i.test(message)) {
          throw new TRPCError({ code: "CONFLICT", message: "A room with that name already exists. Choose another name." });
        }
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not create the room." });
      }
    }),

  get: publicProcedure
    .input(z.object({ roomId: z.string().trim().min(1).max(32) }))
    .query(async ({ input }) => {
      const db = await requireDb();
      const rows = await db.select().from(liveRooms).where(eq(liveRooms.roomId, input.roomId)).limit(1);
      const row = rows[0];
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      return {
        id: row.id,
        name: row.name,
        roomId: row.roomId,
        visibility: row.visibility,
        createdBy: row.createdBy,
        createdAt: row.createdAt,
      };
    }),

  // Alias for get by name.
  getByName: publicProcedure
    .input(z.object({ name: z.string().trim().min(1).max(80) }))
    .query(async ({ input }) => {
      const db = await requireDb();
      const rows = await db.select().from(liveRooms).where(eq(liveRooms.name, input.name)).limit(1);
      const row = rows[0];
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      return {
        id: row.id,
        name: row.name,
        roomId: row.roomId,
        visibility: row.visibility,
        createdBy: row.createdBy,
        createdAt: row.createdAt,
      };
    }),

  listPublic: publicProcedure.query(async () => {
    const db = await requireDb();
    const rows = await db
      .select({
        id: liveRooms.id,
        name: liveRooms.name,
        roomId: liveRooms.roomId,
        visibility: liveRooms.visibility,
        createdAt: liveRooms.createdAt,
      })
      .from(liveRooms)
      .where(eq(liveRooms.visibility, "public"))
      .orderBy(desc(liveRooms.createdAt))
      .limit(50);
    return rows;
  }),

  // Alias.
  list: publicProcedure.query(async () => {
    const db = await requireDb();
    const rows = await db
      .select({
        id: liveRooms.id,
        name: liveRooms.name,
        roomId: liveRooms.roomId,
        visibility: liveRooms.visibility,
        createdAt: liveRooms.createdAt,
      })
      .from(liveRooms)
      .orderBy(desc(liveRooms.createdAt))
      .limit(50);
    return rows;
  }),

  join: protectedProcedure
    .input(
      z.object({
        roomId: z.string().trim().min(1).max(32),
        passcode: z.string().trim().max(64).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(liveRooms).where(eq(liveRooms.roomId, input.roomId)).limit(1);
      const room = rows[0];
      if (!room) {
        // Fall back to ad-hoc room by id (treat id as room name) for backward compat.
        return mintToken(input.roomId, ctx.user.id, ctx.user.name ?? null);
      }
      if (room.visibility === "private") {
        if (!input.passcode || !room.passcodeHash || !verifyPasscode(input.passcode, room.passcodeHash)) {
          throw new TRPCError({ code: "FORBIDDEN", message: "The passcode is incorrect." });
        }
      }
      return mintToken(room.roomId, ctx.user.id, ctx.user.name ?? null);
    }),

  // Alias for join by room id with token semantics.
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
      // Try roomId then name.
      let room = (await db.select().from(liveRooms).where(eq(liveRooms.roomId, identifier)).limit(1))[0];
      if (!room) room = (await db.select().from(liveRooms).where(eq(liveRooms.name, identifier)).limit(1))[0];
      if (room) {
        if (room.visibility === "private") {
          if (!input.passcode || !room.passcodeHash || !verifyPasscode(input.passcode, room.passcodeHash)) {
            throw new TRPCError({ code: "FORBIDDEN", message: "The passcode is incorrect." });
          }
        }
        return mintToken(room.roomId, ctx.user.id, ctx.user.name ?? null);
      }
      // Ad-hoc room: open to any authenticated user (backward compat).
      return mintToken(identifier, ctx.user.id, ctx.user.name ?? null);
    }),

  delete: protectedProcedure
    .input(z.object({ roomId: z.string().trim().min(1).max(32) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(liveRooms).where(eq(liveRooms.roomId, input.roomId)).limit(1);
      const room = rows[0];
      if (!room) throw new TRPCError({ code: "NOT_FOUND", message: "Room not found." });
      if (room.createdBy !== ctx.user.id && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only the room creator or an admin can delete it." });
      }
      await db.delete(liveRooms).where(eq(liveRooms.roomId, input.roomId));
      return { ok: true };
    }),
});

export type LiveRoomsRouter = typeof liveRoomsRouter;