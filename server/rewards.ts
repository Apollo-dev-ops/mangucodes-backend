import { eq, sql } from "drizzle-orm";
import { getDb } from "./db";
import { withServiceAccess } from "./_core/userScope";
import { xpLedger, xpRules } from "../drizzle/schema";
import { getActiveSeason, addSeasonalXp } from "./seasons";
import { levelFor } from "../shared/levels";

export const RULE_VERSION = "v1";

export type AwardXpInput = {
  userId: number;
  activityType: string;
  activityRef: string;
  amount?: number;
  category?: string;
  idempotencyKey: string;
  ruleVersion?: string;
  metadata?: Record<string, unknown>;
  skipSideEffects?: boolean;
  timezone?: string | null;
};

export type AwardXpResult = {
  awarded: boolean;
  entryId: number | null;
  xpGained: number;
  alreadyAwarded: boolean;
};

/**
 * Award XP through the authoritative ledger. Idempotent by idempotencyKey.
 * Returns awarded=false if the key already existed.
 */
export async function awardXp(input: AwardXpInput): Promise<AwardXpResult> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return withServiceAccess(async () => {
  let result: AwardXpResult;

  // Idempotency check first, so duplicate keys never need rule resolution.
  const existing = await db.select().from(xpLedger).where(eq(xpLedger.idempotencyKey, input.idempotencyKey)).limit(1);
  let beforeTotal = 0;
  if (existing[0]) {
    result = { awarded: false, entryId: existing[0].id, xpGained: 0, alreadyAwarded: true };
  } else {
    beforeTotal = await ledgerXpTotal(input.userId);
    // Resolve amount/category from xp_rules if not provided.
    let amount = input.amount;
    const season = await getActiveSeason(new Date());
    let category = input.category;
    if (amount === undefined || category === undefined) {
      const rules = await db.select().from(xpRules).where(eq(xpRules.activityType, input.activityType)).limit(1);
      if (rules[0]) {
        amount = amount ?? rules[0].amount;
        category = category ?? rules[0].category;
      }
    }
    if (amount === undefined) throw new Error(`No XP rule for ${input.activityType}`);
    if (category === undefined) category = "activity";

    try {
      const inserted = await db
        .insert(xpLedger)
        .values({
          userId: input.userId,
          activityType: input.activityType,
          activityRef: input.activityRef,
          amount,
          category,
          idempotencyKey: input.idempotencyKey,
          ruleVersion: input.ruleVersion ?? RULE_VERSION,
          metadata: input.metadata ?? null,
          seasonId: season?.id ?? null,
        })
        .returning({ id: xpLedger.id });
      result = { awarded: true, entryId: inserted[0]?.id ?? null, xpGained: amount, alreadyAwarded: false };
      if (season) {
        try { await addSeasonalXp(input.userId, season.id, amount); } catch (e) { console.error("[rewards] seasonal xp failed", e); }
      }
    } catch (err: any) {
      // Unique violation: another request won the race.
      const dup = await db.select().from(xpLedger).where(eq(xpLedger.idempotencyKey, input.idempotencyKey)).limit(1);
      if (dup[0]) {
        result = { awarded: false, entryId: dup[0].id, xpGained: 0, alreadyAwarded: true };
      } else {
        throw err;
      }
    }
  }

  if (result.awarded) {
    try {
      const afterTotal = beforeTotal + (result.xpGained ?? 0);
      if (levelFor(beforeTotal).n < levelFor(afterTotal).n) {
        const { notifyUser } = await import("./notifications");
        void notifyUser({ userId: input.userId, title: `Level up: ${levelFor(afterTotal).name}`, body: `You reached level ${levelFor(afterTotal).n}.`, kind: "system", link: "/progress" });
      }
    } catch {}
  }

  if (!input.skipSideEffects) {
    try {
      const { updateStreak } = await import("./streaks");
      const { evaluateAchievements } = await import("./achievements");
      await updateStreak(input.userId, input.activityType, new Date(), input.timezone);
      const unlocked = await evaluateAchievements(input.userId);
      if (unlocked && unlocked.length) {
        const { notifyUser } = await import("./notifications");
        for (const a of unlocked) {
          void notifyUser({ userId: input.userId, title: `Achievement unlocked: ${a.name}`, body: `Tier ${a.tier} unlocked.`, kind: "achievement", link: "/progress" });
        }
      }
      const { incrementQuestProgress } = await import("./quests");
      await incrementQuestProgress(input.userId, input.activityType, new Date(), input.timezone);
    } catch (err) {
      console.error("[rewards] side effects failed", err);
    }
  }

  return result;
  });
}

export async function ledgerXpTotal(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  return withServiceAccess(async () => {
    const rows = await db
      .select({ total: sql<number>`coalesce(sum(${xpLedger.amount}), 0)` })
      .from(xpLedger)
      .where(eq(xpLedger.userId, userId));
    return Number(rows[0]?.total ?? 0);
  });
}

export async function reverseAward(entryId: number, reason: string, actorUserId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await withServiceAccess(async () => {
    const rows = await db.select().from(xpLedger).where(eq(xpLedger.id, entryId)).limit(1);
    const original = rows[0];
    if (!original) throw new Error("Entry not found");
    if (original.reversedBy) throw new Error("Already reversed");
    const inserted = await db
      .insert(xpLedger)
      .values({
        userId: original.userId,
        activityType: "adjustment",
        activityRef: `reverse:${entryId}`,
        amount: -original.amount,
        category: "reversal",
        idempotencyKey: `reverse:${entryId}`,
        ruleVersion: original.ruleVersion,
        metadata: { reason, actorUserId, originalEntryId: entryId },
      })
      .returning({ id: xpLedger.id });
    await db.update(xpLedger).set({ reversedBy: inserted[0]?.id ?? null }).where(eq(xpLedger.id, entryId));
  });
}
