import { eq, count, sql } from "drizzle-orm";
import { getDb } from "./db";
import { lessonProgress, practiceSubmissions, projects, posts, comments, memberAchievements, memberStreaks } from "../drizzle/schema";
import { withServiceAccess } from "./_core/userScope";
import { awardXp } from "./rewards";
import { getStreak } from "./streaks";

type TierDef = { tier: "bronze" | "silver" | "gold" | "platinum" | "diamond"; threshold: number; bonus: number };

type AchievementDef = {
  key: string;
  name: string;
  description: string;
  category: string;
  tiers: TierDef[];
  count: (stats: Stats) => number;
};

type Stats = {
  lessons: number;
  acceptedSubmissions: number;
  projects: number;
  posts: number;
  answers: number;
  acceptedAnswers: number;
  longestStreak: number;
};

const ACHIEVEMENTS: AchievementDef[] = [
  {
    key: "problem_solver",
    name: "Problem Solver",
    description: "Solve accepted practice problems.",
    category: "practice",
    tiers: [
      { tier: "bronze", threshold: 1, bonus: 25 },
      { tier: "silver", threshold: 5, bonus: 50 },
      { tier: "gold", threshold: 10, bonus: 100 },
      { tier: "platinum", threshold: 25, bonus: 200 },
      { tier: "diamond", threshold: 50, bonus: 400 },
    ],
    count: (s) => s.acceptedSubmissions,
  },
  {
    key: "lesson_master",
    name: "Lesson Master",
    description: "Complete lessons.",
    category: "learning",
    tiers: [
      { tier: "bronze", threshold: 1, bonus: 25 },
      { tier: "silver", threshold: 5, bonus: 50 },
      { tier: "gold", threshold: 10, bonus: 100 },
      { tier: "platinum", threshold: 25, bonus: 200 },
      { tier: "diamond", threshold: 50, bonus: 400 },
    ],
    count: (s) => s.lessons,
  },
  {
    key: "builder",
    name: "Builder",
    description: "Create projects.",
    category: "building",
    tiers: [
      { tier: "bronze", threshold: 1, bonus: 25 },
      { tier: "silver", threshold: 3, bonus: 50 },
      { tier: "gold", threshold: 5, bonus: 100 },
      { tier: "platinum", threshold: 10, bonus: 200 },
      { tier: "diamond", threshold: 20, bonus: 400 },
    ],
    count: (s) => s.projects,
  },
  {
    key: "community_voice",
    name: "Community Voice",
    description: "Create posts.",
    category: "community",
    tiers: [
      { tier: "bronze", threshold: 1, bonus: 10 },
      { tier: "silver", threshold: 5, bonus: 25 },
      { tier: "gold", threshold: 10, bonus: 50 },
      { tier: "platinum", threshold: 25, bonus: 100 },
      { tier: "diamond", threshold: 50, bonus: 200 },
    ],
    count: (s) => s.posts,
  },
  {
    key: "helpful_answer",
    name: "Helpful Answer",
    description: "Have answers accepted.",
    category: "community",
    tiers: [
      { tier: "bronze", threshold: 1, bonus: 40 },
      { tier: "silver", threshold: 5, bonus: 80 },
      { tier: "gold", threshold: 10, bonus: 160 },
      { tier: "platinum", threshold: 25, bonus: 320 },
      { tier: "diamond", threshold: 50, bonus: 640 },
    ],
    count: (s) => s.acceptedAnswers,
  },
  {
    key: "answerer",
    name: "Answerer",
    description: "Answer questions.",
    category: "community",
    tiers: [
      { tier: "bronze", threshold: 5, bonus: 25 },
      { tier: "silver", threshold: 10, bonus: 50 },
      { tier: "gold", threshold: 25, bonus: 100 },
      { tier: "platinum", threshold: 50, bonus: 200 },
      { tier: "diamond", threshold: 100, bonus: 400 },
    ],
    count: (s) => s.answers,
  },
  {
    key: "streak_keeper",
    name: "Streak Keeper",
    description: "Maintain a daily streak.",
    category: "consistency",
    tiers: [
      { tier: "bronze", threshold: 3, bonus: 25 },
      { tier: "silver", threshold: 7, bonus: 50 },
      { tier: "gold", threshold: 14, bonus: 100 },
      { tier: "platinum", threshold: 30, bonus: 200 },
      { tier: "diamond", threshold: 60, bonus: 400 },
    ],
    count: (s) => s.longestStreak,
  },
];

