/**
 * Atomic Token Reservation
 *
 * Reserves tokens before a provider call and reconciles actual usage after.
 * Unused reservations are released on failure or cancellation.
 */

import { sql } from "drizzle-orm";
import { getDb } from "../../db";
import { reserveTokens, releaseReservation, reconcileReservation } from "./usageTracker";

export type Reservation = {
  userId: number;
  amount: number;
  id: string;
  createdAt: number;
};

function newId(): string {
  return `res-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const memory = new Map<string, Reservation>();

export async function createReservation(userId: number, amount: number): Promise<Reservation | null> {
  const amt = Math.max(0, amount);
  const ok = await reserveTokens(userId, amt);
  if (!ok) return null;
  const r: Reservation = { userId, amount: amt, id: newId(), createdAt: Date.now() };
  const db = await getDb();
  if (db) {
    try {
      await db.execute(sql`
        insert into ai_reservations (id, "userId", amount, "createdAt")
        values (${r.id}, ${r.userId}, ${r.amount}, ${new Date(r.createdAt)})
      `);
    } catch {
      memory.set(r.id, r);
    }
  } else {
    memory.set(r.id, r);
  }
  memory.set(r.id, r);
  return r;
}

export async function commitReservation(reservation: Reservation, actualTokens: number): Promise<void> {
  await reconcileReservation(reservation.userId, reservation.amount, actualTokens);
  const db = await getDb();
  if (db) {
    try {
      await db.execute(sql`delete from ai_reservations where id = ${reservation.id}`);
    } catch {
      /* ignore */
    }
  }
  memory.delete(reservation.id);
}

export async function cancelReservation(reservation: Reservation): Promise<void> {
  await releaseReservation(reservation.userId, reservation.amount);
  const db = await getDb();
  if (db) {
    try {
      await db.execute(sql`delete from ai_reservations where id = ${reservation.id}`);
    } catch {
      /* ignore */
    }
  }
  memory.delete(reservation.id);
}

export async function getReservation(id: string): Promise<Reservation | undefined> {
  const mem = memory.get(id);
  if (mem) return mem;
  const db = await getDb();
  if (!db) return undefined;
  try {
    const result = (await db.execute(sql`
      select id, "userId", amount, "createdAt" from ai_reservations where id = ${id} limit 1
    `)) as { rows?: Record<string, unknown>[] };
    const row = result.rows?.[0];
    if (!row) return undefined;
    const r: Reservation = {
      id: String(row.id),
      userId: Number(row.userId),
      amount: Number(row.amount),
      createdAt: new Date(row.createdAt as string).getTime(),
    };
    memory.set(r.id, r);
    return r;
  } catch {
    return undefined;
  }
}