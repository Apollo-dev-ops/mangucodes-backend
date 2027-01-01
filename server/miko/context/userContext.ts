/**
 * Miko User Context Service
 *
 * Retrieves a minimized, safe snapshot of the signed-in user's context.
 * Miko must use this service (not raw DB queries) to build personal
 * context, so that sensitive fields are never exposed and data is
 * consistently shaped.
 */

import { and, desc, eq, or } from "drizzle-orm";
import { getDb } from "../../db";
import { withServiceAccess } from "../../_core/userScope";
import {
  profiles,
  enrollments,
  learningPaths,
  lessons,
  lessonProgress,
  contests,
  contestRegistrations,
  projects,
  notificationPrefs,
  practiceSubmissions,
  posts,
} from "../../../drizzle/schema";
import { computeEngagement } from "../../../shared/levels";
import { accessibleFeatures } from "../knowledge/permissionRequirements";
import { FEATURE_CATALOGUE } from "../knowledge/featureCatalogue";

export type UserContextEngagement = {
  xp: number;
  level: { n: number; name: string; min: number; nextMin: number | null; progress: number };
  streak: number;
  todayCount: number;
  goalMet: boolean;
  acceptedCount: number;
  earnedAchievements: number;
};

export type UserContextProfile = {
  displayName: string | null;
  username: string | null;
  skillLevel: string | null;
  interests: string | null;
  avatar: string | null;
  dailyGoal: number;
  form: string | null;
  isPrivate: boolean;
};

export type UserContextLearningPath = {
  pathId: number;
  title: string;
  slug: string;
  subject: string;
  completed: number;
  total: number;
  nextLesson: { slug: string; title: string; estMinutes: number } | null;
};

export type UserContextContest = {
  id: number;
  title: string;
  slug: string;
  status: string;
  startsAt: Date;
  endsAt: Date;
  registered: boolean;
};

export type UserContextProject = {
  id: number;
  title: string;
  slug: string;
  status: string;
};

export type UserContextSnapshot = {
  userId: number;
  role: string;
  staffRole: string | null;
  isAdmin: boolean;
  profile: UserContextProfile | null;
  engagement: UserContextEngagement | null;
  availableFeatureIds: string[];
  accessiblePermissionFeatures: string[];
  learning: {
    enrolledPaths: UserContextLearningPath[];
    completedLessonCount: number;
  };
  activeContests: UserContextContest[];
  projects: UserContextProject[];
  preferences: {
    notificationPrefs: {
      mentions: boolean;
      replies: boolean;
      dms: boolean;
      quietHoursStart: string | null;
      quietHoursEnd: string | null;
    } | null;
  };
  dataMinimized: true;
};

const MAX_ENROLLED_PATHS = 10;
const MAX_PROJECTS = 10;
const MAX_CONTESTS = 10;

