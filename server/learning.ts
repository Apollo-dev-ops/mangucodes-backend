import { and, asc, count, desc, eq, gte, inArray, or } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import {
  courseEnrollments,
  coursePaths,
  courses,
  flashcardDecks,
  flashcardReviews,
  flashcards,
  kahootQuizzes,
  kahootRegistrations,
  kahootSessions,
  learningPaths,
  lessonProgress,
  lessons,
  profiles,
  users,
} from "../drizzle/schema";
import { getDb } from "./db";
import { notifyUser, notifyUsers } from "./notifications";
// service: enrolled and registered counts cover every member.
import { withServiceAccess } from "./_core/userScope";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

async function requireDb(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database is not available." });
  return db;
}

function slugify(value: string, fallback: string) {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 70);
  return slug || `${fallback}-${Date.now().toString().slice(-5)}`;
}

async function uniqueCourseSlug(db: Db, title: string) {
  const base = slugify(title, "course");
  let slug = base;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const rows = await db.select({ id: courses.id }).from(courses).where(eq(courses.slug, slug)).limit(1);
    if (!rows.length) return slug;
    slug = `${base}-${Date.now().toString().slice(-4)}`;
  }
  return `${base}-${Date.now()}`;
}

/* ------------------------------------------------------------------ Courses */