async function computeStats(userId: number): Promise<Stats> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [lessonRows, submissionRows, projectRows, postRows, answerRows, acceptedRows] = await Promise.all([
    db.select({ c: count() }).from(lessonProgress).where(eq(lessonProgress.userId, userId)),
    db.select({ c: count() }).from(practiceSubmissions).where(eq(practiceSubmissions.userId, userId)),
    db.select({ c: count() }).from(projects).where(eq(projects.userId, userId)),
    db.select({ c: count() }).from(posts).where(eq(posts.userId, userId)),
    db.select({ c: count() }).from(comments).where(eq(comments.userId, userId)),
    db.select({ c: count() }).from(posts).innerJoin(comments, eq(posts.acceptedCommentId, comments.id)).where(eq(comments.userId, userId)),
  ]);
  // accepted submissions count
  const acceptedSubs = await db.select({ c: count() }).from(practiceSubmissions).where(eq(practiceSubmissions.userId, userId));
  // Need reviewed count specifically; recompute
  const reviewed = await db.select({ c: count() }).from(practiceSubmissions).where(sql`${practiceSubmissions.userId} = ${userId} AND ${practiceSubmissions.status} = 'reviewed'`);
  const streak = await getStreak(userId);
  return {
    lessons: Number(lessonRows[0]?.c ?? 0),
    acceptedSubmissions: Number(reviewed[0]?.c ?? 0),
    projects: Number(projectRows[0]?.c ?? 0),
    posts: Number(postRows[0]?.c ?? 0),
    answers: Number(answerRows[0]?.c ?? 0),
    acceptedAnswers: Number(acceptedRows[0]?.c ?? 0),
    longestStreak: streak.longestStreak,
  };
}

export type UnlockedAchievement = { key: string; tier: string; name: string };

export async function evaluateAchievements(userId: number): Promise<UnlockedAchievement[]> {
  const db = await getDb();
  if (!db) return [];
  const newlyUnlocked: UnlockedAchievement[] = [];
  await withServiceAccess(async () => {
    const stats = await computeStats(userId);
    const existing = await db.select().from(memberAchievements).where(eq(memberAchievements.userId, userId));
    const unlocked = new Set(existing.map((e) => `${e.achievementKey}:${e.tier}`));
    for (const ach of ACHIEVEMENTS) {
      const value = ach.count(stats);
      for (const tierDef of ach.tiers) {
        if (value < tierDef.threshold) continue;
        const key = `${ach.key}:${tierDef.tier}`;
        if (unlocked.has(key)) continue;
        const idempotencyKey = `achievement:${userId}:${ach.key}:${tierDef.tier}`;
        const inserted = await db
          .insert(memberAchievements)
          .values({
            userId,
            achievementKey: ach.key,
            tier: tierDef.tier,
            bonusXp: tierDef.bonus,
            idempotencyKey,
          })
          .onConflictDoNothing()
          .returning({ id: memberAchievements.id });
        if (inserted.length === 0) continue;
        unlocked.add(key);
        const def = ACHIEVEMENTS.find((a) => a.key === ach.key);
        newlyUnlocked.push({ key: ach.key, tier: tierDef.tier, name: def?.name ?? ach.key });
        if (tierDef.bonus > 0) {
          await awardXp({
            userId,
            activityType: "achievement_unlock",
            activityRef: `${ach.key}:${tierDef.tier}`,
            amount: tierDef.bonus,
            category: "achievement",
            idempotencyKey,
            skipSideEffects: true,
            metadata: { achievementKey: ach.key, tier: tierDef.tier },
          });
        }
      }
    }
  });
  return newlyUnlocked;
}

export function listAchievementDefinitions() {
  return ACHIEVEMENTS;
}