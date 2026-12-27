import { eq, and } from "drizzle-orm";
import { getDb } from "./db";
import { rewardUnlocks } from "../drizzle/schema";
import { withServiceAccess } from "./_core/userScope";

export type CosmeticDef = {
  key: string;
  type: "frame" | "title" | "showcase" | "effect" | "badge" | "decoration";
  name: string;
  description: string;
};

export const COSMETIC_DEFS: CosmeticDef[] = [
  { key: "frame_bronze", type: "frame", name: "Bronze Frame", description: "A bronze profile frame." },
  { key: "title_builder", type: "title", name: "Builder", description: "The Builder title." },
  { key: "badge_first_lesson", type: "badge", name: "First Lesson", description: "Completed a first lesson." },
];

export async function ensureCosmetics(): Promise<void> {
  // Cosmetic definitions are code-driven; nothing to persist.
  return;
}

export async function listUnlocks(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return withServiceAccess(() =>
    db.select().from(rewardUnlocks).where(eq(rewardUnlocks.userId, userId)).orderBy(rewardUnlocks.unlockedAt)
  );
}

export async function unlockReward(userId: number, rewardKey: string, rewardType: CosmeticDef["type"], metadata?: Record<string, unknown>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const def = COSMETIC_DEFS.find((c) => c.key === rewardKey);
  const type = def?.type ?? rewardType;
  return withServiceAccess(async () => {
    const existing = await db.select().from(rewardUnlocks).where(and(eq(rewardUnlocks.userId, userId), eq(rewardUnlocks.rewardKey, rewardKey))).limit(1);
    if (existing[0]) return { unlocked: false, alreadyUnlocked: true, unlock: existing[0] };
    const inserted = await db.insert(rewardUnlocks).values({ userId, rewardKey, rewardType: type, metadata: metadata ?? null }).returning();
    return { unlocked: true, alreadyUnlocked: false, unlock: inserted[0] };
  });
}

export async function equipReward(userId: number, rewardKey: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return withServiceAccess(async () => {
    const rows = await db.select().from(rewardUnlocks).where(and(eq(rewardUnlocks.userId, userId), eq(rewardUnlocks.rewardKey, rewardKey))).limit(1);
    if (!rows[0]) throw new Error("Reward not owned");
    // Unequip same type
    const target = rows[0];
    await db.update(rewardUnlocks).set({ equipped: false }).where(and(eq(rewardUnlocks.userId, userId), eq(rewardUnlocks.rewardType, target.rewardType)));
    await db.update(rewardUnlocks).set({ equipped: true }).where(eq(rewardUnlocks.id, target.id));
    return { equipped: true, rewardKey };
  });
}

export async function unequipReward(userId: number, rewardKey: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return withServiceAccess(async () => {
    const rows = await db.select().from(rewardUnlocks).where(and(eq(rewardUnlocks.userId, userId), eq(rewardUnlocks.rewardKey, rewardKey))).limit(1);
    if (!rows[0]) throw new Error("Reward not owned");
    await db.update(rewardUnlocks).set({ equipped: false }).where(eq(rewardUnlocks.id, rows[0].id));
    return { equipped: false, rewardKey };
  });
}