export const coursesRouter = router({
  list: publicProcedure.query(async () => {
    const db = await requireDb();
    const rows = await db
      .select({
        course: courses,
        instructor: { username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar },
      })
      .from(courses)
      .innerJoin(profiles, eq(courses.instructorId, profiles.userId))
      .where(eq(courses.status, "published"))
      .orderBy(desc(courses.createdAt));
    if (!rows.length) return [];
    const courseIds = rows.map((row) => row.course.id);
    const [links, enrollments] = await Promise.all([
      db.select().from(coursePaths).where(inArray(coursePaths.courseId, courseIds)).orderBy(asc(coursePaths.sortOrder)),
      // service: the enrolled count covers every member.
      withServiceAccess(async () => await db.select({ courseId: courseEnrollments.courseId, c: count() }).from(courseEnrollments).where(inArray(courseEnrollments.courseId, courseIds)).groupBy(courseEnrollments.courseId)),
    ]);
    const pathIds = links.map((link) => link.pathId);
    const lessonRows = pathIds.length
      ? await db.select({ pathId: lessons.pathId, c: count() }).from(lessons).where(and(inArray(lessons.pathId, pathIds), eq(lessons.status, "published"))).groupBy(lessons.pathId)
      : [];
    const lessonsPerPath = new Map(lessonRows.map((row) => [row.pathId, Number(row.c)]));
    const enrolledMap = new Map(enrollments.map((row) => [row.courseId, Number(row.c)]));
    return rows.map((row) => {
      const ownLinks = links.filter((link) => link.courseId === row.course.id);
      return {
        ...row.course,
        instructor: row.instructor,
        pathCount: ownLinks.length,
        lessonCount: ownLinks.reduce((total, link) => total + (lessonsPerPath.get(link.pathId) ?? 0), 0),
        enrolledCount: enrolledMap.get(row.course.id) ?? 0,
      };
    });
  }),

  detail: publicProcedure.input(z.object({ slug: z.string().trim().min(1) })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db
      .select({ course: courses, instructor: { username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar } })
      .from(courses)
      .innerJoin(profiles, eq(courses.instructorId, profiles.userId))
      .where(eq(courses.slug, input.slug))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const isOwner = ctx.user?.id === row.course.instructorId;
    if (row.course.status !== "published" && !isOwner && ctx.user?.role !== "admin") return null;

    const links = await db
      .select({ path: learningPaths, sortOrder: coursePaths.sortOrder })
      .from(coursePaths)
      .innerJoin(learningPaths, eq(coursePaths.pathId, learningPaths.id))
      .where(eq(coursePaths.courseId, row.course.id))
      .orderBy(asc(coursePaths.sortOrder));
    const pathIds = links.map((link) => link.path.id);
    const lessonRows = pathIds.length
      ? await db
          .select({ id: lessons.id, pathId: lessons.pathId, title: lessons.title, slug: lessons.slug, estMinutes: lessons.estMinutes, videoUrl: lessons.videoUrl })
          .from(lessons)
          .where(and(inArray(lessons.pathId, pathIds), eq(lessons.status, "published")))
          .orderBy(asc(lessons.sortOrder))
      : [];
    let done = new Set<number>();
    let enrolled = false;
    if (ctx.user) {
      const [progressRows, enrollmentRows] = await Promise.all([
        db.select({ lessonId: lessonProgress.lessonId }).from(lessonProgress).where(and(eq(lessonProgress.userId, ctx.user.id), inArray(lessonProgress.pathId, pathIds.length ? pathIds : [-1]))),
        db.select({ id: courseEnrollments.id }).from(courseEnrollments).where(and(eq(courseEnrollments.userId, ctx.user.id), eq(courseEnrollments.courseId, row.course.id))).limit(1),
      ]);
      done = new Set(progressRows.map((progress) => progress.lessonId));
      enrolled = enrollmentRows.length > 0;
    }
    const totalLessons = lessonRows.length;
    const doneLessons = lessonRows.filter((lesson) => done.has(lesson.id)).length;
    let canApprove = false;
    if (ctx.user) {
      if (ctx.user.role === "admin") canApprove = true;
      else {
        const staff = await db.select({ staffRole: profiles.staffRole }).from(profiles).where(eq(profiles.userId, ctx.user.id)).limit(1);
        canApprove = staff[0]?.staffRole === "mentor";
      }
    }
    return {
      course: row.course,
      instructor: row.instructor,
      isOwner,
      canApprove,
      enrolled,
      progress: { done: doneLessons, total: totalLessons },
      paths: links.map((link) => ({
        id: link.path.id,
        slug: link.path.slug,
        title: link.path.title,
        subject: link.path.subject,
        description: link.path.description,
        estHours: link.path.estHours,
        accent: link.path.accent,
        lessons: lessonRows
          .filter((lesson) => lesson.pathId === link.path.id)
          .map((lesson) => ({ id: lesson.id, slug: lesson.slug, title: lesson.title, estMinutes: lesson.estMinutes, hasVideo: Boolean(lesson.videoUrl), done: done.has(lesson.id) })),
      })),
    };
  }),

  mine: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db.select().from(courses).where(eq(courses.instructorId, ctx.user.id)).orderBy(desc(courses.updatedAt));
    const links = rows.length ? await db.select({ courseId: coursePaths.courseId, c: count() }).from(coursePaths).where(inArray(coursePaths.courseId, rows.map((row) => row.id))).groupBy(coursePaths.courseId) : [];
    const pathCounts = new Map(links.map((row) => [row.courseId, Number(row.c)]));
    return rows.map((row) => ({ ...row, pathCount: pathCounts.get(row.id) ?? 0 }));
  }),

  myCourses: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db
      .select({ enrollment: courseEnrollments, course: courses })
      .from(courseEnrollments)
      .innerJoin(courses, eq(courseEnrollments.courseId, courses.id))
      .where(eq(courseEnrollments.userId, ctx.user.id))
      .orderBy(desc(courseEnrollments.createdAt));
    return rows.map((row) => ({ ...row.course, enrolledAt: row.enrollment.createdAt }));
  }),

  create: protectedProcedure
    .input(
      z.object({
        title: z.string().trim().min(3).max(120),
        summary: z.string().trim().min(10).max(300),
        description: z.string().trim().max(4000).optional(),
        level: z.enum(["beginner", "intermediate", "advanced"]).default("beginner"),
        accent: z.enum(["lime", "cobalt", "amber", "ink"]).default("cobalt"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const slug = await uniqueCourseSlug(db, input.title);
      const [inserted] = await db
        .insert(courses)
        .values({
          slug,
          title: input.title,
          summary: input.summary,
          description: input.description ?? null,
          level: input.level,
          accent: input.accent,
          instructorId: ctx.user.id,
          status: "draft",
        })
        .returning();
      return { id: inserted.id, slug: inserted.slug };
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.number().int(),
        title: z.string().trim().min(3).max(120).optional(),
        summary: z.string().trim().min(10).max(300).optional(),
        description: z.string().trim().max(4000).optional(),
        level: z.enum(["beginner", "intermediate", "advanced"]).optional(),
        accent: z.enum(["lime", "cobalt", "amber", "ink"]).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(courses).where(eq(courses.id, input.id)).limit(1);
      if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
      if (rows[0].instructorId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the course owner can edit it." });
      await db
        .update(courses)
        .set({
          title: input.title ?? rows[0].title,
          summary: input.summary ?? rows[0].summary,
          description: input.description ?? rows[0].description,
          level: input.level ?? rows[0].level,
          accent: input.accent ?? rows[0].accent,
          updatedAt: new Date(),
        })
        .where(eq(courses.id, input.id));
      return { ok: true };
    }),

  publish: protectedProcedure
    .input(z.object({ id: z.number().int(), published: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(courses).where(eq(courses.id, input.id)).limit(1);
      if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
      if (rows[0].instructorId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the course owner can publish it." });
      if (input.published) {
        const pathRows = await db.select({ id: coursePaths.id }).from(coursePaths).where(eq(coursePaths.courseId, input.id));
        if (!pathRows.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Add at least one learning path before you publish." });
      }
      await db.update(courses).set({ status: input.published ? "published" : "draft", updatedAt: new Date() }).where(eq(courses.id, input.id));
      return { status: input.published ? "published" : "draft" };
    }),

  submitForReview: protectedProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db.select().from(courses).where(eq(courses.id, input.id)).limit(1);
    if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
    if (rows[0].instructorId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the course owner can submit it." });
    const pathRows = await db.select({ id: coursePaths.id }).from(coursePaths).where(eq(coursePaths.courseId, input.id));
    if (!pathRows.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Add at least one learning path before you submit." });
    await db.update(courses).set({ status: "review", updatedAt: new Date() }).where(eq(courses.id, input.id));
    const [mentorRows, adminRows] = await Promise.all([
      db.select({ userId: profiles.userId }).from(profiles).where(eq(profiles.staffRole, "mentor")),
      db.select({ userId: users.id }).from(users).where(eq(users.role, "admin")),
    ]);
    const reviewerIds = new Set<number>([...mentorRows.map((r) => r.userId), ...adminRows.map((r) => r.userId)]);
    reviewerIds.delete(ctx.user.id);
    await notifyUsers(
      Array.from(reviewerIds).map((userId) => ({
        userId,
        actorId: ctx.user.id,
        kind: "course" as const,
        title: `Course "${rows[0].title}" is waiting for review`,
        link: `/course-builder?slug=${rows[0].slug}`,
      })),
    );
    return { status: "review" as const };
  }),

  approve: protectedProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
    const profileRows = await requireDb().then((db) => db.select({ staffRole: profiles.staffRole }).from(profiles).where(eq(profiles.userId, ctx.user.id)).limit(1));
    const mayApprove = ctx.user.role === "admin" || profileRows[0]?.staffRole === "mentor";
    if (!mayApprove) throw new TRPCError({ code: "FORBIDDEN", message: "Only a mentor or administrator can approve a course." });
    const db = await requireDb();
    const rows = await db.select().from(courses).where(eq(courses.id, input.id)).limit(1);
    if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
    await db.update(courses).set({ status: "published", updatedAt: new Date() }).where(eq(courses.id, input.id));
    await notifyUser({ userId: rows[0].instructorId, actorId: ctx.user.id, kind: "course", title: `Your course "${rows[0].title}" was approved`, link: `/course/${rows[0].slug}` });
    return { status: "published" as const };
  }),

  attachPath: protectedProcedure.input(z.object({ courseId: z.number().int(), pathId: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const courseRows = await db.select().from(courses).where(eq(courses.id, input.courseId)).limit(1);
    if (!courseRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
    if (courseRows[0].instructorId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the course owner can change it." });
    const pathRows = await db.select().from(learningPaths).where(and(eq(learningPaths.id, input.pathId), eq(learningPaths.status, "published"))).limit(1);
    if (!pathRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Learning path not found." });
    const existing = await db.select({ c: count() }).from(coursePaths).where(eq(coursePaths.courseId, input.courseId));
    await db
      .insert(coursePaths)
      .values({ courseId: input.courseId, pathId: input.pathId, sortOrder: Number(existing[0]?.c ?? 0) })
      .onConflictDoNothing();
    await db.update(courses).set({ updatedAt: new Date() }).where(eq(courses.id, input.courseId));
    return { ok: true };
  }),

  detachPath: protectedProcedure.input(z.object({ courseId: z.number().int(), pathId: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const courseRows = await db.select().from(courses).where(eq(courses.id, input.courseId)).limit(1);
    if (!courseRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
    if (courseRows[0].instructorId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the course owner can change it." });
    await db.delete(coursePaths).where(and(eq(coursePaths.courseId, input.courseId), eq(coursePaths.pathId, input.pathId)));
    return { ok: true };
  }),

  enroll: protectedProcedure.input(z.object({ courseId: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db.select().from(courses).where(and(eq(courses.id, input.courseId), eq(courses.status, "published"))).limit(1);
    if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
    await db.insert(courseEnrollments).values({ userId: ctx.user.id, courseId: input.courseId }).onConflictDoNothing();
    return { enrolled: true };
  }),

  unenroll: protectedProcedure.input(z.object({ courseId: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await db.delete(courseEnrollments).where(and(eq(courseEnrollments.userId, ctx.user.id), eq(courseEnrollments.courseId, input.courseId)));
    return { enrolled: false };
  }),

  /** Phase 7: an instructor sees only their own courses and their real learner data. */
  instructorOverview: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const own = await db.select().from(courses).where(eq(courses.instructorId, ctx.user.id)).orderBy(desc(courses.updatedAt));
    if (!own.length) {
      return { courses: [], totals: { courses: 0, published: 0, enrollments: 0, lessonCompletions: 0, completionRate: 0 } };
    }
    const courseIds = own.map((row) => row.id);
    const links = await db.select().from(coursePaths).where(inArray(coursePaths.courseId, courseIds));
    const pathIds = Array.from(new Set(links.map((link) => link.pathId)));
    const lessonRows = pathIds.length
      ? await db.select({ id: lessons.id, pathId: lessons.pathId, title: lessons.title }).from(lessons).where(and(inArray(lessons.pathId, pathIds), eq(lessons.status, "published")))
      : [];
    const lessonIds = lessonRows.map((lesson) => lesson.id);
    const [enrollmentRows, progressRows] = await Promise.all([
      withServiceAccess(async () => await db.select({ courseId: courseEnrollments.courseId, c: count() }).from(courseEnrollments).where(inArray(courseEnrollments.courseId, courseIds)).groupBy(courseEnrollments.courseId)),
      lessonIds.length
        ? withServiceAccess(async () => await db.select({ lessonId: lessonProgress.lessonId, c: count() }).from(lessonProgress).where(inArray(lessonProgress.lessonId, lessonIds)).groupBy(lessonProgress.lessonId))
        : Promise.resolve([]),
    ]);
    const enrolledByCourse = new Map(enrollmentRows.map((row) => [row.courseId, Number(row.c)]));
    const completedByLesson = new Map(progressRows.map((row) => [row.lessonId, Number(row.c)]));
    const courseList = own.map((course) => {
      const ownPathIds = new Set(links.filter((link) => link.courseId === course.id).map((link) => link.pathId));
      const ownLessons = lessonRows.filter((lesson) => ownPathIds.has(lesson.pathId));
      const enrolled = enrolledByCourse.get(course.id) ?? 0;
      const completions = ownLessons.reduce((total, lesson) => total + (completedByLesson.get(lesson.id) ?? 0), 0);
      const possible = enrolled * ownLessons.length;
      const completionRate = possible > 0 ? Math.round((completions / possible) * 100) : 0;
      return {
        id: course.id,
        slug: course.slug,
        title: course.title,
        status: course.status,
        level: course.level,
        updatedAt: course.updatedAt,
        pathCount: ownPathIds.size,
        lessonCount: ownLessons.length,
        enrolledCount: enrolled,
        lessonCompletions: completions,
        completionRate,
      };
    });
    const totals = {
      courses: courseList.length,
      published: courseList.filter((course) => course.status === "published").length,
      enrollments: courseList.reduce((total, course) => total + course.enrolledCount, 0),
      lessonCompletions: courseList.reduce((total, course) => total + course.lessonCompletions, 0),
      completionRate: (() => {
        const possible = courseList.reduce((total, course) => total + course.enrolledCount * course.lessonCount, 0);
        const done = courseList.reduce((total, course) => total + course.lessonCompletions, 0);
        return possible > 0 ? Math.round((done / possible) * 100) : 0;
      })(),
    };
    return { courses: courseList, totals };
  }),

  /** Phase 7: per-lesson completion and daily enrolment for one owned course. */
  courseAnalytics: protectedProcedure.input(z.object({ courseId: z.number().int() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db.select().from(courses).where(eq(courses.id, input.courseId)).limit(1);
    const course = rows[0];
    if (!course) throw new TRPCError({ code: "NOT_FOUND", message: "Course not found." });
    if (course.instructorId !== ctx.user.id && ctx.user.role !== "admin") {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only the course owner can view its analytics." });
    }
    const links = await db.select().from(coursePaths).where(eq(coursePaths.courseId, course.id));
    const pathIds = links.map((link) => link.pathId);
    const lessonRows = pathIds.length
      ? await db.select({ id: lessons.id, title: lessons.title, pathId: lessons.pathId, sortOrder: lessons.sortOrder }).from(lessons).where(and(inArray(lessons.pathId, pathIds), eq(lessons.status, "published")))
      : [];
    const lessonIds = lessonRows.map((lesson) => lesson.id);
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const [enrollments, progressRows, enrolledTotal, recentRows] = await Promise.all([
      withServiceAccess(async () => await db.select({ userId: courseEnrollments.userId, createdAt: courseEnrollments.createdAt }).from(courseEnrollments).where(eq(courseEnrollments.courseId, course.id))),
      lessonIds.length
        ? withServiceAccess(async () => await db.select({ lessonId: lessonProgress.lessonId, c: count() }).from(lessonProgress).where(inArray(lessonProgress.lessonId, lessonIds)).groupBy(lessonProgress.lessonId))
        : Promise.resolve([]),
      withServiceAccess(async () => await db.select({ c: count() }).from(courseEnrollments).where(eq(courseEnrollments.courseId, course.id))),
      withServiceAccess(async () => await db.select({ createdAt: courseEnrollments.createdAt }).from(courseEnrollments).where(and(eq(courseEnrollments.courseId, course.id), gte(courseEnrollments.createdAt, since)))),
    ]);
    const completedByLesson = new Map(progressRows.map((row) => [row.lessonId, Number(row.c)]));
    const daily: { date: string; enrolled: number }[] = [];
    for (let offset = 13; offset >= 0; offset -= 1) {
      const day = new Date(Date.now() - offset * 24 * 60 * 60 * 1000);
      const key = day.toISOString().slice(0, 10);
      daily.push({ date: key, enrolled: recentRows.filter((row) => new Date(row.createdAt).toISOString().slice(0, 10) === key).length });
    }
    const enrolledCount = Number(enrolledTotal[0]?.c ?? 0);
    const lessonsWithCounts = lessonRows.map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      completions: completedByLesson.get(lesson.id) ?? 0,
      rate: enrolledCount ? Math.round(((completedByLesson.get(lesson.id) ?? 0) / enrolledCount) * 100) : 0,
    }));
    return {
      course: { id: course.id, slug: course.slug, title: course.title, status: course.status },
      enrolledCount,
      lessons: lessonsWithCounts,
      dailyEnrollments: daily,
      totalEnrollmentRows: enrollments.length,
    };
  }),
});

/* --------------------------------------------------------------- Flashcards */

async function deckForViewer(db: Db, deckId: number, viewerId: number | null) {
  const rows = await db.select().from(flashcardDecks).where(eq(flashcardDecks.id, deckId)).limit(1);
  const deck = rows[0];
  if (!deck) return null;
  const isOwner = viewerId === deck.ownerId;
  if (deck.visibility === "private" && !isOwner) return null;
  return { deck, isOwner };
}

export const studyRouter = router({
  decks: publicProcedure
    .input(z.object({ q: z.string().trim().max(60).optional() }).optional())
    .query(async ({ ctx, input }) => {
      const db = await requireDb();
      const condition = ctx.user
        ? or(and(eq(flashcardDecks.status, "published"), eq(flashcardDecks.visibility, "public")), eq(flashcardDecks.ownerId, ctx.user.id))!
        : and(eq(flashcardDecks.status, "published"), eq(flashcardDecks.visibility, "public"))!;
      const rows = await db
        .select({
          deck: flashcardDecks,
          owner: { username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar },
        })
        .from(flashcardDecks)
        .innerJoin(profiles, eq(flashcardDecks.ownerId, profiles.userId))
        .where(condition)
        .orderBy(desc(flashcardDecks.updatedAt))
        .limit(60);
      const filtered = input?.q
        ? rows.filter((row) => `${row.deck.title} ${row.deck.topic ?? ""} ${row.deck.description ?? ""}`.toLowerCase().includes(input.q!.toLowerCase()))
        : rows;
      if (!filtered.length) return [];
      const cardCounts = await db
        .select({ deckId: flashcards.deckId, c: count() })
        .from(flashcards)
        .where(inArray(flashcards.deckId, filtered.map((row) => row.deck.id)))
        .groupBy(flashcards.deckId);
      const countMap = new Map(cardCounts.map((row) => [row.deckId, Number(row.c)]));
      let reviewedMap = new Map<number, number>();
      if (ctx.user) {
        const reviewed = await db
          .select({ deckId: flashcardReviews.deckId, c: count() })
          .from(flashcardReviews)
          .where(eq(flashcardReviews.userId, ctx.user.id))
          .groupBy(flashcardReviews.deckId);
        reviewedMap = new Map(reviewed.map((row) => [row.deckId, Number(row.c)]));
      }
      return filtered.map((row) => ({
        ...row.deck,
        owner: row.owner,
        cardCount: countMap.get(row.deck.id) ?? 0,
        reviewedCount: reviewedMap.get(row.deck.id) ?? 0,
      }));
    }),

  deck: publicProcedure.input(z.object({ id: z.number().int() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const access = await deckForViewer(db, input.id, ctx.user?.id ?? null);
    if (!access) return null;
    const [cardRows, ownerRows, reviews] = await Promise.all([
      db.select().from(flashcards).where(eq(flashcards.deckId, input.id)).orderBy(asc(flashcards.sortOrder), asc(flashcards.id)),
      db.select({ username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar }).from(profiles).where(eq(profiles.userId, access.deck.ownerId)).limit(1),
      ctx.user
        ? db.select().from(flashcardReviews).where(and(eq(flashcardReviews.userId, ctx.user.id), eq(flashcardReviews.deckId, input.id)))
        : Promise.resolve([]),
    ]);
    const reviewMap = new Map(reviews.map((review) => [review.cardId, review.result]));
    return {
      deck: access.deck,
      isOwner: access.isOwner,
      owner: ownerRows[0] ?? null,
      cards: cardRows.map((card) => ({ ...card, lastResult: reviewMap.get(card.id) ?? null })),
      reviewedCount: reviewMap.size,
    };
  }),

  createDeck: protectedProcedure
    .input(z.object({ title: z.string().trim().min(3).max(120), description: z.string().trim().max(600).optional(), topic: z.string().trim().max(60).optional(), visibility: z.enum(["public", "private"]).default("public") }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const [inserted] = await db
        .insert(flashcardDecks)
        .values({ ownerId: ctx.user.id, title: input.title, description: input.description ?? null, topic: input.topic ?? null, visibility: input.visibility, status: "draft" })
        .returning();
      return { id: inserted.id };
    }),

  updateDeck: protectedProcedure
    .input(
      z.object({
        id: z.number().int(),
        title: z.string().trim().min(3).max(120).optional(),
        description: z.string().trim().max(600).optional(),
        topic: z.string().trim().max(60).optional(),
        visibility: z.enum(["public", "private"]).optional(),
        published: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(flashcardDecks).where(eq(flashcardDecks.id, input.id)).limit(1);
      if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Deck not found." });
      if (rows[0].ownerId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "Only the deck owner can change it." });
      if (input.published) {
        const cardRows = await db.select({ id: flashcards.id }).from(flashcards).where(eq(flashcards.deckId, input.id)).limit(1);
        if (!cardRows.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Add at least one card before you publish." });
      }
      await db
        .update(flashcardDecks)
        .set({
          title: input.title ?? rows[0].title,
          description: input.description ?? rows[0].description,
          topic: input.topic ?? rows[0].topic,
          visibility: input.visibility ?? rows[0].visibility,
          status: input.published === undefined ? rows[0].status : input.published ? "published" : "draft",
          updatedAt: new Date(),
        })
        .where(eq(flashcardDecks.id, input.id));
      return { ok: true };
    }),

  addCard: protectedProcedure.input(z.object({ deckId: z.number().int(), front: z.string().trim().min(1).max(1000), back: z.string().trim().min(1).max(2000) })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db.select().from(flashcardDecks).where(eq(flashcardDecks.id, input.deckId)).limit(1);
    if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Deck not found." });
    if (rows[0].ownerId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "Only the deck owner can add cards." });
    const existing = await db.select({ c: count() }).from(flashcards).where(eq(flashcards.deckId, input.deckId));
    const [inserted] = await db
      .insert(flashcards)
      .values({ deckId: input.deckId, front: input.front, back: input.back, sortOrder: Number(existing[0]?.c ?? 0) })
      .returning();
    await db.update(flashcardDecks).set({ updatedAt: new Date() }).where(eq(flashcardDecks.id, input.deckId));
    return { id: inserted.id };
  }),

  review: protectedProcedure
    .input(z.object({ cardId: z.number().int(), result: z.enum(["again", "good", "easy"]) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select({ card: flashcards, deck: flashcardDecks }).from(flashcards).innerJoin(flashcardDecks, eq(flashcards.deckId, flashcardDecks.id)).where(eq(flashcards.id, input.cardId)).limit(1);
      const row = rows[0];
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Card not found." });
      if (row.deck.visibility === "private" && row.deck.ownerId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "This deck is private." });
      await db
        .insert(flashcardReviews)
        .values({ userId: ctx.user.id, cardId: input.cardId, deckId: row.deck.id, result: input.result })
        .onConflictDoUpdate({ target: [flashcardReviews.userId, flashcardReviews.cardId], set: { result: input.result, reviewedAt: new Date() } });
      const reviewed = await db.select({ c: count() }).from(flashcardReviews).where(and(eq(flashcardReviews.userId, ctx.user.id), eq(flashcardReviews.deckId, row.deck.id)));
      return { reviewed: Number(reviewed[0]?.c ?? 0) };
    }),

  stats: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const [reviews, decks, results] = await Promise.all([
      db.select({ c: count() }).from(flashcardReviews).where(eq(flashcardReviews.userId, ctx.user.id)),
      db.select({ c: count() }).from(flashcardDecks).where(eq(flashcardDecks.ownerId, ctx.user.id)),
      db.select({ result: flashcardReviews.result, c: count() }).from(flashcardReviews).where(eq(flashcardReviews.userId, ctx.user.id)).groupBy(flashcardReviews.result),
    ]);
    const byResult = new Map(results.map((row) => [row.result, Number(row.c)]));
    return {
      reviewed: Number(reviews[0]?.c ?? 0),
      decks: Number(decks[0]?.c ?? 0),
      again: byResult.get("again") ?? 0,
      good: byResult.get("good") ?? 0,
      easy: byResult.get("easy") ?? 0,
    };
  }),
});

/* ------------------------------------------------------------------ Kahoot */

export const kahootRouter = router({
  quizzes: publicProcedure.query(async () => {
    const db = await requireDb();
    const rows = await db
      .select({ quiz: kahootQuizzes, host: { username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar } })
      .from(kahootQuizzes)
      .innerJoin(profiles, eq(kahootQuizzes.ownerId, profiles.userId))
      .orderBy(desc(kahootQuizzes.createdAt));
    return rows.map((row) => ({ ...row.quiz, host: row.host }));
  }),

  sessions: publicProcedure.input(z.object({ topic: z.string().trim().max(60).optional() }).optional()).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db
      .select({
        session: kahootSessions,
        quiz: kahootQuizzes,
        host: { username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar },
      })
      .from(kahootSessions)
      .innerJoin(kahootQuizzes, eq(kahootSessions.quizId, kahootQuizzes.id))
      .innerJoin(profiles, eq(kahootSessions.hostId, profiles.userId))
      .orderBy(asc(kahootSessions.startsAt))
      .limit(60);
    const filtered = input?.topic ? rows.filter((row) => row.quiz.topic.toLowerCase() === input.topic!.toLowerCase()) : rows;
    if (!filtered.length) return [];
    const [counts, mine] = await Promise.all([
      // service: the registered count covers every member.
      withServiceAccess(async () => await db.select({ sessionId: kahootRegistrations.sessionId, c: count() }).from(kahootRegistrations).where(inArray(kahootRegistrations.sessionId, filtered.map((row) => row.session.id))).groupBy(kahootRegistrations.sessionId)),
      ctx.user
        ? db.select({ sessionId: kahootRegistrations.sessionId }).from(kahootRegistrations).where(and(eq(kahootRegistrations.userId, ctx.user.id), inArray(kahootRegistrations.sessionId, filtered.map((row) => row.session.id))))
        : Promise.resolve([]),
    ]);
    const countMap = new Map(counts.map((row) => [row.sessionId, Number(row.c)]));
    const mineSet = new Set(mine.map((row) => row.sessionId));
    return filtered.map((row) => ({
      ...row.session,
      quiz: row.quiz,
      host: row.host,
      registeredCount: countMap.get(row.session.id) ?? 0,
      registered: mineSet.has(row.session.id),
      isHost: ctx.user?.id === row.session.hostId,
    }));
  }),

  createQuiz: protectedProcedure
    .input(
      z.object({
        title: z.string().trim().min(3).max(120),
        topic: z.string().trim().min(2).max(60),
        url: z.string().trim().url().max(500).refine((value) => value.startsWith("https://"), "Use an https link."),
        description: z.string().trim().max(1000).optional(),
        level: z.enum(["beginner", "intermediate", "advanced"]).default("beginner"),
        format: z.enum(["live", "self_paced"]).default("live"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const [inserted] = await db
        .insert(kahootQuizzes)
        .values({ ownerId: ctx.user.id, title: input.title, topic: input.topic, url: input.url, description: input.description ?? null, level: input.level, format: input.format })
        .returning();
      return { id: inserted.id };
    }),

  schedule: protectedProcedure
    .input(z.object({ quizId: z.number().int(), startsAt: z.coerce.date(), joinCode: z.string().trim().max(16).optional(), capacity: z.number().int().min(1).max(500).optional(), notes: z.string().trim().max(600).optional() }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(kahootQuizzes).where(eq(kahootQuizzes.id, input.quizId)).limit(1);
      if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Quiz not found." });
      if (rows[0].ownerId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the quiz owner can schedule a session." });
      const [inserted] = await db
        .insert(kahootSessions)
        .values({ quizId: input.quizId, hostId: ctx.user.id, startsAt: input.startsAt, joinCode: input.joinCode || null, capacity: input.capacity ?? null, notes: input.notes ?? null })
        .returning();
      return { id: inserted.id };
    }),

  register: protectedProcedure.input(z.object({ sessionId: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const rows = await db.select().from(kahootSessions).where(eq(kahootSessions.id, input.sessionId)).limit(1);
    const session = rows[0];
    if (!session) throw new TRPCError({ code: "NOT_FOUND", message: "Session not found." });
    if (session.capacity) {
      const registered = await withServiceAccess(async () => await db.select({ c: count() }).from(kahootRegistrations).where(eq(kahootRegistrations.sessionId, input.sessionId)));
      if (Number(registered[0]?.c ?? 0) >= session.capacity) throw new TRPCError({ code: "BAD_REQUEST", message: "This session is full." });
    }
    await db.insert(kahootRegistrations).values({ sessionId: input.sessionId, userId: ctx.user.id }).onConflictDoNothing();
    return { registered: true };
  }),

  unregister: protectedProcedure.input(z.object({ sessionId: z.number().int() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await db.delete(kahootRegistrations).where(and(eq(kahootRegistrations.sessionId, input.sessionId), eq(kahootRegistrations.userId, ctx.user.id)));
    return { registered: false };
  }),

  mySessions: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db
      .select({ session: kahootSessions, quiz: kahootQuizzes })
      .from(kahootSessions)
      .innerJoin(kahootQuizzes, eq(kahootSessions.quizId, kahootQuizzes.id))
      .where(or(eq(kahootSessions.hostId, ctx.user.id), eq(kahootQuizzes.ownerId, ctx.user.id)))
      .orderBy(desc(kahootSessions.startsAt));
    return rows.map((row) => ({ ...row.session, quiz: row.quiz }));
  }),
});