export async function getUserContext(
  userId: number,
  role: string,
  staffRole?: string | null,
): Promise<UserContextSnapshot> {
  const isAdmin = role === "admin";
  const snapshot: UserContextSnapshot = {
    userId,
    role,
    staffRole: staffRole ?? null,
    isAdmin,
    profile: null,
    engagement: null,
    availableFeatureIds: [],
    accessiblePermissionFeatures: accessibleFeatures({ id: userId, role, staffRole: staffRole ?? undefined }).map((p) => p.feature),
    learning: { enrolledPaths: [], completedLessonCount: 0 },
    activeContests: [],
    projects: [],
    preferences: { notificationPrefs: null },
    dataMinimized: true,
  };

  const db = await getDb();
  if (!db) return snapshot;

  // Profile + engagement
  try {
    const profileRows = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    const profile = profileRows[0];
    if (profile) {
      snapshot.profile = {
        displayName: profile.displayName,
        username: profile.username,
        skillLevel: profile.skillLevel,
        interests: profile.interests,
        avatar: profile.avatar,
        dailyGoal: profile.dailyGoal,
        form: profile.form,
        isPrivate: profile.isPrivate,
      };

      try {
        const [lessonRows, submissionRows, projectRows, postRows] = await Promise.all([
          withServiceAccess(async () => await db.select({ createdAt: lessonProgress.createdAt }).from(lessonProgress).where(eq(lessonProgress.userId, userId))),
          withServiceAccess(async () => await db.select({ status: practiceSubmissions.status, createdAt: practiceSubmissions.createdAt }).from(practiceSubmissions).where(eq(practiceSubmissions.userId, userId))),
          db.select({ createdAt: projects.createdAt }).from(projects).where(eq(projects.userId, userId)),
          db.select({ createdAt: posts.createdAt }).from(posts).where(eq(posts.userId, userId)),
        ]);
        const engagement = computeEngagement({
          lessons: lessonRows,
          submissions: submissionRows,
          projects: projectRows,
          posts: postRows,
          answers: [],
          acceptedAnswers: 0,
          dailyGoal: profile.dailyGoal,
        });
        snapshot.engagement = {
          xp: engagement.xp,
          level: engagement.level,
          streak: engagement.streak,
          todayCount: engagement.todayCount,
          goalMet: engagement.goalMet,
          acceptedCount: engagement.acceptedCount,
          earnedAchievements: engagement.earnedCount,
        };
      } catch {
        // keep null
      }
    }
  } catch {
    // keep null
  }

  // Available features based on role/access
  try {
    const user = { id: userId, role, staffRole: staffRole ?? undefined };
    snapshot.availableFeatureIds = FEATURE_CATALOGUE.filter((f) => {
      if (f.access === "public") return true;
      if (f.access === "authenticated") return true;
      if (f.access === "role_restricted") {
        return accessibleFeatures(user).some((p) => p.feature === f.id);
      }
      return false;
    }).map((f) => f.id);
  } catch {
    snapshot.availableFeatureIds = [];
  }

  // Learning progress
  try {
    const enrollmentRows = await db
      .select({ enrollment: enrollments, path: learningPaths })
      .from(enrollments)
      .innerJoin(learningPaths, eq(enrollments.pathId, learningPaths.id))
      .where(eq(enrollments.userId, userId))
      .orderBy(desc(enrollments.createdAt))
      .limit(MAX_ENROLLED_PATHS);

    let completedTotal = 0;
    const enrolledPaths: UserContextLearningPath[] = [];
    for (const row of enrollmentRows) {
      const path = row.path;
      const [lessonRows, progressRows] = await Promise.all([
        db.select().from(lessons).where(eq(lessons.pathId, path.id)),
        db.select().from(lessonProgress).where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.pathId, path.id))),
      ]);
      const done = new Set(progressRows.map((p: { lessonId: number }) => p.lessonId));
      completedTotal += done.size;
      const next = lessonRows
        .slice()
        .sort((a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder)
        .find((l: { id: number }) => !done.has(l.id));
      enrolledPaths.push({
        pathId: path.id,
        title: path.title,
        slug: path.slug,
        subject: path.subject,
        completed: done.size,
        total: lessonRows.length,
        nextLesson: next ? { slug: next.slug, title: next.title, estMinutes: next.estMinutes } : null,
      });
    }
    snapshot.learning = { enrolledPaths, completedLessonCount: completedTotal };
  } catch {
    // keep empty
  }

  // Active contests
  try {
    const now = new Date();
    const contestRows = await withServiceAccess(() =>
      db
        .select()
        .from(contests)
        .where(or(eq(contests.status, "scheduled"), eq(contests.status, "running")))
        .orderBy(contests.startsAt)
        .limit(MAX_CONTESTS),
    );
    const regRows = await db.select().from(contestRegistrations).where(eq(contestRegistrations.userId, userId));
    const registeredIds = new Set(regRows.map((r: { contestId: number }) => r.contestId));
    snapshot.activeContests = (contestRows as any[])
      .filter((c: any) => new Date(c.endsAt) >= now)
      .map((c: any) => ({
        id: c.id,
        title: c.title,
        slug: c.slug,
        status: c.status,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        registered: registeredIds.has(c.id),
      }));
  } catch {
    // keep empty
  }

  // Projects
  try {
    const projectRows = await db
      .select({ id: projects.id, title: projects.title, slug: projects.slug, status: projects.status })
      .from(projects)
      .where(eq(projects.userId, userId))
      .limit(MAX_PROJECTS);
    snapshot.projects = (projectRows as any[]).map((p: any) => ({ id: p.id, title: p.title, slug: p.slug, status: p.status }));
  } catch {
    // keep empty
  }

  // Preferences
  try {
    const prefRows = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, userId)).limit(1);
    const pref = prefRows[0];
    if (pref) {
      snapshot.preferences.notificationPrefs = {
        mentions: pref.mentions,
        replies: pref.replies,
        dms: pref.dms,
        quietHoursStart: pref.quietHoursStart,
        quietHoursEnd: pref.quietHoursEnd,
      };
    }
  } catch {
    // keep null
  }

  return snapshot;
}
