import { createHash } from "node:crypto";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  clubEvents,
  comments,
  courses,
  flashcardDecks,
  githubConnections,
  githubOAuthStates,
  githubOrgRequests,
  kahootQuizzes,
  kahootRegistrations,
  communities,
  communityMemberships,
  courseEnrollments,
  contestRegistrations,
  contests,
  contestStandings,
  authSessions,
  bots,
  botTokens,
  botScopes,
  botAuditLog,
  botEventQueue,
  communityWebhooks,
  channels,
  channelMembers,
  commonsProfiles,
  commonsCommunityMembers,
  commonsCommunities,
  conversations,
  conversationMembers,
  messages,
  messageReactions,
  threads,
  threadFollowers,
  savedItems,
  savedCollections,
  moderationReports,
  moderationActions,
  moderationAppeals,
  userBlocks,
  userFollows,
  notificationPrefs,
  typingIndicators,
  polls,
  pollOptions,
  pollVotes,
  discussions,
  enrollments,
  eventRegistrations,
  learningPaths,
  legalAcceptances,
  legalDocuments,
  lessonProgress,
  lessons,
  libraryShelf,
  liveRooms,
  notifications,
  offlineEntitlements,
  postVotes,
  posts,
  practiceSubmissions,
  problems,
  profiles,
  pushTokens,
  reminders,
  projects,
  releases,
  resources,
  resourceAssets,
  supportTickets,
  users,
  workspaces,
  xpLedger,
  memberAchievements,
  memberStreaks,
  streakDays,
} from "../drizzle/schema";
import { computeEngagement, XP_RULES } from "../shared/levels";
import { admissionNumberError, isValidAdmissionNumber, normalizeAdmissionNumber } from "../shared/admission-number";
import { isValidForm, normalizeForm, type FormOption } from "../shared/registration";
import { getDb } from "./db";
import { awardXp } from "./rewards";
// service: counts, leaderboards, the follow feed and admin queues read rows
// that belong to other members. Every such query is wrapped below.
import { withServiceAccess } from "./_core/userScope";
import {
  addChannelMembership,
  removeChannelMembership,
  assertConversationRead,
  assertConversationWrite,
  assertMessageAccess,
  getConversation,
  validateDirectTarget,
  directConversationKey,
  MAX_GROUP_PARTICIPANTS,
  hasDeclinedParticipant,
  isCommonsProfileVisible,
  canManageCommunity,
  canModerateCommunity,
  assertCommunityPermission,
  assertChannelPermission,
  hasPlatformPermission,
  hasCommunityRole,
  moderationCommunityId,
  moderationTargetAuthorId,
  activeCommunityIds,
  getChannel,
  getCommunityMembership,
  isChannelMember,
} from "./commons/permissions";
import { judgeCode, SUPPORTED_LANGUAGES } from "./judge";
import { detectQuestionType } from "./judge/questionTypeDetector";
import { buildAuditRecord } from "./judge/judgeAudit";
import { judgeEvaluations } from "../drizzle/schema";
import { getSearchMeta, runSearch } from "./search/engine";
import { recordAttempt } from "./_core/rateLimit";
import { normalizePage, toPage } from "./_core/pagination";
import { setRetryAfterHeader } from "./_core/retryAfter";
import { checkDownloadRate, isStorageError, storageGetSignedUrl } from "./storage";
import {
  currentSessionCookie,
  getSessionCookieName,
  getSessionCookieOptions,
} from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import {
  getAccessibleGithubRepository,
  getGithubConnectionStatus,
  getGithubRepositoryActivity,
  getGithubTeams,
  listGithubRepositories,
  redactPrivateGithubProject,
  startGithubConnect,
  startGithubInstall,
  unlinkGithubAccount,
} from "./_core/github";
import { protectedProcedure, publicProcedure, botProcedure, actorProcedure, adminProcedure, verifiedProcedure, router } from "./_core/trpc";
import {
  aiFeedback,
  aiSecurityIncidents,
  integrationEvents,
  evalRuns,
  knowledgeDocuments,
  modelVersions,
  sandboxExecutions,
  toolAuditLog,
} from "../drizzle/schema";
import { isNvidiaConfigured, MAX_GENERATION_TOKENS } from "./_core/nvidia";
import { isGroqConfigured } from "./_core/groq";
import { councilFallbackModel, councilSeatCount, runCouncil } from "./_core/council";
import { COUNCIL_SEATS } from "./_core/env";
import { notifyUser } from "./notifications";
import { coursesRouter, kahootRouter, studyRouter } from "./learning";
import { attachmentsRouter, developerRouter, discordRouter, enqueueDiscordRelay, enqueueSlackRelay, servicesRouter, slackRouter } from "./ecosystem";
import { liveRoomsRouter } from "./liveRooms";
import { AiFailure, runAssistant } from "./_core/aiClient";
import {
  AI_SYSTEM_PROMPT,
  checkRateLimit,
  checkTokenBudget,
  containsInjection,
  recordTokenUsage,
  sanitizeInput,
} from "./_core/aiGuard";
import {
  CODE_HELP_MODES,
  generateCodeHelp,
  publicJudgeEvidence,
  type JudgeEvidence,
} from "./codeHelp";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

/**
 * M1: a 429 always carries `Retry-After`, in the same shape as the auth routes.
 * `res` is absent in caller tests, so the header is set only when it exists.
 */
function tooManyRequests(res: unknown, retryAfterMs: number, message: string): TRPCError {
  setRetryAfterHeader(res as { setHeader?: (name: string, value: string) => unknown }, retryAfterMs);
  return new TRPCError({ code: "TOO_MANY_REQUESTS", message });
}

/** Community announcements are stored as a small JSON text array. */
function parseAnnouncements(raw: string | null | undefined): Array<{ title: string; body: string }> {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.title === "string" && typeof item.body === "string")
      .map((item) => ({ title: item.title.slice(0, 160), body: item.body.slice(0, 2000) }))
      .slice(0, 20);
  } catch {
    return [];
  }
}

/** Shared AI limits: per-minute rate limit plus a daily token budget. */
async function enforceAiLimits(userId: number, res?: unknown) {
  const rl = await checkRateLimit(userId);
  if (!rl.ok) {
    const seconds = Math.ceil((rl.retryAfterMs ?? 0) / 1000);
    throw tooManyRequests(res, rl.retryAfterMs ?? 0, `Rate limit exceeded. Try again in ${seconds}s.`);
  }
  const budget = checkTokenBudget(userId);
  if (!budget.ok) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "You reached the daily AI limit. Try again tomorrow.",
    });
  }
}

function toTrpcAiError(error: unknown): TRPCError {
  if (error instanceof AiFailure) {
    const code =
      error.code === "blocked"
        ? "BAD_REQUEST"
        : error.code === "not_configured"
          ? "PRECONDITION_FAILED"
          : "INTERNAL_SERVER_ERROR";
    return new TRPCError({ code, message: error.message });
  }
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The AI request failed." });
}

async function requireDb(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database is not available." });
  return db;
}

function profileDto(profile: typeof profiles.$inferSelect) {
  return {
    id: profile.id,
    userId: profile.userId,
    displayName: profile.displayName,
    username: profile.username,
    bio: profile.bio,
    skillLevel: profile.skillLevel,
    interests: profile.interests,
    avatar: profile.avatar,
    dailyGoal: profile.dailyGoal,
    staffRole: profile.staffRole,
    isPrivate: profile.isPrivate,
    feedPosts: profile.feedPosts,
    feedProjects: profile.feedProjects,
    feedLessons: profile.feedLessons,
    onboarded: profile.onboarded,
    admissionNumber: profile.admissionNumber,
    form: profile.form,
    createdAt: profile.createdAt,
  };
}

const publicAuthor = {
  id: profiles.id,
  displayName: profiles.displayName,
  username: profiles.username,
  avatar: profiles.avatar,
  staffRole: profiles.staffRole,
  skillLevel: profiles.skillLevel,
};

/**
 * Commons profile fields for any viewer. Presence is a private signal: a user
 * who set "invisible" must not appear online to other people.
 */
function publicCommonsProfile(row: typeof commonsProfiles.$inferSelect, viewerId: number | null) {
  const presence = row.presence === "invisible" && row.userId !== viewerId ? "offline" : row.presence;
  return {
    id: row.id,
    userId: row.userId,
    username: row.username,
    bio: row.bio,
    skills: row.skills,
    presence,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** One row per Commons profile, with the legacy privacy flag joined in. */
function commonsDirectorySelect(db: Db) {
  return db
    .select({ profile: commonsProfiles, isPrivate: profiles.isPrivate })
    .from(commonsProfiles)
    .leftJoin(profiles, eq(profiles.userId, commonsProfiles.userId));
}

/**
 * P3-02 rule as a query condition. It mirrors isCommonsProfileVisible so the
 * database drops hidden rows before LIMIT/OFFSET. A hidden row must not use a
 * slot in the page, or a page can hold fewer rows than `limit`. A missing
 * legacy profile row (null flag) stays public.
 */
function commonsDirectoryVisible(viewerId: number | null) {
  const visible = [isNull(profiles.isPrivate), eq(profiles.isPrivate, false)];
  if (viewerId !== null) visible.push(eq(commonsProfiles.userId, viewerId));
  return or(...visible)!;
}

/**
 * Commons member directory for one viewer. Hidden rows are removed in SQL
 * before the page window, and the same rule is checked again on the returned
 * rows, so no bio, skills, preview or count leaks. The join keeps this to one
 * query, and the window is the endpoint's own page.
 */
async function listCommonsDirectory(
  db: Db,
  viewerId: number | null,
  window: { limit: number; offset?: number },
) {
  const rows = await withServiceAccess(async () =>
    await commonsDirectorySelect(db)
      .where(commonsDirectoryVisible(viewerId))
      .orderBy(desc(commonsProfiles.updatedAt))
      .limit(window.limit)
      .offset(window.offset ?? 0),
  );
  return rows
    .filter((row) => isCommonsProfileVisible({ userId: row.profile.userId, isPrivate: row.isPrivate }, viewerId))
    .map((row) => publicCommonsProfile(row.profile, viewerId));
}

async function getProfileFor(db: Db, userId: number) {
  const rows = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return rows[0] ?? null;
}

async function engagementFor(db: Db, userId: number, dailyGoal = 1, service = true) {
  // One UNION read replaces six separate reads. The dashboard runs inside a
  // request transaction, whose statements share one connection, so each extra
  // read costs a full round trip to the database. A caller that reads its own
  // rows inside its own user transaction passes service = false to save the
  // two statements that the service flag costs.
  const run = () =>
    db.execute(sql`
      select 'lesson' as source, "createdAt", null::text as status from lesson_progress where "userId" = ${userId}
      union all
      select 'submission' as source, "createdAt", status from practice_submissions where "userId" = ${userId}
      union all
      select 'project' as source, "createdAt", null::text as status from projects where "userId" = ${userId}
      union all
      select 'post' as source, "createdAt", null::text as status from posts where "userId" = ${userId}
      union all
      select 'answer' as source, "createdAt", null::text as status from comments where "userId" = ${userId}
      union all
      select 'accepted' as source, c."createdAt", null::text as status
        from comments c join posts p on p."acceptedCommentId" = c.id where c."userId" = ${userId}
    `);
  const result = (await (service ? withServiceAccess(run) : run())) as unknown as {
    rows?: Array<{ source: string; createdAt: Date | string; status: string | null }>;
  };

  const rows = result.rows ?? [];
  const pick = (source: string) => rows.filter((row) => row.source === source);

  return computeEngagement({
    lessons: pick("lesson"),
    submissions: pick("submission").map((row) => ({ status: row.status ?? "pending_review", createdAt: row.createdAt })),
    projects: pick("project"),
    posts: pick("post"),
    answers: pick("answer"),
    acceptedAnswers: pick("accepted").length,
    dailyGoal,
  });
}

async function countsForPosts(db: Db, postIds: number[], userId?: number) {
  if (postIds.length === 0) return { votes: new Map<number, number>(), comments: new Map<number, number>(), mine: new Map<number, number>() };
  // Votes and comment counts in one statement. Drizzle expands a JS array into
  // a tuple, so the id list is built with sql.join for the IN clause.
  const voteIds = sql.join(postIds.map((id) => sql`${id}`), sql`, `);
  const commentIds = sql.join(postIds.map((id) => sql`${id}`), sql`, `);
  const result = (await withServiceAccess(() =>
    db.execute(sql`
      select 'vote' as kind, "postId", coalesce(sum(value), 0)::int as total,
             coalesce(sum(case when "userId" = ${userId ?? -1} then value else 0 end), 0)::int as mine
        from post_votes where "postId" in (${voteIds}) group by "postId"
      union all
      select 'comment' as kind, "postId", count(*)::int as total, 0 as mine
        from comments where "postId" in (${commentIds}) group by "postId"
    `),
  )) as unknown as { rows?: Array<{ kind: string; postId: number; total: number; mine: number }> };
  const votes = new Map<number, number>();
  const mine = new Map<number, number>();
  const commentCounts = new Map<number, number>();
  for (const row of result.rows ?? []) {
    if (row.kind === "vote") {
      votes.set(row.postId, Number(row.total));
      if (userId && Number(row.mine) !== 0) mine.set(row.postId, Number(row.mine));
    } else {
      commentCounts.set(row.postId, Number(row.total));
    }
  }
  return { votes, comments: commentCounts, mine };
}

/**
 * A short in-memory cache for read-only aggregates that change slowly, such as
 * topic lists and enrolment counts. The database sits far from the server, so
 * skipping one of these reads saves about 150 ms on a tab load.
 */
const aggregateCache = new Map<string, { at: number; value: unknown }>();
const AGGREGATE_TTL_MS = 60_000;

async function cachedAggregate<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = aggregateCache.get(key);
  if (hit && Date.now() - hit.at < AGGREGATE_TTL_MS) return hit.value as T;
  const value = await load();
  aggregateCache.set(key, { at: Date.now(), value });
  if (aggregateCache.size > 200) {
    for (const [staleKey, entry] of aggregateCache) {
      if (Date.now() - entry.at > AGGREGATE_TTL_MS) aggregateCache.delete(staleKey);
    }
  }
  return value;
}

function hotScore(post: { createdAt: Date }, votes: number, commentCount: number) {
  const ageHours = (Date.now() - new Date(post.createdAt).getTime()) / 3_600_000;
  return votes * 3 + commentCount * 2 - ageHours / 18;
}

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 70) || `project-${Date.now()}`;

const submitCooldowns = new Map<string, number>();
// Stops repeated judge runs when a learner taps coach modes in a row.
const assistJudgeCooldowns = new Map<string, number>();

const githubRepositorySelectionSchema = z.object({
  scope: z.enum(["personal", "organization"]),
  installationId: z.string().regex(/^\d{1,32}$/),
  repositoryId: z.string().regex(/^\d{1,32}$/),
});

function isGithubRepositoryUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return ["github.com", "www.github.com"].includes(url.hostname.toLowerCase()) && url.pathname.split("/").filter(Boolean).length >= 2;
  } catch {
    return false;
  }
}

function githubProjectFields(repository: Awaited<ReturnType<typeof getAccessibleGithubRepository>>) {
  return {
    repoUrl: repository.htmlUrl,
    githubRepoId: repository.id,
    githubInstallationId: repository.installationId,
    githubRepoSource: repository.source,
    githubRepoOwner: repository.owner,
    githubRepoName: repository.name,
    githubRepoVisibility: repository.visibility,
    githubRepoDescription: repository.description,
    githubRepoLanguage: repository.language,
    githubRepoHtmlUrl: repository.htmlUrl,
  };
}

const emptyGithubProjectFields = {
  githubRepoId: null,
  githubInstallationId: null,
  githubRepoSource: null,
  githubRepoOwner: null,
  githubRepoName: null,
  githubRepoVisibility: null,
  githubRepoDescription: null,
  githubRepoLanguage: null,
  githubRepoHtmlUrl: null,
};

async function projectForViewer(project: typeof projects.$inferSelect, viewerId: number | null) {
  if (project.githubRepoVisibility !== "private" && project.githubRepoVisibility !== "internal") {
    return redactPrivateGithubProject(project, viewerId);
  }
  if (viewerId !== project.userId) return redactPrivateGithubProject(project, viewerId);
  if (!project.githubRepoId || !project.githubInstallationId || !project.githubRepoSource) {
    return redactPrivateGithubProject(project, null);
  }
  try {
    const repository = await getAccessibleGithubRepository(
      viewerId,
      project.githubRepoSource,
      project.githubInstallationId,
      project.githubRepoId,
    );
    return { ...project, ...githubProjectFields(repository) };
  } catch {
    return redactPrivateGithubProject(project, null);
  }
}

import { judgeRouter } from "./judgeRouter";
import { mikoRouter } from "./mikoRouter";
import { platformRouter } from "./platformRouter";
import { rbacRouter } from "./rbac/router";

export const appRouter = router({
  system: systemRouter,
  judge: judgeRouter,
  miko: mikoRouter,
  platform: platformRouter,
  rbac: rbacRouter,
  github: router({
    status: protectedProcedure.query(({ ctx }) => getGithubConnectionStatus(ctx.user.id)),

    startConnect: protectedProcedure
      .input(z.object({ platform: z.enum(["web", "native"]) }))
      .mutation(({ ctx, input }) => startGithubConnect(ctx.user.id, ctx.req, input.platform)),

    startInstall: protectedProcedure
      .input(z.object({ platform: z.enum(["web", "native"]), scope: z.enum(["personal", "organization"]) }))
      .mutation(({ ctx, input }) => startGithubInstall(ctx.user.id, ctx.req, input.platform, input.scope)),

    repositories: protectedProcedure
      .input(z.object({ scope: z.enum(["personal", "organization"]), page: z.number().int().min(1).max(20).default(1) }))
      .query(({ ctx, input }) => listGithubRepositories(ctx.user.id, input.scope, input.page)),

    unlink: protectedProcedure.mutation(({ ctx }) => unlinkGithubAccount(ctx.user.id)),

    /** Phase 7: live repository activity for a linked project. */
    repoActivity: protectedProcedure.input(z.object({ projectId: z.number().int() })).query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const projectRows = await db.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
      const project = projectRows[0];
      if (!project) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
      if (project.userId !== ctx.user.id && project.githubRepoVisibility !== "public" && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "This repository activity belongs to the project owner." });
      }
      if (!project.githubRepoOwner || !project.githubRepoName) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Link a GitHub repository to this project first." });
      }
      return getGithubRepositoryActivity(ctx.user.id, project.githubRepoOwner, project.githubRepoName);
    }),

    /** Phase 7: teams and repositories in the ManguCodes GitHub organization. */
    teams: protectedProcedure.query(({ ctx }) => getGithubTeams(ctx.user.id)),

    requestOrgAccess: protectedProcedure
      .input(z.object({ message: z.string().trim().min(10).max(1000) }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
        const connectionRows = await db.select({ id: githubConnections.id }).from(githubConnections).where(eq(githubConnections.userId, ctx.user.id)).limit(1);
        if (!connectionRows[0]) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Connect GitHub before you request organization access." });
        const [inserted] = await db
          .insert(githubOrgRequests)
          .values({ userId: ctx.user.id, message: input.message })
          .onConflictDoNothing()
          .returning({ id: githubOrgRequests.id });
        if (!inserted) throw new TRPCError({ code: "CONFLICT", message: "You already have a pending organization access request." });
        return { id: inserted.id, status: "pending" as const };
      }),

    myOrgRequests: protectedProcedure.query(async ({ ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      return db.select().from(githubOrgRequests).where(eq(githubOrgRequests.userId, ctx.user.id)).orderBy(desc(githubOrgRequests.createdAt)).limit(10);
    }),

    orgRequests: adminProcedure.query(async () => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
      const rows = await withServiceAccess(async () => await db.select().from(githubOrgRequests).orderBy(desc(githubOrgRequests.createdAt)).limit(100));
      const userIds = Array.from(new Set(rows.map((row) => row.userId)));
      const people = userIds.length ? await withServiceAccess(async () => await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, userIds))) : [];
      const byId = new Map(people.map((person) => [person.id, person]));
      return rows.map((row) => ({ ...row, requester: byId.get(row.userId) ?? null }));
    }),

    resolveOrgRequest: adminProcedure
      .input(z.object({ id: z.number().int(), status: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
        const [updated] = await withServiceAccess(async () => await db
          .update(githubOrgRequests)
          .set({ status: input.status, reviewedBy: ctx.user.id, reviewNote: input.note ?? null, reviewedAt: new Date() })
          .where(and(eq(githubOrgRequests.id, input.id), eq(githubOrgRequests.status, "pending")))
          .returning({ id: githubOrgRequests.id, userId: githubOrgRequests.userId }));
        if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Pending request not found." });
        await notifyUser({
          userId: updated.userId,
          actorId: ctx.user.id,
          kind: "system",
          title: input.status === "approved" ? "Your GitHub organization access request was approved" : "Your GitHub organization access request was rejected",
          link: "/connected-services",
        }).catch(() => undefined);
        return { ok: true, status: input.status };
      }),
  }),
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      const authHeader = ctx.req.headers.authorization;
      const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : currentSessionCookie(ctx.req);
      if (token) {
        const db = await getDb();
        if (db) await withServiceAccess(async () => await db.update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.tokenHash, createHash("sha256").update(token).digest("hex")), isNull(authSessions.revokedAt))));
      }
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(getSessionCookieName(ctx.req), {
        ...cookieOptions,
        maxAge: -1,
      });
      return { success: true } as const;
    }),
  }),

  account: router({
    exportData: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const [
        userRows,
        profileRows,
        postRows,
        projectRows,
        submissionRows,
        notificationRows,
        enrollmentRows,
        communityMembershipRows,
        commonsMembershipRows,
        messageRows,
        savedItemRows,
        savedCollectionRows,
        supportTicketRows,
        legalAcceptanceRows,
        followRows,
        blockRows,
        notificationPrefRows,
        libraryShelfRows,
        offlineEntitlementRows,
        eventRegistrationRows,
        contestRegistrationRows,
      ] = await Promise.all([
        db.select().from(users).where(eq(users.id, ctx.user.id)).limit(1),
        db.select().from(profiles).where(eq(profiles.userId, ctx.user.id)).limit(1),
        db.select().from(posts).where(eq(posts.userId, ctx.user.id)),
        db.select().from(projects).where(eq(projects.userId, ctx.user.id)),
        db.select().from(practiceSubmissions).where(eq(practiceSubmissions.userId, ctx.user.id)),
        db.select().from(notifications).where(eq(notifications.userId, ctx.user.id)),
        db.select().from(enrollments).where(eq(enrollments.userId, ctx.user.id)),
        db.select().from(communityMemberships).where(eq(communityMemberships.userId, ctx.user.id)),
        db.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.userId, ctx.user.id)),
        db.select().from(messages).where(eq(messages.authorId, ctx.user.id)),
        db.select().from(savedItems).where(eq(savedItems.userId, ctx.user.id)),
        db.select().from(savedCollections).where(eq(savedCollections.userId, ctx.user.id)),
        db.select().from(supportTickets).where(eq(supportTickets.userId, ctx.user.id)),
        db.select().from(legalAcceptances).where(eq(legalAcceptances.userId, ctx.user.id)),
        db.select().from(userFollows).where(eq(userFollows.followerId, ctx.user.id)),
        db.select().from(userBlocks).where(eq(userBlocks.blockerId, ctx.user.id)),
        db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, ctx.user.id)).limit(1),
        db.select().from(libraryShelf).where(eq(libraryShelf.userId, ctx.user.id)),
        db.select().from(offlineEntitlements).where(eq(offlineEntitlements.userId, ctx.user.id)),
        db.select().from(eventRegistrations).where(eq(eventRegistrations.userId, ctx.user.id)),
        db.select().from(contestRegistrations).where(eq(contestRegistrations.userId, ctx.user.id)),
      ]);
      return {
        user: userRows[0] ?? null,
        profile: profileRows[0] ?? null,
        posts: postRows,
        projects: projectRows,
        submissions: submissionRows,
        notifications: notificationRows,
        enrollments: enrollmentRows,
        communityMemberships: communityMembershipRows,
        commonsCommunityMemberships: commonsMembershipRows,
        messages: messageRows,
        savedItems: savedItemRows,
        savedCollections: savedCollectionRows,
        supportTickets: supportTicketRows,
        legalAcceptances: legalAcceptanceRows,
        follows: followRows,
        blocks: blockRows,
        notificationPreferences: notificationPrefRows[0] ?? null,
        libraryShelf: libraryShelfRows,
        offlineEntitlements: offlineEntitlementRows,
        eventRegistrations: eventRegistrationRows,
        contestRegistrations: contestRegistrationRows,
        exportedAt: new Date().toISOString(),
      };
    }),

    deleteAccount: protectedProcedure.mutation(async ({ ctx }) => {
      const db = await requireDb();
      const [existing] = await db.select().from(users).where(eq(users.id, ctx.user.id)).limit(1);
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Account not found." });
      if (existing.deletedAt) throw new TRPCError({ code: "CONFLICT", message: "This account has already been deleted." });
      await db.transaction(async (tx) => {
        // Mark the account deleted first. Authentication middleware now rejects it.
        await tx.update(users).set({ deletedAt: new Date(), name: null, role: "user" }).where(eq(users.id, ctx.user.id));
        // Remove personal profile and ephemeral data, but preserve content ownership.
        await tx.delete(profiles).where(eq(profiles.userId, ctx.user.id));
        await tx.delete(notifications).where(eq(notifications.userId, ctx.user.id));
        await tx.delete(notificationPrefs).where(eq(notificationPrefs.userId, ctx.user.id));
        await tx.delete(authSessions).where(eq(authSessions.userId, ctx.user.id));
        await tx.delete(pushTokens).where(eq(pushTokens.userId, ctx.user.id));
        await tx.delete(communityMemberships).where(eq(communityMemberships.userId, ctx.user.id));
        await tx.delete(commonsCommunityMembers).where(eq(commonsCommunityMembers.userId, ctx.user.id));
        await tx.delete(channelMembers).where(eq(channelMembers.userId, ctx.user.id));
        await tx.delete(conversationMembers).where(eq(conversationMembers.userId, ctx.user.id));
        await tx.delete(eventRegistrations).where(eq(eventRegistrations.userId, ctx.user.id));
        await tx.delete(contestRegistrations).where(eq(contestRegistrations.userId, ctx.user.id));
        await tx.delete(kahootRegistrations).where(eq(kahootRegistrations.userId, ctx.user.id));
        await tx.delete(enrollments).where(eq(enrollments.userId, ctx.user.id));
        await tx.delete(courseEnrollments).where(eq(courseEnrollments.userId, ctx.user.id));
        await tx.delete(libraryShelf).where(eq(libraryShelf.userId, ctx.user.id));
        await tx.delete(offlineEntitlements).where(eq(offlineEntitlements.userId, ctx.user.id));
        await tx.delete(savedItems).where(eq(savedItems.userId, ctx.user.id));
        await tx.delete(savedCollections).where(eq(savedCollections.userId, ctx.user.id));
        await tx.delete(userFollows).where(or(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, ctx.user.id)));
        await tx.delete(userBlocks).where(or(eq(userBlocks.blockerId, ctx.user.id), eq(userBlocks.blockedId, ctx.user.id)));
        await tx.delete(typingIndicators).where(eq(typingIndicators.userId, ctx.user.id));
        await tx.delete(githubConnections).where(eq(githubConnections.userId, ctx.user.id));
        await tx.delete(githubOAuthStates).where(eq(githubOAuthStates.userId, ctx.user.id));
      });
      const { recordAuditEvent } = await import("./_core/auditLog");
      await recordAuditEvent({
        eventType: "account.deleted",
        actorId: ctx.user.id,
        targetId: String(ctx.user.id),
        outcome: "success",
        metadata: { deleted: true },
      });
      return { deleted: true } as const;
    }),

    rotateSession: protectedProcedure.mutation(async ({ ctx }) => {
      const authHeader = (ctx.req as { headers?: { authorization?: string } }).headers?.authorization;
      const bearer = typeof authHeader === "string" && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : undefined;
      const { currentSessionCookie } = await import("./_core/cookies");
      const token = bearer || currentSessionCookie(ctx.req as any);
      if (!token) throw new TRPCError({ code: "UNAUTHORIZED", message: "Missing session." });
      const { rotateSession } = await import("./_core/sessions");
      const newToken = await rotateSession(ctx.req as any, ctx.res as any, token);
      if (!newToken) throw new TRPCError({ code: "UNAUTHORIZED", message: "Session could not be rotated." });
      return { rotated: true, sessionToken: (ctx.req as { headers?: { "x-mangucodes-client"?: string } }).headers?.["x-mangucodes-client"] === "native" ? newToken : undefined };
    }),

    secureAccount: protectedProcedure.mutation(async ({ ctx }) => {
      const { revokeAllForUser } = await import("./_core/sessions");
      const revoked = await revokeAllForUser(ctx.user.id);
      const { recordAuditEvent } = await import("./_core/auditLog");
      await recordAuditEvent({ eventType: "account.secure", actorId: ctx.user.id, targetId: String(ctx.user.id), outcome: "success", requestId: (ctx.req as { requestId?: string }).requestId ?? null, metadata: { revoked } });
      return { secured: true, revoked };
    }),

    markCompromised: adminProcedure.input(z.object({ userId: z.number().int(), reason: z.string().optional() })).mutation(async ({ ctx, input }) => {
      const { markAccountCompromised } = await import("./_core/accountSecurity");
      return markAccountCompromised(input.userId, input.reason, ctx.user.id);
    }),

    lockAccount: adminProcedure.input(z.object({ userId: z.number().int(), reason: z.string().optional() })).mutation(async ({ ctx, input }) => {
      const { lockAccount } = await import("./_core/accountSecurity");
      return lockAccount(input.userId, input.reason, ctx.user.id);
    }),

    unlockAccount: adminProcedure.input(z.object({ userId: z.number().int() })).mutation(async ({ ctx, input }) => {
      const { unlockAccount } = await import("./_core/accountSecurity");
      return unlockAccount(input.userId, ctx.user.id);
    }),

    totpStatus: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const [row] = await db.select({ totpEnabled: users.totpEnabled }).from(users).where(eq(users.id, ctx.user.id)).limit(1);
      return { enabled: !!row?.totpEnabled };
    }),

    totpSetup: protectedProcedure.mutation(async ({ ctx }) => {
      const db = await requireDb();
      const { generateTotpSecret, otpAuthUri } = await import("./_core/totp");
      const secret = generateTotpSecret();
      await db.update(users).set({ totpSecret: secret, totpEnabled: false, updatedAt: new Date() }).where(eq(users.id, ctx.user.id));
      const uri = otpAuthUri(secret, ctx.user.email || String(ctx.user.id));
      const QRCode = await import("qrcode");
      const qrDataUrl = await QRCode.toDataURL(uri);
      return { secret, otpAuthUri: uri, qrDataUrl };
    }),

    totpEnable: protectedProcedure.input(z.object({ token: z.string() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const [row] = await db.select({ totpSecret: users.totpSecret }).from(users).where(eq(users.id, ctx.user.id)).limit(1);
      if (!row?.totpSecret) throw new TRPCError({ code: "BAD_REQUEST", message: "TOTP setup was not started." });
      const { verifyTotp } = await import("./_core/totp");
      if (!verifyTotp(row.totpSecret, input.token)) throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid verification code." });
      await db.update(users).set({ totpEnabled: true, updatedAt: new Date() }).where(eq(users.id, ctx.user.id));
      return { enabled: true };
    }),

    totpDisable: protectedProcedure.input(z.object({ token: z.string() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const [row] = await db.select({ totpSecret: users.totpSecret, totpEnabled: users.totpEnabled }).from(users).where(eq(users.id, ctx.user.id)).limit(1);
      if (!row?.totpEnabled || !row.totpSecret) throw new TRPCError({ code: "BAD_REQUEST", message: "TOTP is not enabled." });
      const { verifyTotp } = await import("./_core/totp");
      if (!verifyTotp(row.totpSecret, input.token)) throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid verification code." });
      await db.update(users).set({ totpSecret: null, totpEnabled: false, updatedAt: new Date() }).where(eq(users.id, ctx.user.id));
      return { enabled: false };
    }),

    registerPushToken: protectedProcedure.input(z.object({ token: z.string().min(10), platform: z.string().optional() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const existing = await db.select().from(pushTokens).where(eq(pushTokens.token, input.token)).limit(1);
      if (existing.length) {
        await db.update(pushTokens).set({ userId: ctx.user.id, platform: input.platform || existing[0].platform, updatedAt: new Date() }).where(eq(pushTokens.token, input.token));
      } else {
        await db.insert(pushTokens).values({ userId: ctx.user.id, token: input.token, platform: input.platform || "unknown" });
      }
      return { registered: true };
    }),

    unregisterPushToken: protectedProcedure.input(z.object({ token: z.string() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.delete(pushTokens).where(and(eq(pushTokens.token, input.token), eq(pushTokens.userId, ctx.user.id)));
      return { unregistered: true };
    }),
  }),

  profile: router({
    me: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const profile = await getProfileFor(db, ctx.user.id);
      if (!profile) return null;
      const engagement = await engagementFor(db, ctx.user.id, profile.dailyGoal);
      return { profile: profileDto(profile), engagement };
    }),

    create: protectedProcedure
      .input(
        z.object({
          displayName: z.string().trim().min(2).max(60),
          username: z
            .string()
            .trim()
            .toLowerCase()
            .min(3)
            .max(30)
            .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers or underscores."),
          bio: z.string().trim().max(240).optional(),
          skillLevel: z.enum(["beginner", "developing", "intermediate", "advanced", "expert"]).default("beginner"),
          interests: z.string().trim().max(200).optional(),
          avatar: z.string().max(24).default("bot"),
          dailyGoal: z.number().int().min(1).max(5).default(1),
          admissionNumber: z.string().trim().optional(),
          form: z.string().trim().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const existing = await getProfileFor(db, ctx.user.id);
        if (existing?.onboarded) {
          throw new TRPCError({ code: "CONFLICT", message: "You already have a profile." });
        }
        const taken = await db.select().from(profiles).where(eq(profiles.username, input.username)).limit(1);
        if (taken.some((profile) => profile.userId !== ctx.user.id)) {
          throw new TRPCError({ code: "CONFLICT", message: "That username is taken. Try another." });
        }
        const existingProfile = await getProfileFor(db, ctx.user.id);
        let admissionNumber: string | null = existingProfile?.admissionNumber ?? null;
        if (input.admissionNumber !== undefined) {
          admissionNumber = normalizeAdmissionNumber(input.admissionNumber);
          const admissionError = admissionNumberError(admissionNumber);
          if (admissionError) throw new TRPCError({ code: "BAD_REQUEST", message: admissionError });
          const admissionTaken = await db.select().from(profiles).where(eq(profiles.admissionNumber, admissionNumber)).limit(1);
          if (admissionTaken.some((profile) => profile.userId !== ctx.user.id)) {
            throw new TRPCError({ code: "CONFLICT", message: "That admission number is taken. Try another." });
          }
        }
        let form: FormOption | null = (existingProfile?.form as FormOption | null) ?? null;
        if (input.form !== undefined) {
          const normalizedForm = normalizeForm(input.form);
          if (!isValidForm(normalizedForm)) throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a valid Form." });
          form = normalizedForm;
        }
        const profileValues = {
          userId: ctx.user.id, displayName: input.displayName, username: input.username,
          bio: input.bio ?? null, skillLevel: input.skillLevel, interests: input.interests ?? null,
          avatar: input.avatar, dailyGoal: input.dailyGoal, onboarded: true,
          admissionNumber, form,
        };
        if (existing) await db.update(profiles).set(profileValues).where(eq(profiles.userId, ctx.user.id));
        else await db.insert(profiles).values(profileValues);
        await db.insert(notifications).values({
          userId: ctx.user.id,
          title: "Welcome to ManguCodes",
          body: "Your profile is ready. Start with a learning path, solve a problem, or say hello in The Lab.",
          kind: "system",
          link: "/learn",
        });
        const profile = await getProfileFor(db, ctx.user.id);
        return profile ? profileDto(profile) : null;
      }),

    update: protectedProcedure
      .input(
        z.object({
          displayName: z.string().trim().min(2).max(60).optional(),
          bio: z.string().trim().max(240).optional(),
          skillLevel: z.enum(["beginner", "developing", "intermediate", "advanced", "expert"]).optional(),
          interests: z.string().trim().max(200).optional(),
          avatar: z.string().max(24).optional(),
          dailyGoal: z.number().int().min(1).max(5).optional(),
          admissionNumber: z.string().trim().optional(),
          form: z.string().trim().optional(),
          isPrivate: z.boolean().optional(),
          feedPosts: z.boolean().optional(),
          feedProjects: z.boolean().optional(),
          feedLessons: z.boolean().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const set: Record<string, unknown> = {};
        if (input.isPrivate !== undefined) set.isPrivate = input.isPrivate;
        if (input.feedPosts !== undefined) set.feedPosts = input.feedPosts;
        if (input.feedProjects !== undefined) set.feedProjects = input.feedProjects;
        if (input.feedLessons !== undefined) set.feedLessons = input.feedLessons;
        if (input.displayName !== undefined) set.displayName = input.displayName;
        if (input.bio !== undefined) set.bio = input.bio;
        if (input.skillLevel !== undefined) set.skillLevel = input.skillLevel;
        if (input.interests !== undefined) set.interests = input.interests;
        if (input.avatar !== undefined) set.avatar = input.avatar;
        if (input.dailyGoal !== undefined) set.dailyGoal = input.dailyGoal;
        if (input.admissionNumber !== undefined) {
          const admissionNumber = normalizeAdmissionNumber(input.admissionNumber);
          const admissionError = admissionNumberError(admissionNumber);
          if (admissionError) throw new TRPCError({ code: "BAD_REQUEST", message: admissionError });
          const taken = await db.select().from(profiles).where(eq(profiles.admissionNumber, admissionNumber)).limit(1);
          if (taken.some((profile) => profile.userId !== ctx.user.id)) throw new TRPCError({ code: "CONFLICT", message: "That admission number is taken. Try another." });
          set.admissionNumber = admissionNumber;
        }
        if (input.form !== undefined) {
          const normalizedForm = normalizeForm(input.form);
          if (!isValidForm(normalizedForm)) throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a valid Form." });
          set.form = normalizedForm;
        }
        if (Object.keys(set).length === 0) return null;
        await db.update(profiles).set(set).where(eq(profiles.userId, ctx.user.id));
        const profile = await getProfileFor(db, ctx.user.id);
        return profile ? profileDto(profile) : null;
      }),

    public: publicProcedure.input(z.object({ username: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      const profile = rows[0];
      if (!profile) return null;
      const engagement = await engagementFor(db, profile.userId, profile.dailyGoal);
      // A private profile shows its work, bio and interests only to itself
      // and accepted followers. All follow the same rule so the page stays
      // consistent.
      let canSeeWork = !profile.isPrivate || ctx.user?.id === profile.userId;
      if (profile.isPrivate && ctx.user && !canSeeWork) {
        const accepted = await db
          .select({ id: userFollows.id })
          .from(userFollows)
          .where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, profile.userId), eq(userFollows.status, "accepted")))
          .limit(1);
        canSeeWork = accepted.length > 0;
      }
      const [recentPosts, recentProjects] = canSeeWork
        ? await Promise.all([
            db.select().from(posts).where(eq(posts.userId, profile.userId)).orderBy(desc(posts.createdAt)).limit(4),
            db.select().from(projects).where(eq(projects.userId, profile.userId)).orderBy(desc(projects.createdAt)).limit(4),
          ])
        : [[], []];
      const dto = profileDto(profile);
      return {
        profile: canSeeWork ? dto : { ...dto, bio: null, interests: null },
        engagement: {
          xp: engagement.xp,
          level: engagement.level,
          streak: engagement.streak,
          acceptedCount: engagement.acceptedCount,
          earnedCount: engagement.earnedCount,
          achievements: engagement.achievements,
        },
        posts: recentPosts.map((post) => ({ id: post.id, title: post.title, kind: post.kind, createdAt: post.createdAt })),
        projects: recentProjects.map((project) => ({ id: project.id, title: project.title, slug: project.slug, summary: project.summary, status: project.status })),
      };
    }),
  }),

  home: router({
    dashboard: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      // One database round trip costs about 150 ms and the statements of one
      // transaction share one connection, so the call is kept to a handful of
      // statements. Every table read here is public data or the member's own
      // rows, so the call opens no service window.
      const now = new Date();
      const [profileResult, engagementRaw, continueResult, publicHome] = await Promise.all([
        // Profile, unread badge and following count in one statement.
        db.execute(sql`
          select p.*,
            (select count(*)::int from notifications n where n."userId" = ${ctx.user.id} and n."read" = false) as "__unread",
            (select count(*)::int from social_follows f where f."followerId" = ${ctx.user.id} and f.status = 'accepted') as "__following"
          from profiles p where p."userId" = ${ctx.user.id} limit 1
        `),
        // The goal is filled in from the profile below, so the read can start
        // at the same time as the profile read.
        engagementFor(db, ctx.user.id, 1, false),
        // The latest enrolment and its lessons with a done flag, in one read.
        db.execute(sql`
          select p.slug as "pathSlug", p.title as "pathTitle", p.subject as "subject",
                 l.slug as "lessonSlug", l.title as "lessonTitle", l."estMinutes" as "estMinutes",
                 (lp.id is not null) as done
          from enrollments e
          join learning_paths p on p.id = e."pathId"
          left join lessons l on l."pathId" = e."pathId"
          left join lesson_progress lp on lp."lessonId" = l.id and lp."userId" = e."userId"
          where e."userId" = ${ctx.user.id}
            and e."pathId" = (select e2."pathId" from enrollments e2 where e2."userId" = ${ctx.user.id} order by e2."createdAt" desc limit 1)
          order by l."sortOrder"
        `),
        // The parts every member sees. They are cached for a minute, so most
        // loads read nothing for them.
        cachedAggregate("home:public", async () => {
          const [contestRows, eventRows, feedRows, announcementRows] = await Promise.all([
            db
              .select()
              .from(contests)
              .where(and(eq(contests.status, "scheduled"), gte(contests.startsAt, now)))
              .orderBy(asc(contests.startsAt))
              .limit(1),
            db
              .select()
              .from(clubEvents)
              .where(and(eq(clubEvents.status, "scheduled"), gte(clubEvents.startsAt, now)))
              .orderBy(asc(clubEvents.startsAt))
              .limit(2),
            db
              .select({ post: posts, author: publicAuthor })
              .from(posts)
              .innerJoin(profiles, eq(posts.userId, profiles.userId))
              .orderBy(desc(posts.createdAt))
              .limit(8),
            db
              .select({ post: posts, author: publicAuthor })
              .from(posts)
              .innerJoin(profiles, eq(posts.userId, profiles.userId))
              .where(eq(posts.kind, "announcement"))
              .orderBy(desc(posts.createdAt))
              .limit(2),
          ]);
          const ids = feedRows.map((row) => row.post.id);
          let counts: Array<{ kind: string; postId: number; total: number }> = [];
          if (ids.length) {
            const voteIds = sql.join(ids.map((id) => sql`${id}`), sql`, `);
            const commentIds = sql.join(ids.map((id) => sql`${id}`), sql`, `);
            const countResult = (await withServiceAccess(() =>
              db.execute(sql`
                select 'vote' as kind, "postId", coalesce(sum(value), 0)::int as total
                  from post_votes where "postId" in (${voteIds}) group by "postId"
                union all
                select 'comment' as kind, "postId", count(*)::int as total
                  from comments where "postId" in (${commentIds}) group by "postId"
              `),
            )) as unknown as { rows?: Array<{ kind: string; postId: number; total: number }> };
            counts = countResult.rows ?? [];
          }
          return {
            contest: contestRows[0] ?? null,
            events: eventRows,
            feed: feedRows,
            announcements: announcementRows,
            counts,
          };
        }),
      ]);

      const rawProfile =
        ((profileResult as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0] ?? null;
      const profile = rawProfile ? (rawProfile as unknown as typeof profiles.$inferSelect) : null;
      const unread = Number(rawProfile?.__unread ?? 0);
      const followingCount = Number(rawProfile?.__following ?? 0);

      const engagement = engagementRaw ? { ...engagementRaw } : null;
      if (engagement && profile) {
        engagement.goal = profile.dailyGoal;
        engagement.goalMet = engagement.todayCount >= engagement.goal;
      }

      const continueRows =
        (continueResult as unknown as {
          rows?: Array<{
            pathSlug: string;
            pathTitle: string;
            subject: string;
            lessonSlug: string | null;
            lessonTitle: string | null;
            estMinutes: number | null;
            done: boolean;
          }>;
        }).rows ?? [];
      let continuePath = null;
      if (continueRows[0]) {
        const first = continueRows[0];
        const next = continueRows.find((row) => row.lessonSlug && !row.done);
        continuePath = {
          slug: first.pathSlug,
          title: first.pathTitle,
          subject: first.subject,
          completed: continueRows.filter((row) => row.lessonSlug && row.done).length,
          total: continueRows.filter((row) => row.lessonSlug).length,
          nextLesson: next ? { slug: next.lessonSlug as string, title: next.lessonTitle as string, estMinutes: next.estMinutes ?? 0 } : null,
        };
      }

      const votes = new Map<number, number>();
      const commentCounts = new Map<number, number>();
      for (const row of publicHome.counts) {
        if (row.kind === "vote") votes.set(row.postId, Number(row.total));
        else commentCounts.set(row.postId, Number(row.total));
      }
      const trending = publicHome.feed
        .map((row) => ({
          ...row,
          score: hotScore(row.post, votes.get(row.post.id) ?? 0, commentCounts.get(row.post.id) ?? 0),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      return {
        profile: profile ? profileDto(profile) : null,
        engagement,
        continuePath,
        contest: publicHome.contest,
        events: publicHome.events,
        trending: trending.map((row) => ({
          id: row.post.id,
          title: row.post.title,
          kind: row.post.kind,
          createdAt: row.post.createdAt,
          author: row.author,
          voteCount: votes.get(row.post.id) ?? 0,
          commentCount: commentCounts.get(row.post.id) ?? 0,
        })),
        announcements: publicHome.announcements.map((row) => ({
          id: row.post.id,
          title: row.post.title,
          author: row.author,
          createdAt: row.post.createdAt,
        })),
        unread,
        followingCount,
      };
    }),
  }),

  learn: router({
    paths: publicProcedure.query(async () => {
      const db = await requireDb();
      const [pathRows, lessonCounts, enrolledCounts] = await Promise.all([
        db.select().from(learningPaths).where(eq(learningPaths.status, "published")).orderBy(asc(learningPaths.sortOrder)),
        db.select({ pathId: lessons.pathId, c: count() }).from(lessons).where(eq(lessons.status, "published")).groupBy(lessons.pathId),
        cachedAggregate("learn:enrolled-counts", () =>
          withServiceAccess(async () => await db.select({ pathId: enrollments.pathId, c: count() }).from(enrollments).groupBy(enrollments.pathId)),
        ),
      ]);
      const lessonMap = new Map(lessonCounts.map((row) => [row.pathId, Number(row.c)]));
      const enrolledMap = new Map(enrolledCounts.map((row) => [row.pathId, Number(row.c)]));
      return pathRows.map((path) => ({
        ...path,
        lessonsCount: lessonMap.get(path.id) ?? 0,
        enrolledCount: enrolledMap.get(path.id) ?? 0,
      }));
    }),

    path: publicProcedure.input(z.object({ slug: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(learningPaths).where(eq(learningPaths.slug, input.slug)).limit(1);
      const path = rows[0];
      if (!path) return null;
      const [lessonRows, enrolledRows] = await Promise.all([
        db.select().from(lessons).where(and(eq(lessons.pathId, path.id), eq(lessons.status, "published"))).orderBy(asc(lessons.sortOrder)),
        withServiceAccess(async () => await db.select({ c: count() }).from(enrollments).where(eq(enrollments.pathId, path.id))),
      ]);
      let completed: number[] = [];
      let enrolled = false;
      if (ctx.user) {
        const [progressRows, enrollmentRows] = await Promise.all([
          db.select().from(lessonProgress).where(and(eq(lessonProgress.userId, ctx.user.id), eq(lessonProgress.pathId, path.id))),
          db.select().from(enrollments).where(and(eq(enrollments.userId, ctx.user.id), eq(enrollments.pathId, path.id))).limit(1),
        ]);
        completed = progressRows.map((row) => row.lessonId);
        enrolled = enrollmentRows.length > 0;
      }
      return {
        ...path,
        lessons: lessonRows.map((lesson) => ({
          id: lesson.id,
          title: lesson.title,
          slug: lesson.slug,
          sortOrder: lesson.sortOrder,
          estMinutes: lesson.estMinutes,
          done: completed.includes(lesson.id),
        })),
        completedCount: completed.length,
        enrolled,
        enrolledCount: Number(enrolledRows[0]?.c ?? 0),
      };
    }),

    lesson: publicProcedure.input(z.object({ pathSlug: z.string(), lessonSlug: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const pathRows = await db.select().from(learningPaths).where(eq(learningPaths.slug, input.pathSlug)).limit(1);
      const path = pathRows[0];
      if (!path) return null;
      const lessonRows = await db
        .select()
        .from(lessons)
        .where(and(eq(lessons.pathId, path.id), eq(lessons.slug, input.lessonSlug)))
        .limit(1);
      const lesson = lessonRows[0];
      if (!lesson) return null;
      const allLessons = await db.select().from(lessons).where(eq(lessons.pathId, path.id)).orderBy(asc(lessons.sortOrder));
      const index = allLessons.findIndex((row) => row.id === lesson.id);
      let done = false;
      if (ctx.user) {
        const progressRows = await db
          .select()
          .from(lessonProgress)
          .where(and(eq(lessonProgress.userId, ctx.user.id), eq(lessonProgress.lessonId, lesson.id)))
          .limit(1);
        done = progressRows.length > 0;
      }
      return {
        lesson,
        path: { id: path.id, title: path.title, slug: path.slug, accent: path.accent },
        prev: index > 0 ? allLessons[index - 1] : null,
        next: index >= 0 && index < allLessons.length - 1 ? allLessons[index + 1] : null,
        done,
      };
    }),

    enroll: protectedProcedure.input(z.object({ pathId: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.insert(enrollments).values({ userId: ctx.user.id, pathId: input.pathId }).onConflictDoUpdate({ target: [enrollments.userId, enrollments.pathId], set: { userId: ctx.user.id } });
      return { enrolled: true };
    }),

    completeLesson: protectedProcedure
      .input(z.object({ pathId: z.number().int(), lessonId: z.number().int() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const lessonRows = await db
          .select()
          .from(lessons)
          .where(and(eq(lessons.id, input.lessonId), eq(lessons.pathId, input.pathId)))
          .limit(1);
        if (!lessonRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Lesson not found." });
        await db.insert(enrollments).values({ userId: ctx.user.id, pathId: input.pathId }).onConflictDoUpdate({ target: [enrollments.userId, enrollments.pathId], set: { userId: ctx.user.id } });
        const existing = await db
          .select()
          .from(lessonProgress)
          .where(and(eq(lessonProgress.userId, ctx.user.id), eq(lessonProgress.lessonId, input.lessonId)))
          .limit(1);
        if (existing.length) return { alreadyDone: true, xpGained: 0, xp: XP_RULES.lesson };
        await withServiceAccess(async () => await db.insert(lessonProgress).values({ userId: ctx.user.id, pathId: input.pathId, lessonId: input.lessonId }));
        const award = await awardXp({
          userId: ctx.user.id,
          activityType: "lesson_complete",
          activityRef: String(input.lessonId),
          amount: XP_RULES.lesson,
          category: "learning",
          idempotencyKey: `lesson:${ctx.user.id}:${input.lessonId}`,
        });
        const engagement = await engagementFor(db, ctx.user.id);
        return { alreadyDone: false, xpGained: award.xpGained, xp: engagement.xp, level: engagement.level, streak: engagement.streak };
      }),

    /** A mentor or admin attaches one video to a lesson. */
    setVideo: protectedProcedure
      .input(z.object({ lessonId: z.number().int(), videoUrl: z.string().trim().max(500).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const profile = await getProfileFor(db, ctx.user.id);
        const mayEdit = ctx.user.role === "admin" || profile?.staffRole === "mentor";
        if (!mayEdit) throw new TRPCError({ code: "FORBIDDEN", message: "Only a mentor can add a lesson video." });
        const rows = await db.select().from(lessons).where(eq(lessons.id, input.lessonId)).limit(1);
        if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Lesson not found." });
        const raw = (input.videoUrl ?? "").trim();
        if (raw && !/^https:\/\//.test(raw)) throw new TRPCError({ code: "BAD_REQUEST", message: "Use an https video link." });
        let provider: "youtube" | "vimeo" | "file" | null = null;
        if (raw) {
          if (/youtu\.?be/i.test(raw)) provider = "youtube";
          else if (/vimeo\.com/i.test(raw)) provider = "vimeo";
          else provider = "file";
        }
        await db.update(lessons).set({ videoUrl: raw || null, videoProvider: provider }).where(eq(lessons.id, input.lessonId));
        return { videoUrl: raw || null, videoProvider: provider };
      }),

    myLearning: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db
        .select({ enrollment: enrollments, path: learningPaths })
        .from(enrollments)
        .innerJoin(learningPaths, eq(enrollments.pathId, learningPaths.id))
        .where(eq(enrollments.userId, ctx.user.id))
        .orderBy(desc(enrollments.createdAt));
      if (rows.length === 0) return [];
      // Two reads cover every enrolled path. The old loop read lessons and
      // progress once per path, which cost two round trips for each one.
      const pathIds = rows.map((row) => row.path.id);
      const [lessonRows, progressRows] = await Promise.all([
        db.select().from(lessons).where(inArray(lessons.pathId, pathIds)).orderBy(asc(lessons.sortOrder)),
        db
          .select()
          .from(lessonProgress)
          .where(and(eq(lessonProgress.userId, ctx.user.id), inArray(lessonProgress.pathId, pathIds))),
      ]);
      const result = [];
      for (const row of rows) {
        const lessonsOfPath = lessonRows.filter((lesson) => lesson.pathId === row.path.id);
        const done = new Set(progressRows.filter((item) => item.pathId === row.path.id).map((item) => item.lessonId));
        const next = lessonsOfPath.find((lesson) => !done.has(lesson.id));
        result.push({
          path: { id: row.path.id, slug: row.path.slug, title: row.path.title, subject: row.path.subject, accent: row.path.accent },
          completed: done.size,
          total: lessonsOfPath.length,
          next: next ? { slug: next.slug, title: next.title } : null,
        });
      }
      return result;
    }),
  }),

  practice: router({
    problems: publicProcedure
      .input(z.object({ platform: z.enum(["all", "mangucodes", "codeforces", "leetcode"]).optional(), topic: z.string().optional(), difficulty: z.enum(["easy", "medium", "hard"]).optional(), q: z.string().optional(), page: z.number().int().min(1).default(1), limit: z.number().int().min(1).max(50).default(30) }).optional())
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const conditions = [eq(problems.status, "published")];
        if (input?.platform && input.platform !== "all") conditions.push(eq(problems.platform, input.platform));
        if (input?.topic && input.topic !== "all") conditions.push(or(eq(problems.topic, input.topic), ilike(problems.categories, `%"${input.topic}"%`))!);
        if (input?.difficulty) conditions.push(eq(problems.difficulty, input.difficulty));
        if (input?.q) conditions.push(or(ilike(problems.title, `%${input.q}%`), ilike(problems.topic, `%${input.q}%`), ilike(problems.categories, `%${input.q}%`), ilike(problems.externalId, `%${input.q}%`))!);
        const where = and(...conditions);
        const { page, pageSize, offset } = normalizePage({ page: input?.page, pageSize: input?.limit }, 30, 50);
        const [totalRows, rows, subs, topicRows] = await Promise.all([
          db.select({ total: count() }).from(problems).where(where),
          db
          .select({
            id: problems.id,
            title: problems.title,
            slug: problems.slug,
            topic: problems.topic,
            platform: problems.platform,
            externalUrl: problems.externalUrl,
            externalId: problems.externalId,
            sourceRating: problems.sourceRating,
            difficulty: problems.difficulty,
            contestId: problems.contestId,
          })
          .from(problems)
          .where(where)
          .orderBy(asc(problems.id))
          .limit(pageSize)
          .offset(offset),
          ctx.user
            ? db
                .select({ problemId: practiceSubmissions.problemId, status: practiceSubmissions.status })
                .from(practiceSubmissions)
                .where(eq(practiceSubmissions.userId, ctx.user.id))
            : Promise.resolve([] as { problemId: number; status: string }[]),
          // The topic list is the same for every visitor and changes only when
          // problems change. It used to re-read 15,000 rows on every load.
          cachedAggregate(`practice:topics:${input?.platform ?? "all"}`, () =>
            db
              .select({ topic: problems.topic, categories: problems.categories })
              .from(problems)
              .where(and(eq(problems.status, "published"), ...(input?.platform && input.platform !== "all" ? [eq(problems.platform, input.platform)] : [])))
              .orderBy(asc(problems.topic)),
          ),
        ]);
        const totalRow = totalRows[0];
        const solved = new Set(subs.filter((s) => s.status === "reviewed").map((s) => s.problemId));
        const attempted = new Set(subs.map((s) => s.problemId));
        const topics = Array.from(new Set(topicRows.flatMap((row) => {
          try { return [row.topic, ...JSON.parse(row.categories ?? "[]") as string[]]; } catch { return [row.topic]; }
        }))).sort((a, b) => a.localeCompare(b));
        const pageResult = toPage(
          rows.map((row) => ({ ...row, solved: solved.has(row.id), attempted: attempted.has(row.id) })),
          Number(totalRow?.total ?? 0),
          page,
          pageSize,
        );
        return {
          problems: pageResult.items,
          topics,
          solvedCount: solved.size,
          total: pageResult.total,
          page: pageResult.page,
          pages: pageResult.totalPages,
        };
      }),

    problem: publicProcedure.input(z.object({ slug: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(problems).where(eq(problems.slug, input.slug)).limit(1);
      const problem = rows[0];
      if (!problem) return null;
      let submissions: Array<typeof practiceSubmissions.$inferSelect> = [];
      if (ctx.user) {
        submissions = await db
          .select()
          .from(practiceSubmissions)
          .where(and(eq(practiceSubmissions.userId, ctx.user.id), eq(practiceSubmissions.problemId, problem.id)))
          .orderBy(desc(practiceSubmissions.createdAt))
          .limit(10);
      }
      const { testCases: _hidden, ...safe } = problem;
      return {
        problem: safe,
        submissions,
        solved: submissions.some((submission) => submission.status === "reviewed"),
        languages: SUPPORTED_LANGUAGES,
      };
    }),

    submit: verifiedProcedure
      .input(
        z.object({
          problemId: z.number().int(),
          language: z.string().min(1).max(24),
          code: z.string().min(1).max(20000),
          link: z.string().url().max(500).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        if (!SUPPORTED_LANGUAGES.includes(input.language)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "That language is not supported." });
        }
        const cooldownKey = `${ctx.user.id}:${input.problemId}`;
        const last = submitCooldowns.get(cooldownKey) ?? 0;
        if (Date.now() - last < 20_000) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Give the judge a moment before submitting again." });
        }
        submitCooldowns.set(cooldownKey, Date.now());

        const rows = await db.select().from(problems).where(eq(problems.id, input.problemId)).limit(1);
        const problem = rows[0];
        if (!problem) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
        if (problem.platform !== "mangucodes") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "External problems are opened on their original platform and cannot be submitted to the ManguCodes judge." });
        }

        const [inserted] = await withServiceAccess(async () => await db
          .insert(practiceSubmissions)
          .values({
            userId: ctx.user.id,
            problemId: problem.id,
            problemTitle: problem.title,
            language: input.language,
            code: input.code,
            link: input.link ?? null,
            status: "pending_review",
          })
          .returning());

        const judgeStartedAt = Date.now();
        const result = await judgeCode({ language: input.language, code: input.code, testCases: problem.testCases });
        const judgeDurationMs = Date.now() - judgeStartedAt;
        const status = result.verdict === "passed" || result.verdict === "no_tests" ? "reviewed" : "needs_revision";

        // One sandbox row per judge run. Only values the judge reported are stored.
        try {
          const timedOut = [...result.results].some((r) => (r.status ?? "").toLowerCase().includes("time limit"));
          await db.insert(sandboxExecutions).values({
            submissionId: inserted.id,
            language: input.language,
            status: result.verdict === "unavailable" ? "error" : timedOut ? "timeout" : "ok",
            durationMs: judgeDurationMs,
          });
        } catch (e) {
          console.warn("[judge] failed to record sandbox execution", e);
        }

        // Record an audit row in the new judge schema.
        try {
          const db2 = await requireDb();
          const detection = detectQuestionType({ questionText: problem.statement ?? "", hasTestCases: Boolean(problem.testCases), hasCode: true, language: input.language });
          const audit = buildAuditRecord({
            submissionId: inserted.id,
            questionId: problem.id,
            modelIdentifier: "judge0",
            questionType: detection.questionType,
            route: detection.route,
            totalScore: result.score ?? (result.verdict === "no_tests" ? 100 : 0),
            maxScore: 100,
            validationFlags: result.results ?? [],
          });
          await db2.insert(judgeEvaluations).values({
            submissionId: audit.submissionId,
            questionId: audit.questionId,
            evaluationVersion: audit.evaluationVersion,
            modelIdentifier: audit.modelIdentifier,
            questionType: audit.questionType,
            route: audit.route,
            deterministicResults: result.results ?? [],
            criterionScores: null,
            totalScore: audit.totalScore,
            maxScore: audit.maxScore,
            validationFlags: audit.validationFlags as any,
            shadow: false,
          });
        } catch (e) {
          console.warn("[judge] failed to record evaluation row", e);
        }
        await db
          .update(practiceSubmissions)
          .set({
            status,
            feedback: result.summary,
            score: result.score ?? (result.verdict === "no_tests" ? 100 : 0),
            passed: result.passed,
            total: result.total,
            // Public evidence only: the coach uses it later without re-running the judge.
            judgeResult: publicJudgeEvidence(result),
          })
          .where(eq(practiceSubmissions.id, inserted.id));

        if (status === "reviewed") {
          await awardXp({
            userId: ctx.user.id,
            activityType: "problem_accepted",
            activityRef: String(problem.id),
            amount: XP_RULES.problem,
            category: "practice",
            idempotencyKey: `problem_submission:${inserted.id}`,
          });
        }
        const engagement = await engagementFor(db, ctx.user.id);
        return {
          submissionId: inserted.id,
          result,
          status,
          xp: engagement.xp,
          level: engagement.level,
        };
      }),

    /** Teaching-first AI help for one attempt. The judge remains the source of truth. */
    assist: protectedProcedure
      .input(
        z.object({
          problemId: z.number().int(),
          language: z.string().min(1).max(24),
          code: z.string().min(1).max(20000),
          mode: z.enum(CODE_HELP_MODES),
          submissionId: z.number().int().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await enforceAiLimits(ctx.user.id, ctx.res);
        if (!SUPPORTED_LANGUAGES.includes(input.language)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "That language is not supported." });
        }

        const rows = await db.select().from(problems).where(eq(problems.id, input.problemId)).limit(1);
        const problem = rows[0];
        if (!problem) throw new TRPCError({ code: "NOT_FOUND", message: "Problem not found." });
        if (problem.platform !== "mangucodes") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "The coach only reviews problems you can solve here." });
        }

        let evidence: JudgeEvidence | null = null;
        if (input.submissionId) {
          const [submission] = await db
            .select({
              userId: practiceSubmissions.userId,
              problemId: practiceSubmissions.problemId,
              judgeResult: practiceSubmissions.judgeResult,
            })
            .from(practiceSubmissions)
            .where(eq(practiceSubmissions.id, input.submissionId))
            .limit(1);
          if (submission && submission.userId === ctx.user.id && submission.problemId === problem.id) {
            evidence = (submission.judgeResult as JudgeEvidence | null) ?? null;
          }
        }

        const needsRun =
          !evidence && input.mode !== "hint" && input.mode !== "explain";
        if (needsRun) {
          const key = `${ctx.user.id}:${problem.id}`;
          const last = assistJudgeCooldowns.get(key) ?? 0;
          if (Date.now() - last < 15_000) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "The coach just checked this code. Wait a few seconds." });
          }
          assistJudgeCooldowns.set(key, Date.now());
          evidence = publicJudgeEvidence(
            await judgeCode({ language: input.language, code: input.code, testCases: problem.testCases }),
          );
        }

        try {
          const outcome = await generateCodeHelp({
            mode: input.mode,
            language: input.language,
            code: input.code,
            problem: {
              title: problem.title,
              topic: problem.topic,
              difficulty: problem.difficulty,
              statement: problem.statement,
              inputSpec: problem.inputSpec,
              outputSpec: problem.outputSpec,
              constraints: problem.constraints,
              examples: problem.examples,
            },
            evidence,
          });
          recordTokenUsage(ctx.user.id, outcome.usage.totalTokens);
          return {
            content: outcome.content,
            model: outcome.model,
            mode: input.mode,
            fallback: outcome.fallbackUsed,
            truncated: outcome.truncated,
            evidence: evidence
              ? { verdict: evidence.verdict, passed: evidence.passed, total: evidence.total, summary: evidence.summary }
              : null,
          };
        } catch (error) {
          throw toTrpcAiError(error);
        }
      }),

    submissions: protectedProcedure
      .input(z.object({ problemId: z.number().int().optional() }).optional())
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const conditions = [eq(practiceSubmissions.userId, ctx.user.id)];
        if (input?.problemId) conditions.push(eq(practiceSubmissions.problemId, input.problemId));
        return db
          .select({
            id: practiceSubmissions.id,
            userId: practiceSubmissions.userId,
            problemId: practiceSubmissions.problemId,
            problemTitle: practiceSubmissions.problemTitle,
            language: practiceSubmissions.language,
            code: practiceSubmissions.code,
            link: practiceSubmissions.link,
            status: practiceSubmissions.status,
            feedback: practiceSubmissions.feedback,
            score: practiceSubmissions.score,
            passed: practiceSubmissions.passed,
            total: practiceSubmissions.total,
            createdAt: practiceSubmissions.createdAt,
            problemSlug: problems.slug,
          })
          .from(practiceSubmissions)
          .innerJoin(problems, eq(practiceSubmissions.problemId, problems.id))
          .where(and(...conditions))
          .orderBy(desc(practiceSubmissions.createdAt))
          .limit(50);
      }),

    leaderboard: publicProcedure.query(async () => {
      const db = await requireDb();
      const [profileRows, lessonRows, submissionRows, projectRows, postRows, answerRows] = await Promise.all([
        db.select().from(profiles),
        withServiceAccess(async () => await db.select({ userId: lessonProgress.userId, c: count() }).from(lessonProgress).groupBy(lessonProgress.userId)),
        withServiceAccess(() =>
          db
            .select({ userId: practiceSubmissions.userId, c: count() })
            .from(practiceSubmissions)
            .where(eq(practiceSubmissions.status, "reviewed"))
            .groupBy(practiceSubmissions.userId),
        ),
        db.select({ userId: projects.userId, c: count() }).from(projects).groupBy(projects.userId),
        db.select({ userId: posts.userId, c: count() }).from(posts).groupBy(posts.userId),
        db.select({ userId: comments.userId, c: count() }).from(comments).groupBy(comments.userId),
      ]);
      const map = <T extends { userId: number; c: number | string }>(rows: T[]) => new Map(rows.map((row) => [row.userId, Number(row.c)]));
      const lessonMap = map(lessonRows);
      const submissionMap = map(submissionRows);
      const projectMap = map(projectRows);
      const postMap = map(postRows);
      const answerMap = map(answerRows);
      return profileRows
        // A private profile is not ranked on the public practice board.
        .filter((profile) => profile.isPrivate !== true)
        .map((profile) => {
          const xp =
            (lessonMap.get(profile.userId) ?? 0) * XP_RULES.lesson +
            (submissionMap.get(profile.userId) ?? 0) * XP_RULES.problem +
            (projectMap.get(profile.userId) ?? 0) * XP_RULES.project +
            (postMap.get(profile.userId) ?? 0) * XP_RULES.post +
            (answerMap.get(profile.userId) ?? 0) * XP_RULES.answer;
          return {
            userId: profile.userId,
            displayName: profile.displayName,
            username: profile.username,
            avatar: profile.avatar,
            staffRole: profile.staffRole,
            skillLevel: profile.skillLevel,
            xp,
            solved: submissionMap.get(profile.userId) ?? 0,
            lessons: lessonMap.get(profile.userId) ?? 0,
          };
        })
        .sort((a, b) => b.xp - a.xp)
        .map((row, index) => ({ ...row, rank: index + 1 }))
        .slice(0, 30);
    }),
  }),

  contests: router({
    list: publicProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      // The public counts are cached, and the caller's own rows are read
      // without a service window, so the list costs one round trip.
      const [rows, countRows, mineRows] = await Promise.all([
        db.select().from(contests).orderBy(asc(contests.startsAt)),
        cachedAggregate("contests:registration-counts", () =>
          withServiceAccess(() =>
            db
              .select({ contestId: contestRegistrations.contestId, c: count() })
              .from(contestRegistrations)
              .groupBy(contestRegistrations.contestId),
          ),
        ),
        ctx.user
          ? db
              .select({ contestId: contestRegistrations.contestId })
              .from(contestRegistrations)
              .where(eq(contestRegistrations.userId, ctx.user.id))
          : Promise.resolve([] as Array<{ contestId: number }>),
      ]);
      const countMap = new Map(countRows.map((row) => [row.contestId, Number(row.c)]));
      const registered = new Set(mineRows.map((row) => row.contestId));
      return rows.map((contest) => ({
        ...contest,
        registeredCount: countMap.get(contest.id) ?? 0,
        registered: registered.has(contest.id),
      }));
    }),

    detail: publicProcedure.input(z.object({ slug: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(contests).where(eq(contests.slug, input.slug)).limit(1);
      const contest = rows[0];
      if (!contest) return null;
      const [problemRows, standingRows, countRows] = await Promise.all([
        db
          .select({ id: problems.id, title: problems.title, slug: problems.slug, topic: problems.topic, difficulty: problems.difficulty })
          .from(problems)
          .where(and(eq(problems.contestId, contest.id), eq(problems.status, "published")))
          .orderBy(asc(problems.id)),
        db.select().from(contestStandings).where(eq(contestStandings.contestId, contest.id)).orderBy(asc(contestStandings.rank)),
        withServiceAccess(async () => await db.select({ c: count() }).from(contestRegistrations).where(eq(contestRegistrations.contestId, contest.id))),
      ]);
      let registered = false;
      if (ctx.user) {
        const mine = await db
          .select()
          .from(contestRegistrations)
          .where(and(eq(contestRegistrations.userId, ctx.user.id), eq(contestRegistrations.contestId, contest.id)))
          .limit(1);
        registered = mine.length > 0;
      }
      return { ...contest, problems: problemRows, standings: standingRows, registeredCount: Number(countRows[0]?.c ?? 0), registered };
    }),

    register: verifiedProcedure.input(z.object({ contestId: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(contests).where(eq(contests.id, input.contestId)).limit(1);
      const contest = rows[0];
      if (!contest) throw new TRPCError({ code: "NOT_FOUND", message: "Contest not found." });
      if (contest.endsAt.getTime() < Date.now()) throw new TRPCError({ code: "BAD_REQUEST", message: "This contest has already ended." });
      await db.insert(contestRegistrations).values({ userId: ctx.user.id, contestId: input.contestId }).onConflictDoUpdate({ target: [contestRegistrations.userId, contestRegistrations.contestId], set: { userId: ctx.user.id } });
      return { registered: true };
    }),

    unregister: protectedProcedure.input(z.object({ contestId: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.delete(contestRegistrations).where(and(eq(contestRegistrations.userId, ctx.user.id), eq(contestRegistrations.contestId, input.contestId)));
      return { registered: false };
    }),
  }),

  projects: router({
    list: publicProcedure
      .input(z.object({ status: z.string().optional(), q: z.string().optional(), communityId: z.number().int().optional() }).optional())
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const conditions = [];
        if (input?.status && input.status !== "all") conditions.push(eq(projects.status, input.status as typeof projects.$inferSelect.status));
        if (input?.q) conditions.push(or(ilike(projects.title, `%${input.q}%`), ilike(projects.techStack, `%${input.q}%`), ilike(projects.summary, `%${input.q}%`))!);
        if (input?.communityId) conditions.push(eq(projects.communityId, input.communityId));
        const rows = await db
          .select({ project: projects, owner: publicAuthor, community: { name: communities.name, slug: communities.slug, icon: communities.icon } })
          .from(projects)
          .innerJoin(profiles, eq(projects.userId, profiles.userId))
          .leftJoin(communities, eq(projects.communityId, communities.id))
          .where(conditions.length ? and(...conditions) : undefined)
          .orderBy(desc(projects.createdAt));
        return Promise.all(rows.map(async (row) => ({
          ...row,
          project: await projectForViewer(row.project, ctx.user?.id ?? null),
        })));
      }),

    detail: publicProcedure.input(z.object({ slug: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db
        .select({ project: projects, owner: publicAuthor, community: { name: communities.name, slug: communities.slug, icon: communities.icon } })
        .from(projects)
        .innerJoin(profiles, eq(projects.userId, profiles.userId))
        .leftJoin(communities, eq(projects.communityId, communities.id))
        .where(eq(projects.slug, input.slug))
        .limit(1);
      if (!rows[0]) return null;
      return {
        ...rows[0],
        project: await projectForViewer(rows[0].project, ctx.user?.id ?? null),
        isOwner: ctx.user?.id === rows[0].project.userId,
      };
    }),

    mine: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db.select().from(projects).where(eq(projects.userId, ctx.user.id)).orderBy(desc(projects.createdAt));
      return Promise.all(rows.map((project) => projectForViewer(project, ctx.user.id)));
    }),

    create: verifiedProcedure
      .input(
        z.object({
          title: z.string().trim().min(3).max(120),
          summary: z.string().trim().min(10).max(300),
          description: z.string().trim().max(4000).optional(),
          techStack: z.string().trim().max(200).optional(),
          repoUrl: z.string().url().max(500).optional().or(z.literal("")),
          githubRepository: githubRepositorySelectionSchema.nullable().optional(),
          demoUrl: z.string().url().max(500).optional().or(z.literal("")),
          status: z.enum(["idea", "recruiting", "in_progress", "paused", "completed"]).default("idea"),
          openToCollab: z.boolean().default(true),
          communityId: z.number().int().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const repository = input.githubRepository
          ? await getAccessibleGithubRepository(ctx.user.id, input.githubRepository.scope, input.githubRepository.installationId, input.githubRepository.repositoryId)
          : null;
        if (!repository && isGithubRepositoryUrl(input.repoUrl)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Choose GitHub repositories with the secure repository picker. Manual links are for other repository hosts." });
        }
        if (input.communityId !== undefined) {
          const communityRows = await db.select({ id: communities.id }).from(communities).where(eq(communities.id, input.communityId)).limit(1);
          if (!communityRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
        }
        let slug = slugify(input.title);
        const existing = await db.select().from(projects).where(eq(projects.slug, slug)).limit(1);
        if (existing.length) slug = `${slug}-${Date.now().toString().slice(-4)}`;
        const [insertedProject] = await db.insert(projects).values({
          userId: ctx.user.id,
          title: input.title,
          slug,
          summary: input.summary,
          description: input.description ?? null,
          techStack: input.techStack ?? null,
          ...(repository ? githubProjectFields(repository) : { repoUrl: input.repoUrl || null, ...emptyGithubProjectFields }),
          demoUrl: input.demoUrl || null,
          status: input.status,
          openToCollab: input.openToCollab,
          communityId: input.communityId ?? null,
        }).returning({ id: projects.id });
        await awardXp({
          userId: ctx.user.id,
          activityType: "project_created",
          activityRef: String(insertedProject?.id ?? slug),
          amount: XP_RULES.project,
          category: "building",
          idempotencyKey: `project:${ctx.user.id}:${insertedProject?.id ?? slug}`,
        });
        return { slug };
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number().int(),
          title: z.string().trim().min(3).max(120).optional(),
          summary: z.string().trim().min(10).max(300).optional(),
          description: z.string().trim().max(4000).optional(),
          techStack: z.string().trim().max(200).optional(),
          repoUrl: z.string().url().max(500).optional().or(z.literal("")),
          githubRepository: githubRepositorySelectionSchema.nullable().optional(),
          demoUrl: z.string().url().max(500).optional().or(z.literal("")),
          status: z.enum(["idea", "recruiting", "in_progress", "paused", "completed"]).optional(),
          openToCollab: z.boolean().optional(),
          communityId: z.number().int().nullable().optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await db.select().from(projects).where(eq(projects.id, input.id)).limit(1);
        if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
        if (rows[0].userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "You can only edit your own project." });
        const current = rows[0];
        if (input.communityId !== undefined && input.communityId !== null) {
          const communityRows = await db.select({ id: communities.id }).from(communities).where(eq(communities.id, input.communityId)).limit(1);
          if (!communityRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
        }
        const sameAssociation = Boolean(input.githubRepository &&
          current.githubRepoId === input.githubRepository.repositoryId &&
          current.githubInstallationId === input.githubRepository.installationId &&
          current.githubRepoSource === input.githubRepository.scope);
        const repository = input.githubRepository && !sameAssociation
          ? await getAccessibleGithubRepository(ctx.user.id, input.githubRepository.scope, input.githubRepository.installationId, input.githubRepository.repositoryId)
          : null;
        const targetRepoUrl = input.repoUrl !== undefined ? input.repoUrl : current.repoUrl ?? "";
        if (!repository && !sameAssociation && isGithubRepositoryUrl(targetRepoUrl) && (input.githubRepository === null || targetRepoUrl !== current.repoUrl)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Choose GitHub repositories with the secure repository picker. Clear the GitHub repository selection before replacing its link." });
        }
        const set: Record<string, unknown> = {};
        if (input.title !== undefined) set.title = input.title;
        if (input.summary !== undefined) set.summary = input.summary;
        if (input.description !== undefined) set.description = input.description;
        if (input.techStack !== undefined) set.techStack = input.techStack;
        if (repository) Object.assign(set, githubProjectFields(repository));
        else if (input.githubRepository === null) {
          Object.assign(set, emptyGithubProjectFields);
          if (input.repoUrl !== undefined) set.repoUrl = input.repoUrl || null;
          else set.repoUrl = null;
        } else if (input.repoUrl !== undefined) {
          set.repoUrl = input.repoUrl || null;
          if (current.githubRepoId && targetRepoUrl !== current.repoUrl) Object.assign(set, emptyGithubProjectFields);
        }
        if (input.demoUrl !== undefined) set.demoUrl = input.demoUrl || null;
        if (input.status !== undefined) set.status = input.status;
        if (input.openToCollab !== undefined) set.openToCollab = input.openToCollab;
        if (input.communityId !== undefined) set.communityId = input.communityId;
        if (Object.keys(set).length) await db.update(projects).set(set).where(eq(projects.id, input.id));
        return { ok: true };
      }),
  }),

  events: router({
    list: publicProcedure.input(z.object({ communityId: z.number().int().optional() }).optional()).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const conditions = [];
      if (input?.communityId) conditions.push(eq(clubEvents.communityId, input.communityId));
      const rows = await db.select({ event: clubEvents, community: { name: communities.name, slug: communities.slug, icon: communities.icon } }).from(clubEvents).leftJoin(communities, eq(clubEvents.communityId, communities.id)).where(conditions.length ? and(...conditions) : undefined).orderBy(asc(clubEvents.startsAt));
      const counts = await withServiceAccess(async () => await db.select({ eventId: eventRegistrations.eventId, c: count() }).from(eventRegistrations).groupBy(eventRegistrations.eventId));
      const countMap = new Map(counts.map((row) => [row.eventId, Number(row.c)]));
      let mine = new Set<number>();
      if (ctx.user) {
        const registered = await db.select().from(eventRegistrations).where(eq(eventRegistrations.userId, ctx.user.id));
        mine = new Set(registered.map((row) => row.eventId));
      }
      const now = Date.now();
      return rows.map((row) => {
        const event = row.event;
        return {
          ...event,
          community: row.community?.slug ? row.community : null,
          registeredCount: countMap.get(event.id) ?? 0,
          registered: mine.has(event.id),
          past: event.endsAt ? event.endsAt.getTime() < now : event.startsAt.getTime() < now,
          full: event.capacity !== null && (countMap.get(event.id) ?? 0) >= event.capacity,
        };
      });
    }),

    detail: publicProcedure.input(z.object({ slug: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select({ event: clubEvents, community: { name: communities.name, slug: communities.slug, icon: communities.icon } }).from(clubEvents).leftJoin(communities, eq(clubEvents.communityId, communities.id)).where(eq(clubEvents.slug, input.slug)).limit(1);
      const row = rows[0];
      const event = row?.event;
      if (!event) return null;
      const [countRows, registeredRows] = await Promise.all([
        withServiceAccess(async () => await db.select({ c: count() }).from(eventRegistrations).where(eq(eventRegistrations.eventId, event.id))),
        ctx.user
          ? db.select().from(eventRegistrations).where(and(eq(eventRegistrations.userId, ctx.user.id), eq(eventRegistrations.eventId, event.id))).limit(1)
          : Promise.resolve([]),
      ]);
      return { ...event, community: row?.community?.slug ? row.community : null, registeredCount: Number(countRows[0]?.c ?? 0), registered: registeredRows.length > 0 };
    }),

    register: verifiedProcedure.input(z.object({ eventId: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.transaction(async (tx) => {
        const rows = await tx.select().from(clubEvents).where(eq(clubEvents.id, input.eventId)).for("update").limit(1);
        const event = rows[0];
        if (!event) throw new TRPCError({ code: "NOT_FOUND", message: "Event not found." });
        if (event.status === "cancelled") throw new TRPCError({ code: "BAD_REQUEST", message: "This event was cancelled." });
        const [countRows] = await withServiceAccess(() => tx.select({ c: count() }).from(eventRegistrations).where(eq(eventRegistrations.eventId, event.id)));
        if (event.capacity !== null && Number(countRows?.c ?? 0) >= event.capacity) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "This event is full." });
        }
        await tx.insert(eventRegistrations).values({ userId: ctx.user.id, eventId: event.id }).onConflictDoUpdate({ target: [eventRegistrations.userId, eventRegistrations.eventId], set: { userId: ctx.user.id } });
      });
      return { registered: true };
    }),

    cancel: protectedProcedure.input(z.object({ eventId: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.delete(eventRegistrations).where(and(eq(eventRegistrations.userId, ctx.user.id), eq(eventRegistrations.eventId, input.eventId)));
      return { registered: false };
    }),
  }),

  community: router({
    communities: publicProcedure.query(async () => {
      const db = await requireDb();
      const [rows, counts] = await Promise.all([
        db.select().from(communities).orderBy(asc(communities.sortOrder)),
        db.select({ communityId: communityMemberships.communityId, c: count() }).from(communityMemberships).groupBy(communityMemberships.communityId),
      ]);
      const countMap = new Map(counts.map((row) => [row.communityId, Number(row.c)]));
      return rows.map((community) => ({ ...community, membersCount: countMap.get(community.id) ?? 0 }));
    }),

    feed: publicProcedure
      .input(z.object({ community: z.string().optional(), sort: z.enum(["hot", "new"]).default("hot"), q: z.string().optional() }).optional())
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const conditions = [];
        if (input?.community && input.community !== "all") {
          const communityRows = await db.select().from(communities).where(eq(communities.slug, input.community)).limit(1);
          if (communityRows[0]) conditions.push(eq(posts.communityId, communityRows[0].id));
        }
        if (input?.q) conditions.push(or(ilike(posts.title, `%${input.q}%`), ilike(posts.body, `%${input.q}%`))!);
        const rows = await db
          .select({ post: posts, author: publicAuthor, community: { name: communities.name, slug: communities.slug, icon: communities.icon } })
          .from(posts)
          .innerJoin(profiles, eq(posts.userId, profiles.userId))
          .leftJoin(communities, eq(posts.communityId, communities.id))
          .where(conditions.length ? and(...conditions) : undefined)
          .orderBy(desc(posts.pinned), desc(posts.createdAt))
          .limit(60);
        const counts = await countsForPosts(db, rows.map((row) => row.post.id), ctx.user?.id);
        const mapped = rows.map((row) => ({
          id: row.post.id,
          title: row.post.title,
          body: row.post.body,
          kind: row.post.kind,
          code: row.post.code,
          language: row.post.language,
          tags: row.post.tags,
          pinned: row.post.pinned,
          acceptedCommentId: row.post.acceptedCommentId,
          createdAt: row.post.createdAt,
          author: row.author,
          community: row.community?.slug ? row.community : null,
          voteCount: counts.votes.get(row.post.id) ?? 0,
          commentCount: counts.comments.get(row.post.id) ?? 0,
          myVote: counts.mine.get(row.post.id) ?? 0,
          hot: hotScore(row.post, counts.votes.get(row.post.id) ?? 0, counts.comments.get(row.post.id) ?? 0),
        }));
        return input?.sort === "new" ? mapped : mapped.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.hot - a.hot);
      }),

    post: publicProcedure.input(z.object({ id: z.number().int() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db
        .select({ post: posts, author: publicAuthor, community: { name: communities.name, slug: communities.slug, icon: communities.icon } })
        .from(posts)
        .innerJoin(profiles, eq(posts.userId, profiles.userId))
        .leftJoin(communities, eq(posts.communityId, communities.id))
        .where(eq(posts.id, input.id))
        .limit(1);
      const row = rows[0];
      if (!row) return null;
      const commentRows = await db
        .select({ comment: comments, author: publicAuthor })
        .from(comments)
        .innerJoin(profiles, eq(comments.userId, profiles.userId))
        .where(eq(comments.postId, input.id))
        .orderBy(asc(comments.createdAt));
      const counts = await countsForPosts(db, [input.id], ctx.user?.id);
      return {
        ...row,
        commentCount: counts.comments.get(input.id) ?? 0,
        voteCount: counts.votes.get(input.id) ?? 0,
        myVote: counts.mine.get(input.id) ?? 0,
        comments: commentRows.map((commentRow) => ({
          ...commentRow.comment,
          author: commentRow.author,
          accepted: row.post.acceptedCommentId === commentRow.comment.id,
        })),
        isAuthor: ctx.user?.id === row.post.userId,
      };
    }),

    createPost: protectedProcedure
      .input(
        z.object({
          title: z.string().trim().min(4).max(160),
          body: z.string().trim().min(10).max(6000),
          communityId: z.number().int().optional(),
          kind: z.enum(["text", "question", "code", "project", "announcement"]).default("text"),
          code: z.string().max(8000).optional(),
          language: z.string().max(24).optional(),
          tags: z.string().max(200).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const profile = await getProfileFor(db, ctx.user.id);
        if (!profile) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Create your profile first." });
        if (input.communityId !== undefined) {
          const communityRows = await db.select({ id: communities.id }).from(communities).where(eq(communities.id, input.communityId)).limit(1);
          if (!communityRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
        }
        const [inserted] = await db
          .insert(posts)
          .values({
            userId: ctx.user.id,
            communityId: input.communityId ?? null,
            title: input.title,
            body: input.body,
            kind: input.kind,
            code: input.code ?? null,
            language: input.language ?? null,
            tags: input.tags ?? null,
          })
          .returning();
        await awardXp({
          userId: ctx.user.id,
          activityType: "post_created",
          activityRef: String(inserted.id),
          amount: XP_RULES.post,
          category: "community",
          idempotencyKey: `post:${ctx.user.id}:${inserted.id}`,
        });
        return { id: inserted.id };
      }),

    vote: protectedProcedure.input(z.object({ postId: z.number().int(), value: z.number().int().min(-1).max(1) })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const existing = await db
        .select()
        .from(postVotes)
        .where(and(eq(postVotes.postId, input.postId), eq(postVotes.userId, ctx.user.id)))
        .limit(1);
      let myVote = input.value;
      if (input.value === 0) {
        await db.delete(postVotes).where(and(eq(postVotes.postId, input.postId), eq(postVotes.userId, ctx.user.id)));
        myVote = 0;
      } else if (existing[0]) {
        if (existing[0].value === input.value) {
          await db.delete(postVotes).where(eq(postVotes.id, existing[0].id));
          myVote = 0;
        } else {
          await db.update(postVotes).set({ value: input.value }).where(eq(postVotes.id, existing[0].id));
        }
      } else {
        await db.insert(postVotes).values({ postId: input.postId, userId: ctx.user.id, value: input.value });
      }
      const rows = await withServiceAccess(async () => await db.select({ value: postVotes.value }).from(postVotes).where(eq(postVotes.postId, input.postId)));
      return { myVote, voteCount: rows.reduce((sum, row) => sum + row.value, 0) };
    }),

    comment: protectedProcedure
      .input(z.object({ postId: z.number().int(), body: z.string().trim().min(1).max(2000), parentId: z.number().int().optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const postRows = await db.select().from(posts).where(eq(posts.id, input.postId)).limit(1);
        const post = postRows[0];
        if (!post) throw new TRPCError({ code: "NOT_FOUND", message: "Post not found." });
        const [inserted] = await db
          .insert(comments)
          .values({ postId: input.postId, userId: ctx.user.id, body: input.body, parentId: input.parentId ?? null })
          .returning();
        await awardXp({
          userId: ctx.user.id,
          activityType: "answer_submitted",
          activityRef: String(inserted.id),
          amount: XP_RULES.answer,
          category: "community",
          idempotencyKey: `comment:${ctx.user.id}:${inserted.id}`,
        });
        if (post.userId !== ctx.user.id) {
          await notifyUser({
            userId: post.userId,
            title: "New reply on your post",
            body: input.body.slice(0, 140),
            kind: "reply",
            link: `/post/${input.postId}`,
            actorId: ctx.user.id,
          });
        }
        return { id: inserted.id };
      }),

    acceptAnswer: protectedProcedure.input(z.object({ postId: z.number().int(), commentId: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const postRows = await db.select().from(posts).where(eq(posts.id, input.postId)).limit(1);
      if (!postRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Post not found." });
      if (postRows[0].userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "Only the author can accept an answer." });
      const commentRows = await db.select().from(comments).where(and(eq(comments.id, input.commentId), eq(comments.postId, input.postId))).limit(1);
      if (!commentRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Comment not found." });
      const alreadyAccepted = postRows[0].acceptedCommentId === input.commentId;
      await db.update(posts).set({ acceptedCommentId: alreadyAccepted ? null : input.commentId }).where(eq(posts.id, input.postId));
      if (!alreadyAccepted && commentRows[0].userId !== ctx.user.id) {
        await awardXp({
          userId: commentRows[0].userId,
          activityType: "accepted_answer",
          activityRef: String(input.commentId),
          amount: XP_RULES.acceptedAnswer,
          category: "community",
          idempotencyKey: `accepted_answer:${input.commentId}`,
        });
        await notifyUser({
          userId: commentRows[0].userId,
          title: "Your answer was accepted",
          body: postRows[0].title.slice(0, 140),
          kind: "reply",
          link: `/post/${input.postId}`,
          actorId: ctx.user.id,
        });
      }
      return { accepted: !alreadyAccepted };
    }),

    leaderboard: publicProcedure.input(z.object({ period: z.enum(["week", "all"]).default("week") }).optional()).query(({ input }) =>
      // The public board is the same for every visitor and only moves when
      // someone earns XP, so a one-minute cache saves most of its round trips.
      cachedAggregate(`community:leaderboard:${input?.period ?? "week"}`, async () => {
      const db = await requireDb();
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const period = input?.period ?? "week";
      // One UNION read replaces four GROUP BY reads, so the board needs two
      // round trips instead of five on a high-latency database link.
      const sinceCondition = period === "week" ? sql`and "createdAt" >= ${since}` : sql``;
      const [profileRows, countResult] = await Promise.all([
        db.select().from(profiles),
        withServiceAccess(() =>
          db.execute(sql`
            select 'lesson' as source, "userId", count(*)::int as c from lesson_progress where true ${sinceCondition} group by "userId"
            union all
            select 'submission' as source, "userId", count(*)::int as c from practice_submissions where status = 'reviewed' ${sinceCondition} group by "userId"
            union all
            select 'post' as source, "userId", count(*)::int as c from posts where true ${sinceCondition} group by "userId"
            union all
            select 'comment' as source, "userId", count(*)::int as c from comments where true ${sinceCondition} group by "userId"
          `),
        ),
      ]);
      const countRows =
        (countResult as unknown as { rows?: Array<{ source: string; userId: number; c: number | string }> }).rows ?? [];
      const map = (source: string) =>
        new Map(countRows.filter((row) => row.source === source).map((row) => [row.userId, Number(row.c)]));
      const lessonMap = map("lesson");
      const submissionMap = map("submission");
      const postMap = map("post");
      const commentMap = map("comment");
      return profileRows
        // A private profile is not ranked on the public community board.
        .filter((profile) => profile.isPrivate !== true)
        .map((profile) => ({
          userId: profile.userId,
          displayName: profile.displayName,
          username: profile.username,
          avatar: profile.avatar,
          staffRole: profile.staffRole,
          xp:
            (lessonMap.get(profile.userId) ?? 0) * XP_RULES.lesson +
            (submissionMap.get(profile.userId) ?? 0) * XP_RULES.problem +
            (postMap.get(profile.userId) ?? 0) * XP_RULES.post +
            (commentMap.get(profile.userId) ?? 0) * XP_RULES.answer,
          solved: submissionMap.get(profile.userId) ?? 0,
        }))
        .sort((a, b) => b.xp - a.xp)
        .map((row, index) => ({ ...row, rank: index + 1 }))
        .slice(0, 30);
      }),
    ),

    member: publicProcedure.input(z.object({ username: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      const profile = rows[0];
      if (!profile) return null;
      const isSelf = ctx.user?.id === profile.userId;
      const [relationship, followersCount, followingCount, blockRows] = await Promise.all([
        ctx.user
          ? db.select().from(userFollows).where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, profile.userId))).limit(1)
          : Promise.resolve([]),
        withServiceAccess(async () => await db.select({ c: count() }).from(userFollows).where(and(eq(userFollows.followingId, profile.userId), eq(userFollows.status, "accepted")))),
        withServiceAccess(async () => await db.select({ c: count() }).from(userFollows).where(and(eq(userFollows.followerId, profile.userId), eq(userFollows.status, "accepted")))),
        ctx.user && ctx.user.id !== profile.userId
          ? db
              .select({ id: userBlocks.id })
              .from(userBlocks)
              .where(or(
                and(eq(userBlocks.blockerId, ctx.user.id), eq(userBlocks.blockedId, profile.userId)),
                and(eq(userBlocks.blockerId, profile.userId), eq(userBlocks.blockedId, ctx.user.id)),
              ))
              .limit(1)
          : Promise.resolve([]),
      ]);
      const followState = !ctx.user ? "guest" : isSelf ? "self" : (relationship[0]?.status ?? "none");
      // A private profile shows its work, bio and interests only to itself
      // and accepted followers.
      const canSeeWork = !profile.isPrivate || isSelf || followState === "accepted";
      const [recentPosts, recentProjects, engagement] = await Promise.all([
        canSeeWork ? db.select({ id: posts.id, title: posts.title, kind: posts.kind, createdAt: posts.createdAt }).from(posts).where(eq(posts.userId, profile.userId)).orderBy(desc(posts.createdAt)).limit(5) : Promise.resolve([]),
        canSeeWork ? db.select({ id: projects.id, title: projects.title, slug: projects.slug, summary: projects.summary, status: projects.status }).from(projects).where(eq(projects.userId, profile.userId)).orderBy(desc(projects.createdAt)).limit(4) : Promise.resolve([]),
        engagementFor(db, profile.userId, profile.dailyGoal),
      ]);
      const dto = profileDto(profile);
      return {
        profile: canSeeWork ? dto : { ...dto, bio: null, interests: null },
        recentPosts,
        recentProjects,
        engagement,
        isSelf,
        followState,
        followersCount: Number(followersCount[0]?.c ?? 0),
        followingCount: Number(followingCount[0]?.c ?? 0),
        restricted: !canSeeWork,
        isBlocked: blockRows.length > 0,
      };
    }),
  }),

  notifications: router({
    list: protectedProcedure
      .input(
        z
          .object({
            cursor: z.number().int().optional(),
            limit: z.number().int().min(1).max(100).default(40),
            kind: z.string().optional(),
            unreadOnly: z.boolean().optional(),
            includeArchived: z.boolean().optional(),
          })
          .optional(),
      )
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const limit = input?.limit ?? 40;
        const conditions = [eq(notifications.userId, ctx.user.id)];
        if (!input?.includeArchived) conditions.push(eq(notifications.archived, false));
        conditions.push(isNull(notifications.dismissedAt));
        if (input?.kind) conditions.push(eq(notifications.kind, input.kind as (typeof notifications.$inferSelect)["kind"]));
        if (input?.unreadOnly) conditions.push(eq(notifications.read, false));
        if (input?.cursor) conditions.push(lt(notifications.id, input.cursor));
        const rows = await db
          .select()
          .from(notifications)
          .where(and(...conditions))
          .orderBy(desc(notifications.createdAt), desc(notifications.id))
          .limit(limit + 1);
        const hasMore = rows.length > limit;
        const items = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore ? items[items.length - 1].id : null;
        const [uc] = await db.select({ c: count() }).from(notifications).where(and(eq(notifications.userId, ctx.user.id), eq(notifications.read, false), eq(notifications.archived, false), isNull(notifications.dismissedAt)));
        return { items, nextCursor, hasMore, unread: Number(uc?.c ?? 0) };
      }),

    unreadCount: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const [row] = await db
        .select({ c: count() })
        .from(notifications)
        .where(and(eq(notifications.userId, ctx.user.id), eq(notifications.read, false), eq(notifications.archived, false), isNull(notifications.dismissedAt)));
      return { count: Number(row?.c ?? 0) };
    }),

    markRead: protectedProcedure.input(z.object({ id: z.number().int().optional() }).optional()).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const now = new Date();
      if (input?.id) {
        await db.update(notifications).set({ read: true, readAt: now }).where(and(eq(notifications.id, input.id), eq(notifications.userId, ctx.user.id)));
      } else {
        await db.update(notifications).set({ read: true, readAt: now }).where(eq(notifications.userId, ctx.user.id));
      }
      return { ok: true };
    }),

    markUnread: protectedProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.update(notifications).set({ read: false, readAt: null }).where(and(eq(notifications.id, input.id), eq(notifications.userId, ctx.user.id)));
      return { ok: true };
    }),

    markAllRead: protectedProcedure.mutation(async ({ ctx }) => {
      const db = await requireDb();
      await db.update(notifications).set({ read: true, readAt: new Date() }).where(and(eq(notifications.userId, ctx.user.id), eq(notifications.read, false)));
      return { ok: true };
    }),

    dismiss: protectedProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.update(notifications).set({ dismissedAt: new Date() }).where(and(eq(notifications.id, input.id), eq(notifications.userId, ctx.user.id)));
      return { ok: true };
    }),

    archive: protectedProcedure.input(z.object({ id: z.number().int(), archived: z.boolean().default(true) })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await db.update(notifications).set({ archived: input.archived }).where(and(eq(notifications.id, input.id), eq(notifications.userId, ctx.user.id)));
      return { ok: true };
    }),
  }),

  reminders: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db.select().from(reminders).where(eq(reminders.userId, ctx.user.id)).orderBy(desc(reminders.dueAt)).limit(100);
      return { items: rows };
    }),
    upcoming: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db.select().from(reminders).where(and(eq(reminders.userId, ctx.user.id), eq(reminders.status, "pending"))).orderBy(asc(reminders.dueAt)).limit(20);
      return { items: rows };
    }),
    create: protectedProcedure
      .input(z.object({ kind: z.string().min(1).max(40), title: z.string().min(1).max(200), body: z.string().max(1000).optional(), link: z.string().max(200).optional(), dueAt: z.string(), idempotencyKey: z.string().min(8).max(64) }))
      .mutation(async ({ ctx, input }) => {
        const due = new Date(input.dueAt);
        if (isNaN(due.getTime())) throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid due date." });
        const { createReminder } = await import("./reminders");
        await createReminder({ userId: ctx.user.id, kind: input.kind, title: input.title, body: input.body, link: input.link, dueAt: due, idempotencyKey: input.idempotencyKey });
        return { ok: true };
      }),
    cancel: protectedProcedure
      .input(z.object({ idempotencyKey: z.string() }))
      .mutation(async ({ ctx, input }) => {
        const { cancelReminder } = await import("./reminders");
        await cancelReminder(input.idempotencyKey);
        return { ok: true };
      }),
    processDue: adminProcedure.mutation(async () => {
      const { processDueReminders } = await import("./reminders");
      const n = await processDueReminders();
      return { processed: n };
    }),
  }),

  support: router({
    resources: publicProcedure.query(async () => {
      const db = await requireDb();
      return db.select().from(resources).orderBy(desc(resources.pinned), asc(resources.category), asc(resources.title));
    }),

    legalDocuments: publicProcedure
      .input(z.object({ slug: z.enum(["terms", "privacy", "cookies"]) }))
      .query(async ({ input }) => {
        const db = await requireDb();
        return db
          .select({ id: legalDocuments.id, slug: legalDocuments.slug, version: legalDocuments.version, title: legalDocuments.title, body: legalDocuments.body, status: legalDocuments.status, effectiveAt: legalDocuments.effectiveAt })
          .from(legalDocuments)
          .where(and(eq(legalDocuments.slug, input.slug), eq(legalDocuments.status, "published")))
          .orderBy(desc(legalDocuments.effectiveAt), desc(legalDocuments.id))
          .limit(1)
          .then((rows) => rows[0] ?? null);
      }),

    acceptanceStatus: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const published = await db
        .select({ id: legalDocuments.id, slug: legalDocuments.slug, version: legalDocuments.version, title: legalDocuments.title })
        .from(legalDocuments)
        .where(eq(legalDocuments.status, "published"))
        .orderBy(desc(legalDocuments.id))
        .limit(20);
      const accepted = published.length
        ? await db
            .select({ documentId: legalAcceptances.documentId })
            .from(legalAcceptances)
            .where(and(eq(legalAcceptances.userId, ctx.user.id), inArray(legalAcceptances.documentId, published.map((doc) => doc.id))))
        : [];
      const acceptedIds = new Set(accepted.map((row) => row.documentId));
      return published.map((document) => ({ ...document, accepted: acceptedIds.has(document.id) }));
    }),

    accept: protectedProcedure
      .input(z.object({ documentId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await db
          .select({ id: legalDocuments.id, status: legalDocuments.status })
          .from(legalDocuments)
          .where(eq(legalDocuments.id, input.documentId))
          .limit(1);
        const document = rows[0];
        if (!document) throw new TRPCError({ code: "NOT_FOUND", message: "Legal document not found." });
        if (document.status !== "published") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Only published legal documents can be accepted." });
        await db.insert(legalAcceptances).values({ userId: ctx.user.id, documentId: document.id }).onConflictDoUpdate({ target: [legalAcceptances.userId, legalAcceptances.documentId], set: { userId: ctx.user.id } });
        return { accepted: true, documentId: document.id };
      }),

    privateLibrary: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const published = await db
        .select({ id: legalDocuments.id })
        .from(legalDocuments)
        .where(and(eq(legalDocuments.slug, "terms"), eq(legalDocuments.status, "published")))
        .orderBy(desc(legalDocuments.id))
        .limit(1);
      if (!published[0]) return { requiresTerms: true, items: [] };
      const accepted = await db.select({ id: legalAcceptances.id }).from(legalAcceptances).where(and(eq(legalAcceptances.userId, ctx.user.id), eq(legalAcceptances.documentId, published[0].id))).limit(1);
      if (!accepted[0]) return { requiresTerms: true, items: [] };
      const items = await db
        .select({ id: resourceAssets.id, resourceId: resources.id, title: resources.title, description: resources.description, category: resources.category, kind: resources.kind, contentType: resourceAssets.contentType, byteSize: resourceAssets.byteSize })
        .from(resourceAssets)
        .innerJoin(resources, eq(resourceAssets.resourceId, resources.id))
        .where(eq(resourceAssets.active, true))
        .orderBy(asc(resources.category), asc(resources.title))
        .limit(100);
      return { requiresTerms: false, items };
    }),

    openPrivateAsset: protectedProcedure
      .input(z.object({ assetId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const terms = await db.select({ id: legalDocuments.id }).from(legalDocuments).where(and(eq(legalDocuments.slug, "terms"), eq(legalDocuments.status, "published"))).orderBy(desc(legalDocuments.id)).limit(1);
        if (!terms[0]) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Terms are not available yet." });
        const accepted = await db.select({ id: legalAcceptances.id }).from(legalAcceptances).where(and(eq(legalAcceptances.userId, ctx.user.id), eq(legalAcceptances.documentId, terms[0].id))).limit(1);
        if (!accepted[0]) throw new TRPCError({ code: "FORBIDDEN", message: "Accept the current Terms before opening private library content." });
        const rows = await db.select({ storageKey: resourceAssets.storageKey }).from(resourceAssets).where(and(eq(resourceAssets.id, input.assetId), eq(resourceAssets.active, true))).limit(1);
        if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Library item not found." });
        try {
          await checkDownloadRate(ctx.user.id);
          const url = await storageGetSignedUrl(rows[0].storageKey);
          return { url, expiresInSeconds: 300 };
        } catch (error) {
          if (isStorageError(error)) {
            if (error.code === "budget-exhausted" || error.code === "rate-limited") {
              throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: error.message });
            }
            if (error.code === "not-configured" || error.code === "usage-unavailable" || error.code === "bucket-mismatch") {
              throw new TRPCError({ code: "PRECONDITION_FAILED", message: error.message });
            }
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The library file could not be opened. Try again later." });
        }
      }),

    offlineEntitlements: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db
        .select({ id: offlineEntitlements.id, assetId: offlineEntitlements.assetId, claimedAt: offlineEntitlements.claimedAt, expiresAt: offlineEntitlements.expiresAt, revokedAt: offlineEntitlements.revokedAt, title: resources.title, category: resources.category })
        .from(offlineEntitlements)
        .innerJoin(resourceAssets, eq(offlineEntitlements.assetId, resourceAssets.id))
        .innerJoin(resources, eq(resourceAssets.resourceId, resources.id))
        .where(eq(offlineEntitlements.userId, ctx.user.id))
        .orderBy(desc(offlineEntitlements.claimedAt))
        .limit(100);
      const now = Date.now();
      return rows.map((row) => ({ ...row, active: !row.revokedAt && new Date(row.expiresAt).getTime() > now }));
    }),

    claimOffline: protectedProcedure
      .input(z.object({ assetId: z.number().int().positive(), deviceId: z.string().regex(/^mc-[a-f0-9]{32}$/) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const terms = await db.select({ id: legalDocuments.id }).from(legalDocuments).where(and(eq(legalDocuments.slug, "terms"), eq(legalDocuments.status, "published"))).orderBy(desc(legalDocuments.id)).limit(1);
        if (!terms[0]) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Terms are not available yet." });
        const accepted = await db.select({ id: legalAcceptances.id }).from(legalAcceptances).where(and(eq(legalAcceptances.userId, ctx.user.id), eq(legalAcceptances.documentId, terms[0].id))).limit(1);
        if (!accepted[0]) throw new TRPCError({ code: "FORBIDDEN", message: "Accept the current Terms before claiming offline content." });
        const assets = await db.select({ id: resourceAssets.id }).from(resourceAssets).where(and(eq(resourceAssets.id, input.assetId), eq(resourceAssets.active, true))).limit(1);
        if (!assets[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Library item not found." });

        const deviceIdHash = createHash("sha256").update(input.deviceId).digest("hex");
        const existing = await db.select({ id: offlineEntitlements.id, deviceIdHash: offlineEntitlements.deviceIdHash, claimedAt: offlineEntitlements.claimedAt, expiresAt: offlineEntitlements.expiresAt, revokedAt: offlineEntitlements.revokedAt }).from(offlineEntitlements).where(and(eq(offlineEntitlements.userId, ctx.user.id), eq(offlineEntitlements.assetId, input.assetId))).limit(1);
        if (existing[0]) {
          if (existing[0].deviceIdHash !== deviceIdHash) throw new TRPCError({ code: "CONFLICT", message: "This account has already claimed this resource on another device." });
          return { entitlementId: existing[0].id, claimedAt: existing[0].claimedAt, expiresAt: existing[0].expiresAt, active: !existing[0].revokedAt && new Date(existing[0].expiresAt).getTime() > Date.now(), alreadyClaimed: true };
        }

        const claimedAt = new Date();
        const expiresAt = new Date(claimedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
        const [inserted] = await db.insert(offlineEntitlements).values({ userId: ctx.user.id, assetId: input.assetId, deviceIdHash, claimedAt, expiresAt }).returning();
        return { entitlementId: inserted.id, claimedAt, expiresAt, active: true, alreadyClaimed: false };
      }),

    tickets: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      return db.select().from(supportTickets).where(eq(supportTickets.userId, ctx.user.id)).orderBy(desc(supportTickets.createdAt));
    }),

    createTicket: protectedProcedure
      .input(
        z.object({
          subject: z.string().trim().min(4).max(160),
          category: z.enum(["account", "learning", "technical", "community", "other"]),
          priority: z.enum(["low", "medium", "high"]).default("medium"),
          description: z.string().trim().min(10).max(4000),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [inserted] = await db
          .insert(supportTickets)
          .values({ userId: ctx.user.id, subject: input.subject, category: input.category, priority: input.priority, description: input.description })
          .returning();
        await db.insert(notifications).values({
          userId: ctx.user.id,
          title: "Support ticket received",
          body: "A club mentor will look at your ticket soon.",
          kind: "system",
          link: "/support",
        });
        return { id: inserted.id };
      }),
  }),

  library: router({
    categories: publicProcedure.query(async () => {
      const db = await requireDb();
      const rows = await db
        .select({ category: resources.category, count: count() })
        .from(resources)
        .where(eq(resources.kind, "book"))
        .groupBy(resources.category)
        .orderBy(asc(resources.category));
      return rows.map((row) => ({ category: row.category, count: Number(row.count) }));
    }),

    books: publicProcedure
      .input(
        z.object({
          category: z.string().optional(),
          tag: z.string().optional(),
          q: z.string().trim().min(1).max(80).optional(),
          sort: z.enum(["popularity", "title"]).default("popularity"),
          limit: z.number().int().min(1).max(100).default(20),
          cursor: z.number().int().positive().optional(),
        }),
      )
      .query(async ({ input }) => {
        const db = await requireDb();
        const conditions = [eq(resources.kind, "book")];
        if (input.category) conditions.push(eq(resources.category, input.category));
        if (input.tag) conditions.push(sql`${resources.tags}::text ILIKE ${`%${input.tag}%`}`);
        if (input.q) {
          const term = `%${input.q}%`;
          conditions.push(or(ilike(resources.title, term), ilike(resources.description, term), ilike(resources.category, term))!);
        }
        if (input.cursor) conditions.push(sql`${resources.id} < ${input.cursor}`);
        const where = and(...conditions);
        const query = db
          .select({
            id: resources.id,
            title: resources.title,
            url: resources.url,
            description: resources.description,
            category: resources.category,
            tags: resources.tags,
            popularity: resources.popularity,
          })
          .from(resources)
          .where(where);
        const ordered = input.sort === "popularity"
          ? query.orderBy(desc(resources.popularity), desc(resources.id))
          : query.orderBy(asc(resources.title), asc(resources.id));
        const rows = await ordered.limit(input.limit + 1);
        const hasMore = rows.length > input.limit;
        return {
          books: rows.slice(0, input.limit),
          nextCursor: hasMore ? rows[input.limit - 1]?.id ?? null : null,
          hasMore,
        };
      }),

    book: publicProcedure.input(z.object({ id: z.number().int().positive() })).query(async ({ input }) => {
      const db = await requireDb();
      const rows = await db
        .select({
          id: resources.id,
          title: resources.title,
          url: resources.url,
          description: resources.description,
          category: resources.category,
          tags: resources.tags,
          popularity: resources.popularity,
        })
        .from(resources)
        .where(and(eq(resources.id, input.id), eq(resources.kind, "book")))
        .limit(1);
      return rows[0] ?? null;
    }),

    myShelf: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db
        .select({
          id: libraryShelf.id,
          bookId: libraryShelf.bookId,
          status: libraryShelf.status,
          progress: libraryShelf.progress,
          savedAt: libraryShelf.savedAt,
          updatedAt: libraryShelf.updatedAt,
          title: resources.title,
          url: resources.url,
          description: resources.description,
          category: resources.category,
          tags: resources.tags,
        })
        .from(libraryShelf)
        .innerJoin(resources, eq(libraryShelf.bookId, resources.id))
        .where(and(eq(libraryShelf.userId, ctx.user.id), eq(resources.kind, "book")))
        .orderBy(desc(libraryShelf.updatedAt))
        .limit(100);
      return rows;
    }),

    saveBook: protectedProcedure
      .input(z.object({ bookId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [book] = await db
          .select({ id: resources.id })
          .from(resources)
          .where(and(eq(resources.id, input.bookId), eq(resources.kind, "book")))
          .limit(1);
        if (!book) throw new TRPCError({ code: "NOT_FOUND", message: "Book not found." });
        const [inserted] = await db
          .insert(libraryShelf)
          .values({ userId: ctx.user.id, bookId: input.bookId, status: "saved" })
          .onConflictDoUpdate({ target: [libraryShelf.userId, libraryShelf.bookId], set: { status: "saved", updatedAt: new Date() } })
          .returning();
        return { id: inserted.id, status: inserted.status };
      }),

    unsaveBook: protectedProcedure
      .input(z.object({ bookId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await db.delete(libraryShelf).where(and(eq(libraryShelf.userId, ctx.user.id), eq(libraryShelf.bookId, input.bookId)));
        return { ok: true };
      }),

    markDownloaded: protectedProcedure
      .input(z.object({ bookId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [book] = await db
          .select({ id: resources.id })
          .from(resources)
          .where(and(eq(resources.id, input.bookId), eq(resources.kind, "book")))
          .limit(1);
        if (!book) throw new TRPCError({ code: "NOT_FOUND", message: "Book not found." });
        const [inserted] = await db
          .insert(libraryShelf)
          .values({ userId: ctx.user.id, bookId: input.bookId, status: "downloaded" })
          .onConflictDoUpdate({ target: [libraryShelf.userId, libraryShelf.bookId], set: { status: "downloaded", updatedAt: new Date() } })
          .returning();
        return { id: inserted.id, status: inserted.status };
      }),

    updateProgress: protectedProcedure
      .input(z.object({ bookId: z.number().int().positive(), progress: z.number().int().min(0).max(100) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [updated] = await db
          .update(libraryShelf)
          .set({ progress: input.progress, status: input.progress >= 100 ? "completed" : "reading", updatedAt: new Date() })
          .where(and(eq(libraryShelf.userId, ctx.user.id), eq(libraryShelf.bookId, input.bookId)))
          .returning();
        if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Book is not on your shelf." });
        return { progress: updated.progress, status: updated.status };
      }),
  }),

  search: router({
    query: publicProcedure.input(z.object({ q: z.string().trim().min(2).max(60) })).query(async ({ input }) => {
      const db = await requireDb();
      const term = `%${input.q}%`;
      const [lessonRows, problemRows, projectRows, postRows, memberRows, courseRows, deckRows, quizRows, messageRows] = await Promise.all([
        db
          .select({ id: lessons.id, title: lessons.title, slug: lessons.slug, pathId: lessons.pathId, pathSlug: learningPaths.slug, pathTitle: learningPaths.title })
          .from(lessons)
          .innerJoin(learningPaths, eq(lessons.pathId, learningPaths.id))
          .where(or(ilike(lessons.title, term), ilike(lessons.content, term), ilike(learningPaths.title, term))!)
          .limit(5),
        db
          .select({ id: problems.id, title: problems.title, slug: problems.slug, topic: problems.topic, difficulty: problems.difficulty })
          .from(problems)
          .where(or(ilike(problems.title, term), ilike(problems.topic, term), ilike(problems.statement, term))!)
          .limit(5),
        db
          .select({ id: projects.id, title: projects.title, slug: projects.slug, summary: projects.summary })
          .from(projects)
          .where(or(ilike(projects.title, term), ilike(projects.summary, term), ilike(projects.description, term), ilike(projects.techStack, term))!)
          .limit(5),
        db
          .select({ id: posts.id, title: posts.title, kind: posts.kind })
          .from(posts)
          .where(or(ilike(posts.title, term), ilike(posts.body, term), ilike(posts.tags, term))!)
          .limit(5),
        db
          .select({ username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar })
          .from(profiles)
          .where(or(ilike(profiles.displayName, term), ilike(profiles.username, term), ilike(profiles.interests, term))!)
          .limit(5),
        db
          .select({ id: courses.id, title: courses.title, slug: courses.slug, summary: courses.summary, level: courses.level })
          .from(courses)
          .where(and(eq(courses.status, "published"), or(ilike(courses.title, term), ilike(courses.summary, term), ilike(courses.description, term))!))
          .limit(5),
        db
          .select({ id: flashcardDecks.id, title: flashcardDecks.title, topic: flashcardDecks.topic, description: flashcardDecks.description })
          .from(flashcardDecks)
          .where(and(eq(flashcardDecks.status, "published"), eq(flashcardDecks.visibility, "public"), or(ilike(flashcardDecks.title, term), ilike(flashcardDecks.topic, term), ilike(flashcardDecks.description, term))!))
          .limit(5),
        db
          .select({ id: kahootQuizzes.id, title: kahootQuizzes.title, topic: kahootQuizzes.topic, url: kahootQuizzes.url })
          .from(kahootQuizzes)
          .where(or(ilike(kahootQuizzes.title, term), ilike(kahootQuizzes.topic, term))!)
          .limit(5),
        // Permission rule: only messages in public channels can appear in search.
        // Direct messages and private channels never leak through search.
        db
          .select({ id: messages.id, content: messages.content, authorId: messages.authorId, parentMessageId: messages.parentMessageId, createdAt: messages.createdAt })
          .from(messages)
          .innerJoin(conversations, eq(messages.conversationId, conversations.id))
          .innerJoin(channels, eq(conversations.channelId, channels.id))
          .where(and(isNull(messages.deletedAt), eq(conversations.kind, "channel"), eq(channels.visibility, "public"), ilike(messages.content, term)))
          .orderBy(desc(messages.createdAt))
          .limit(5),
      ]);
      return { lessons: lessonRows, problems: problemRows, projects: projectRows, posts: postRows, members: memberRows, courses: courseRows, decks: deckRows, kahoot: quizRows, threads: messageRows };
    }),

    /**
     * Search 2.0: normalised results across all providers with tag filters,
     * real counts and pagination.
     */
    results: publicProcedure
      .input(
        z.object({
          q: z.string().trim().max(100).default(""),
          include: z.array(z.string().max(60)).max(30).default([]),
          exclude: z.array(z.string().max(60)).max(30).default([]),
          contentType: z.enum(["all", "lesson", "problem", "project", "post", "member", "event", "resource"]).default("all"),
          page: z.number().int().min(1).max(50).default(1),
          limit: z.number().int().min(1).max(30).default(15),
        }),
      )
      .query(async ({ input }) => {
        const db = await requireDb();
        return runSearch(db, input);
      }),

    /** Tag taxonomy with real content counts, plus popular search terms. */
    meta: publicProcedure.query(async () => {
      const db = await requireDb();
      return getSearchMeta(db);
    }),
  }),

  /** Social graph: follow, requests, follower lists and the activity feed. */
  social: router({
    status: publicProcedure.input(z.object({ username: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      const target = rows[0];
      if (!target) return null;
      const [relationship, followersCount, followingCount] = await Promise.all([
        ctx.user
          ? db.select().from(userFollows).where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, target.userId))).limit(1)
          : Promise.resolve([]),
        withServiceAccess(async () => await db.select({ c: count() }).from(userFollows).where(and(eq(userFollows.followingId, target.userId), eq(userFollows.status, "accepted")))),
        withServiceAccess(async () => await db.select({ c: count() }).from(userFollows).where(and(eq(userFollows.followerId, target.userId), eq(userFollows.status, "accepted")))),
      ]);
      return {
        userId: target.userId,
        isPrivate: target.isPrivate,
        followersCount: Number(followersCount[0]?.c ?? 0),
        followingCount: Number(followingCount[0]?.c ?? 0),
        state: !ctx.user ? "guest" : target.userId === ctx.user.id ? "self" : (relationship[0]?.status ?? "none"),
      };
    }),

    follow: protectedProcedure.input(z.object({ username: z.string() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      const target = rows[0];
      if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Member not found." });
      if (target.userId === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot follow yourself." });
      const blocked = await db
        .select({ id: userBlocks.id })
        .from(userBlocks)
        .where(
          or(
            and(eq(userBlocks.blockerId, target.userId), eq(userBlocks.blockedId, ctx.user.id)),
            and(eq(userBlocks.blockerId, ctx.user.id), eq(userBlocks.blockedId, target.userId)),
          ),
        )
        .limit(1);
      if (blocked.length) throw new TRPCError({ code: "FORBIDDEN", message: "You cannot follow this member." });

      const existing = await db
        .select()
        .from(userFollows)
        .where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, target.userId)))
        .limit(1);
      if (existing[0]) return { state: existing[0].status };

      const state = target.isPrivate ? "pending" : "accepted";
      const inserted = await db
        .insert(userFollows)
        .values({ followerId: ctx.user.id, followingId: target.userId, status: state })
        .onConflictDoNothing()
        .returning({ id: userFollows.id });
      if (inserted.length) {
        const me = await getProfileFor(db, ctx.user.id);
        await notifyUser({
          userId: target.userId,
          actorId: ctx.user.id,
          kind: "follow",
          title: state === "pending" ? "New follow request" : `${me?.displayName ?? "A member"} started following you`,
          body: state === "pending" ? "Open your profile to accept or decline." : undefined,
          link: `/member/${me?.username ?? ""}`,
        });
      }
      return { state };
    }),

    unfollow: protectedProcedure.input(z.object({ username: z.string() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      const target = rows[0];
      if (!target) return { state: "none" };
      await db.delete(userFollows).where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, target.userId)));
      return { state: "none" };
    }),

    /** Accept or decline a follow request sent to the current user. */
    respond: protectedProcedure
      .input(z.object({ username: z.string(), accept: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
        const follower = rows[0];
        if (!follower) throw new TRPCError({ code: "NOT_FOUND", message: "Member not found." });
        const pending = await db
          .select()
          .from(userFollows)
          .where(and(eq(userFollows.followerId, follower.userId), eq(userFollows.followingId, ctx.user.id), eq(userFollows.status, "pending")))
          .limit(1);
        if (!pending[0]) throw new TRPCError({ code: "NOT_FOUND", message: "No follow request from this member." });
        if (!input.accept) {
          await db.delete(userFollows).where(eq(userFollows.id, pending[0].id));
          return { state: "none" };
        }
        await db.update(userFollows).set({ status: "accepted" }).where(eq(userFollows.id, pending[0].id));
        const me = await getProfileFor(db, ctx.user.id);
        await notifyUser({
          userId: follower.userId,
          actorId: ctx.user.id,
          kind: "follow",
          title: `${me?.displayName ?? "A member"} accepted your follow request`,
          link: `/member/${me?.username ?? ""}`,
        });
        return { state: "accepted" };
      }),

    /** Remove a follower from your own profile. */
    removeFollower: protectedProcedure.input(z.object({ username: z.string() })).mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      if (!rows[0]) return { removed: false };
      await db.delete(userFollows).where(and(eq(userFollows.followerId, rows[0].userId), eq(userFollows.followingId, ctx.user.id)));
      return { removed: true };
    }),

    requests: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      return db
        .select({ userId: profiles.userId, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar, createdAt: userFollows.createdAt })
        .from(userFollows)
        .innerJoin(profiles, eq(userFollows.followerId, profiles.userId))
        .where(and(eq(userFollows.followingId, ctx.user.id), eq(userFollows.status, "pending")))
        .orderBy(desc(userFollows.createdAt))
        .limit(50);
    }),

    followers: publicProcedure.input(z.object({ username: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      const target = rows[0];
      if (!target) return [];
      if (target.isPrivate && ctx.user?.id !== target.userId) {
        const mine = ctx.user
          ? await db.select().from(userFollows).where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, target.userId), eq(userFollows.status, "accepted"))).limit(1)
          : [];
        if (!mine.length) return [];
      }
      const list = await withServiceAccess(() =>
        db
          .select({ userId: profiles.userId, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar, isPrivate: profiles.isPrivate })
          .from(userFollows)
          .innerJoin(profiles, eq(userFollows.followerId, profiles.userId))
          .where(and(eq(userFollows.followingId, target.userId), eq(userFollows.status, "accepted")))
          .orderBy(desc(userFollows.createdAt))
          .limit(100),
      );
      // Tell the caller which of these members they already follow back, so the
      // list can show Unfollow instead of a Follow button that does nothing new.
      const followedBack = ctx.user && list.length
        ? await db
            .select({ followingId: userFollows.followingId })
            .from(userFollows)
            .where(and(eq(userFollows.followerId, ctx.user.id), inArray(userFollows.followingId, list.map((row) => row.userId)), eq(userFollows.status, "accepted")))
        : [];
      const followedIds = new Set(followedBack.map((row) => row.followingId));
      return list.map((row) => ({ ...row, isFollowing: followedIds.has(row.userId) }));
    }),

    following: publicProcedure.input(z.object({ username: z.string() })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const rows = await db.select().from(profiles).where(eq(profiles.username, input.username.toLowerCase())).limit(1);
      const target = rows[0];
      if (!target) return [];
      if (target.isPrivate && ctx.user?.id !== target.userId) {
        const mine = ctx.user
          ? await db.select().from(userFollows).where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.followingId, target.userId), eq(userFollows.status, "accepted"))).limit(1)
          : [];
        if (!mine.length) return [];
      }
      return withServiceAccess(() =>
        db
          .select({ userId: profiles.userId, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar, isPrivate: profiles.isPrivate })
          .from(userFollows)
          .innerJoin(profiles, eq(userFollows.followingId, profiles.userId))
          .where(and(eq(userFollows.followerId, target.userId), eq(userFollows.status, "accepted")))
          .orderBy(desc(userFollows.createdAt))
          .limit(100),
      );
    }),

    /** Activity from the members you follow: posts, projects and finished lessons. */
    feed: protectedProcedure
      .input(z.object({ limit: z.number().int().min(1).max(50).default(20) }).optional())
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const limit = input?.limit ?? 20;
        const followingRows = await db
          .select({ followingId: userFollows.followingId })
          .from(userFollows)
          .where(and(eq(userFollows.followerId, ctx.user.id), eq(userFollows.status, "accepted")));
        const ids = followingRows.map((row) => row.followingId);
        if (!ids.length) return [];
        // Each member decides which kinds of activity the feed may show.
        const privacyRows = await db
          .select({ userId: profiles.userId, feedPosts: profiles.feedPosts, feedProjects: profiles.feedProjects, feedLessons: profiles.feedLessons })
          .from(profiles)
          .where(inArray(profiles.userId, ids));
        const postIds = privacyRows.filter((row) => row.feedPosts).map((row) => row.userId);
        const projectIds = privacyRows.filter((row) => row.feedProjects).map((row) => row.userId);
        const lessonIds = privacyRows.filter((row) => row.feedLessons).map((row) => row.userId);
        const [postRows, projectRows, lessonRows, contestRows] = await Promise.all([
          postIds.length
            ? db
                .select({ id: posts.id, title: posts.title, kind: posts.kind, createdAt: posts.createdAt, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar })
                .from(posts)
                .innerJoin(profiles, eq(posts.userId, profiles.userId))
                .where(inArray(posts.userId, postIds))
                .orderBy(desc(posts.createdAt))
                .limit(limit)
            : Promise.resolve([]),
          projectIds.length
            ? db
                .select({ id: projects.id, title: projects.title, slug: projects.slug, createdAt: projects.createdAt, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar })
                .from(projects)
                .innerJoin(profiles, eq(projects.userId, profiles.userId))
                .where(inArray(projects.userId, projectIds))
                .orderBy(desc(projects.createdAt))
                .limit(limit)
            : Promise.resolve([]),
          lessonIds.length
            ? withServiceAccess(async () => await db
                .select({ lessonTitle: lessons.title, lessonSlug: lessons.slug, pathSlug: learningPaths.slug, createdAt: lessonProgress.createdAt, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar })
                .from(lessonProgress)
                .innerJoin(lessons, eq(lessonProgress.lessonId, lessons.id))
                .innerJoin(learningPaths, eq(lessons.pathId, learningPaths.id))
                .innerJoin(profiles, eq(lessonProgress.userId, profiles.userId))
                .where(inArray(lessonProgress.userId, lessonIds))
                .orderBy(desc(lessonProgress.createdAt))
                .limit(limit))
            : Promise.resolve([]),
          projectIds.length || postIds.length || lessonIds.length
            ? withServiceAccess(async () => await db
                .select({ contestTitle: contests.title, contestSlug: contests.slug, createdAt: contestRegistrations.createdAt, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar })
                .from(contestRegistrations)
                .innerJoin(contests, eq(contestRegistrations.contestId, contests.id))
                .innerJoin(profiles, eq(contestRegistrations.userId, profiles.userId))
                .where(inArray(contestRegistrations.userId, ids))
                .orderBy(desc(contestRegistrations.createdAt))
                .limit(limit))
            : Promise.resolve([]),
        ]);
        const items = [
          ...postRows.map((row) => ({ kind: "post" as const, at: row.createdAt, actor: { username: row.username, displayName: row.displayName, avatar: row.avatar }, title: row.title, detail: row.kind, link: `/post/${row.id}` })),
          ...projectRows.map((row) => ({ kind: "project" as const, at: row.createdAt, actor: { username: row.username, displayName: row.displayName, avatar: row.avatar }, title: row.title, detail: "New project", link: `/project/${row.slug}` })),
          ...lessonRows.map((row) => ({ kind: "lesson" as const, at: row.createdAt, actor: { username: row.username, displayName: row.displayName, avatar: row.avatar }, title: row.lessonTitle, detail: "Finished a lesson", link: `/learn/${row.pathSlug}/${row.lessonSlug}` })),
          ...contestRows.map((row) => ({ kind: "contest" as const, at: row.createdAt, actor: { username: row.username, displayName: row.displayName, avatar: row.avatar }, title: row.contestTitle, detail: "Registered for a contest", link: `/contests` })),
        ];
        return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
      }),

    /** Members you do not follow yet. Blocked members are never suggested. */
    suggestions: publicProcedure
      .input(z.object({ limit: z.number().int().min(1).max(20).default(6) }).optional())
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const limit = input?.limit ?? 6;
        const rows = await db
          .select({ userId: profiles.userId, username: profiles.username, displayName: profiles.displayName, avatar: profiles.avatar, skillLevel: profiles.skillLevel, isPrivate: profiles.isPrivate })
          .from(profiles)
          .orderBy(desc(profiles.createdAt))
          .limit(50);
        if (!ctx.user) return rows.slice(0, limit);
        const [followed, blocked] = await Promise.all([
          db.select({ followingId: userFollows.followingId }).from(userFollows).where(eq(userFollows.followerId, ctx.user.id)),
          db.select({ blockedId: userBlocks.blockedId }).from(userBlocks).where(eq(userBlocks.blockerId, ctx.user.id)),
        ]);
        const skip = new Set<number>([ctx.user.id, ...followed.map((row) => row.followingId), ...blocked.map((row) => row.blockedId)]);
        return rows.filter((row) => !skip.has(row.userId)).slice(0, limit).map((row) => ({ ...row, reason: "New member you may want to follow" }));
      }),
  }),

  commons: router({
    channels: router({
      list: publicProcedure.input(z.object({ communityId: z.number().int().optional() }).optional()).query(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = input?.communityId
          ? await db.select().from(channels).where(eq(channels.communityId, input.communityId)).orderBy(asc(channels.name))
          : await db.select().from(channels).orderBy(asc(channels.name));
        // Hide private channels from users who are not members (or community managers).
        const userId = ctx.user?.id;
        if (!userId) return rows.filter((row) => row.visibility === "public");
        const result = [];
        for (const row of rows) {
          if (row.visibility === "public") { result.push(row); continue; }
          let allowed = false;
          if (row.communityId) {
            allowed = await canManageCommunity(db, row.communityId, userId, ctx.user?.role);
          }
          if (!allowed) {
            const memberRows = await db.select().from(channelMembers).where(and(eq(channelMembers.channelId, row.id), eq(channelMembers.userId, userId))).limit(1);
            allowed = memberRows.length > 0;
          }
          if (allowed) result.push(row);
        }
        return result;
      }),
      create: protectedProcedure.input(z.object({ name: z.string().trim().min(1).max(120), slug: z.string().trim().min(1).max(80), communityId: z.number().int().optional(), type: z.enum(["general", "announcement", "learning", "technical", "project", "social", "support", "temporary"]).default("general"), visibility: z.enum(["public", "private"]).default("public"), description: z.string().max(500).optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        if (input.communityId) {
          const community = await withServiceAccess(async () => await db.select().from(commonsCommunities).where(eq(commonsCommunities.id, input.communityId as number)).limit(1));
          if (!community[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
          await assertCommunityPermission(db, input.communityId, ctx.user, "community.channels.manage");
        } else if (!hasPlatformPermission(ctx.user, "platform.admin")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only platform administrators can create a channel outside a community." });
        }
        // Batch 1, item 7: one transaction covers the channel, its
        // conversation and both creator membership rows. A failure at any step
        // rolls the whole thing back, so no half-made channel is left behind.
        const channelId = await db.transaction(async (tx) => {
          let inserted;
          try {
            [inserted] = await withServiceAccess(async () => await tx
              .insert(channels)
              .values({ name: input.name, slug: input.slug, communityId: input.communityId ?? null, type: input.type, visibility: input.visibility, description: input.description ?? null })
              .returning());
          } catch (error) {
            if ((error as { cause?: { code?: string } })?.cause?.code === "23505") {
              throw new TRPCError({ code: "CONFLICT", message: "A channel with this slug already exists." });
            }
            throw error;
          }
          const [conv] = await withServiceAccess(async () => await tx.insert(conversations).values({ kind: "channel", channelId: inserted.id, title: input.name }).returning());
          // Keep channel and conversation membership in step from the start.
          // H2: conflict-safe, so a retry or a race cannot raise the unique index.
          await tx.insert(channelMembers).values({ channelId: inserted.id, userId: ctx.user.id }).onConflictDoNothing();
          await tx.insert(conversationMembers).values({ conversationId: conv.id, userId: ctx.user.id, requestStatus: "accepted" }).onConflictDoNothing();
          return inserted.id;
        });
        return { id: channelId };
      }),
      /** Join a channel: writes both membership rows so mute, archive and unread counts work. */
      join: protectedProcedure.input(z.object({ channelId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const channel = await getChannel(db, input.channelId);
        if (!channel) throw new TRPCError({ code: "NOT_FOUND", message: "Channel not found." });
        // A private channel is open to its community staff and to active members of its community only.
        if (channel.visibility === "private") {
          const allowed =
            (channel.communityId ? await canManageCommunity(db, channel.communityId, ctx.user.id, ctx.user.role) : false) ||
            (await isChannelMember(db, channel.id, ctx.user.id)) ||
            (channel.communityId
              ? (await getCommunityMembership(db, channel.communityId, ctx.user.id))?.status === "active"
              : false);
          if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this channel." });
        }
        await addChannelMembership(db, channel.id, ctx.user.id);
        return { ok: true, channelId: channel.id };
      }),
      /** Leave a channel: removes both membership rows. */
      leave: protectedProcedure.input(z.object({ channelId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const channel = await getChannel(db, input.channelId);
        if (!channel) throw new TRPCError({ code: "NOT_FOUND", message: "Channel not found." });
        await removeChannelMembership(db, channel.id, ctx.user.id);
        return { ok: true, channelId: channel.id };
      }),
    }),

    conversations: router({
      forChannel: publicProcedure.input(z.object({ channelId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        const ch = await db.select().from(channels).where(eq(channels.id, input.channelId)).limit(1);
        if (!ch[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Channel not found." });
        if (ch[0].visibility === "private") {
          const userId = ctx.user?.id;
          if (!userId) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in required." });
          const member = await db.select().from(channelMembers).where(and(eq(channelMembers.channelId, input.channelId), eq(channelMembers.userId, userId))).limit(1);
          let allowed = member.length > 0;
          if (!allowed && ch[0].communityId) {
            allowed = await canManageCommunity(db, ch[0].communityId, userId, ctx.user?.role);
          }
          if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this channel." });
        }
        const rows = await db.select().from(conversations).where(eq(conversations.channelId, input.channelId)).limit(1);
        return rows[0] ?? null;
      }),
      /**
       * P3-13: one direct conversation per participant pair.
       *
       * The pair has a canonical key (`lowId:highId`) with a unique index in
       * the database. The insert asks the database to keep the first key and
       * to answer `nothing` for a second one, so two simultaneous requests or
       * a reversed order cannot make a duplicate. The loser of that race reads
       * the winning row back and reuses it.
       *
       * The block check runs first, so a blocked pair never gets a row. A pair
       * whose request was declined stays declined: the existing conversation
       * is not reopened and no new one is created.
       */
      createDirect: protectedProcedure.input(z.object({ userId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await validateDirectTarget(db, ctx.user.id, input.userId);
        const dmKey = directConversationKey(ctx.user.id, input.userId);
        return db.transaction(async (tx) => {
          const [inserted] = await withServiceAccess(async () => await tx
            .insert(conversations)
            .values({ kind: "direct", title: null, dmKey })
            .onConflictDoNothing({ target: conversations.dmKey })
            .returning());
          if (inserted) {
            await withServiceAccess(() => tx.insert(conversationMembers).values([
              { conversationId: inserted.id, userId: ctx.user.id, requestStatus: "accepted" },
              { conversationId: inserted.id, userId: input.userId, requestStatus: "pending" },
            ]).onConflictDoNothing());
            return { id: inserted.id };
          }
          const existingRows = await tx
            .select()
            .from(conversations)
            .where(and(eq(conversations.kind, "direct"), eq(conversations.dmKey, dmKey)))
            .limit(1);
          const existing = existingRows[0];
          if (!existing) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not open the conversation." });
          const declinedRows = await tx
            .select({ id: conversationMembers.id })
            .from(conversationMembers)
            .where(and(eq(conversationMembers.conversationId, existing.id), eq(conversationMembers.requestStatus, "declined")))
            .limit(1);
          if (declinedRows.length > 0) {
            throw new TRPCError({ code: "FORBIDDEN", message: "This person declined your message request." });
          }
          return { id: existing.id };
        });
      }),
      /**
       * Batch 1, item 9: group creation is atomic and checked.
       *
       * - The payload rejects self, duplicate ids and non-positive ids.
       * - At most MAX_GROUP_PARTICIPANTS people, the creator included.
       * - Every other member must exist.
       * - No blocker/blocked pair may sit in the same group, in either
       *   direction, and this covers pairs between members too.
       * - The conversation and its membership rows are written in one
       *   transaction, so a failure leaves no conversation without members.
       */
      createGroup: protectedProcedure
        .input(
          z.object({
            title: z.string().trim().min(1).max(160),
            userIds: z.array(z.number().int().positive()).min(1).max(MAX_GROUP_PARTICIPANTS),
          }),
        )
        .mutation(async ({ ctx, input }) => {
          const db = await requireDb();
          const seen = new Set<number>();
          for (const id of input.userIds) {
            if (id === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "Do not add yourself. You are the group creator." });
            if (seen.has(id)) throw new TRPCError({ code: "BAD_REQUEST", message: "Each member can appear only once." });
            seen.add(id);
          }
          const participants = [ctx.user.id, ...input.userIds];
          if (participants.length > MAX_GROUP_PARTICIPANTS) {
            throw new TRPCError({ code: "BAD_REQUEST", message: `A group can hold at most ${MAX_GROUP_PARTICIPANTS} people.` });
          }
          return db.transaction(async (tx) => {
            const found = await tx.select({ id: users.id }).from(users).where(inArray(users.id, input.userIds));
            if (found.length !== input.userIds.length) {
              throw new TRPCError({ code: "NOT_FOUND", message: "One or more users not found." });
            }
            // service: a block between two other participants is not the
            // caller's row, so the owner policy would hide it.
            const blockRows = await withServiceAccess(() => tx
              .select({ blockerId: userBlocks.blockerId, blockedId: userBlocks.blockedId })
              .from(userBlocks)
              .where(or(inArray(userBlocks.blockerId, participants), inArray(userBlocks.blockedId, participants))));
            const inside = new Set(participants);
            if (blockRows.some((row) => inside.has(row.blockerId) && inside.has(row.blockedId))) {
              throw new TRPCError({ code: "FORBIDDEN", message: "One or more members cannot be in a group together." });
            }
            const [conv] = await withServiceAccess(async () => await tx.insert(conversations).values({ kind: "group", title: input.title }).returning());
            await withServiceAccess(() => tx.insert(conversationMembers).values(participants.map((userId) => ({ conversationId: conv.id, userId }))));
            return { id: conv.id };
          });
        }),
      list: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const memberships = await db.select().from(conversationMembers).where(eq(conversationMembers.userId, ctx.user.id));
        if (!memberships.length) return [];
        const memberByConv = new Map(memberships.map((m) => [m.conversationId, m]));
        const ids = memberships.map((m) => m.conversationId);
        const convs = await db.select().from(conversations).where(inArray(conversations.id, ids)).orderBy(desc(conversations.createdAt));
        // A declined request is closed for this member: no list entry, preview
        // or unread count. The sender still sees the conversation.
        const visible = convs.filter((conv) => memberByConv.get(conv.id)?.requestStatus !== "declined");
        if (!visible.length) return [];
        const visibleIds = visible.map((conv) => conv.id);
        // Three grouped queries cover every conversation in the inbox, so the
        // number of queries does not grow with the number of conversations.
        const [lastRows, countRows, unreadRows] = await Promise.all([
          db
            .select()
            .from(messages)
            .where(
              inArray(
                messages.id,
                db
                  .select({ id: sql<number>`max(${messages.id})` })
                  .from(messages)
                  .where(inArray(messages.conversationId, visibleIds))
                  .groupBy(messages.conversationId),
              ),
            ),
          db
            .select({ conversationId: messages.conversationId, authorId: messages.authorId, c: count() })
            .from(messages)
            .where(inArray(messages.conversationId, visibleIds))
            .groupBy(messages.conversationId, messages.authorId),
          db
            .select({ conversationId: messages.conversationId, c: count() })
            .from(messages)
            .innerJoin(
              conversationMembers,
              and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.userId, ctx.user.id)),
            )
            .where(
              and(
                inArray(messages.conversationId, visibleIds),
                ne(messages.authorId, ctx.user.id),
                or(isNull(conversationMembers.lastReadAt), gt(messages.createdAt, conversationMembers.lastReadAt)),
              ),
            )
            .groupBy(messages.conversationId),
        ]);
        const lastByConv = new Map(lastRows.map((row) => [row.conversationId, row]));
        const totalByConv = new Map<number, number>();
        const mineByConv = new Map<number, number>();
        for (const row of countRows) {
          const total = Number(row.c ?? 0);
          totalByConv.set(row.conversationId, (totalByConv.get(row.conversationId) ?? 0) + total);
          if (row.authorId === ctx.user.id) mineByConv.set(row.conversationId, total);
        }
        const unreadByConv = new Map(unreadRows.map((row) => [row.conversationId, Number(row.c ?? 0)]));
        return visible.map((conv) => {
          const membership = memberByConv.get(conv.id);
          const last = lastByConv.get(conv.id) ?? null;
          const myMessageCount = mineByConv.get(conv.id) ?? 0;
          // Explicit fields only: the internal `dmKey` pair identity stays out
          // of the API response.
          return {
            id: conv.id,
            kind: conv.kind,
            channelId: conv.channelId,
            title: conv.title,
            createdAt: conv.createdAt,
            lastMessageAt: last?.createdAt ?? null,
            lastMessagePreview: last && !last.deletedAt ? last.content : null,
            unreadCount: unreadByConv.get(conv.id) ?? 0,
            myMessageCount,
            isRequest: conv.kind === "direct" && myMessageCount === 0,
            muted: membership?.muted ?? false,
            archived: membership?.archived ?? false,
            requestStatus: membership?.requestStatus ?? "accepted",
          };
        });
      }),
      members: protectedProcedure.input(z.object({ conversationId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role);
        return db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, input.conversationId));
      }),
      /** True when another member declined, so the chat screen can show a decline state. */
      requestState: protectedProcedure.input(z.object({ conversationId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role);
        // Only a direct request closes for the sender; groups and channels stay open.
        const conv = await getConversation(db, input.conversationId);
        if (conv?.kind !== "direct") return { declinedByOther: false };
        return { declinedByOther: await hasDeclinedParticipant(db, input.conversationId, ctx.user.id) };
      }),
      markRead: protectedProcedure.input(z.object({ conversationId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role);
        await db.update(conversationMembers).set({ lastReadAt: new Date() }).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, ctx.user.id)));
        return { ok: true };
      }),
      setMuted: protectedProcedure.input(z.object({ conversationId: z.number().int(), muted: z.boolean() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role);
        await db.update(conversationMembers).set({ muted: input.muted }).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, ctx.user.id)));
        return { ok: true };
      }),
      setArchived: protectedProcedure.input(z.object({ conversationId: z.number().int(), archived: z.boolean() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role);
        await db.update(conversationMembers).set({ archived: input.archived }).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, ctx.user.id)));
        return { ok: true };
      }),
      acceptRequest: protectedProcedure.input(z.object({ conversationId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role, { allowPendingRequest: true });
        await db.update(conversationMembers).set({ requestStatus: "accepted" }).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, ctx.user.id)));
        return { ok: true };
      }),
      declineRequest: protectedProcedure.input(z.object({ conversationId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role, { allowPendingRequest: true });
        await db.update(conversationMembers).set({ requestStatus: "declined", archived: true }).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, ctx.user.id)));
        return { ok: true };
      }),
    }),

    messages: router({
      list: protectedProcedure.input(z.object({ conversationId: z.number().int(), limit: z.number().int().min(1).max(100).default(50), beforeId: z.number().int().optional(), q: z.string().trim().max(100).optional() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role);
        const conditions = [eq(messages.conversationId, input.conversationId)];
        if (input.q) conditions.push(ilike(messages.content, `%${input.q}%`));
        if (input.beforeId) conditions.push(sql`${messages.id} < ${input.beforeId}`);
        const rows = await db.select().from(messages).where(and(...conditions)).orderBy(desc(messages.id)).limit(input.limit);
        return rows.reverse();
      }),
      send: actorProcedure.input(z.object({ conversationId: z.number().int(), content: z.string().trim().min(1).max(8000), contentFormat: z.enum(["plain", "rich"]).default("plain").optional(), parentMessageId: z.number().int().optional(), messageType: z.enum(["text", "system", "poll", "question", "event", "collaboration"]).default("text"), metadata: z.string().optional(), idempotencyKey: z.string().trim().min(1).max(64).optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const isBot = !!ctx.bot;
        if (!isBot && ctx.user) {
          // A shared counter stops message spam and holds across instances (P3-03).
          // Limit is env-tunable (MESSAGES_RATE_LIMIT_MAX) for the Retry-After test.
          const sending = await recordAttempt(`messages:${ctx.user.id}`, Number(process.env.MESSAGES_RATE_LIMIT_MAX) || 30, 60_000);
          if (!sending.ok) {
            throw tooManyRequests(
              ctx.res,
              sending.retryAfterMs,
              `You are sending messages too fast. Try again in ${Math.ceil(sending.retryAfterMs / 1000)}s.`,
            );
          }
          await assertConversationWrite(db, input.conversationId, ctx.user.id, ctx.user.role);
        }
        const actorId = ctx.bot ? ctx.bot.userId : ctx.user!.id;
        // Bot content + permission checks.
        if (isBot) {
          if (input.content.length > 4000) throw new TRPCError({ code: "BAD_REQUEST", message: "Bot message too long." });
          // resolve community from conversation
          const convRows = await withServiceAccess(async () => await db.select().from(conversations).where(eq(conversations.id, input.conversationId)).limit(1));
          const conv = convRows[0];
          let communityId: number | null = null;
          if (conv?.channelId) {
            const chRows = await withServiceAccess(async () => await db.select().from(channels).where(eq(channels.id, conv.channelId as number)).limit(1));
            communityId = chRows[0]?.communityId ?? null;
          }
          if (!communityId) throw new TRPCError({ code: "BAD_REQUEST", message: "Bot can only post in community channels." });
          if (!ctx.bot!.scopes.has(communityId) || !ctx.bot!.scopes.get(communityId)!.has("int.post_message")) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Missing int.post_message scope." });
          }
          // community bots enabled + bot enabled
          const { isCommunityBotsEnabled, checkBotRateLimit } = await import("./bots");
          if (!(await isCommunityBotsEnabled(communityId))) throw new TRPCError({ code: "FORBIDDEN", message: "Bots disabled in this community." });
          // rate limits: per channel 10/min, 2s between messages, max 5 in a row
          const rl = checkBotRateLimit(ctx.bot!.botId, conv.channelId ?? undefined);
          if (!rl.ok) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: rl.reason ?? "Rate limited." });
          // 2s cooldown between messages in same channel
          const lastMsg = await withServiceAccess(async () => await db.select().from(messages).where(eq(messages.conversationId, input.conversationId)).orderBy(desc(messages.createdAt)).limit(1));
          if (lastMsg[0] && lastMsg[0].authorId === actorId) {
            const ago = Date.now() - new Date(lastMsg[0].createdAt).getTime();
            if (ago < 2000) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Wait before posting again." });
            // max 5 in a row
            const recent = await withServiceAccess(async () => await db.select().from(messages).where(eq(messages.conversationId, input.conversationId)).orderBy(desc(messages.id)).limit(5));
            const consecutive = recent.filter((m) => m.authorId === actorId).length;
            if (consecutive >= 5 && recent.every((m) => m.authorId === actorId)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many consecutive bot messages." });
          }
        }
        if (input.idempotencyKey) {
          const existing = await db.select().from(messages).where(and(eq(messages.idempotencyKey, input.idempotencyKey), eq(messages.authorId, actorId))).limit(1);
          if (existing[0]) return { id: existing[0].id };
        }
        const insertMessage = () => db.insert(messages).values({ conversationId: input.conversationId, authorId: actorId, content: input.content, contentFormat: input.contentFormat ?? "plain", parentMessageId: input.parentMessageId ?? null, messageType: input.messageType, metadata: input.metadata ?? null, idempotencyKey: input.idempotencyKey ?? null, deliveryStatus: "sent" }).returning();
        let insertedRows;
        try {
          insertedRows = isBot ? await withServiceAccess(insertMessage) : await insertMessage();
        } catch (error) {
          // Two sends with the same key can race; the unique index keeps one row.
          if (input.idempotencyKey && (error as { cause?: { code?: string } })?.cause?.code === "23505") {
            const existing = await db.select().from(messages).where(and(eq(messages.idempotencyKey, input.idempotencyKey), eq(messages.authorId, actorId))).limit(1);
            if (existing[0]) return { id: existing[0].id };
          }
          throw error;
        }
        const [inserted] = insertedRows;
        if (input.parentMessageId) {
          const runThreads = async () => {
            const existing = await db.select().from(threads).where(eq(threads.messageId, input.parentMessageId as number)).limit(1);
            if (existing[0]) {
              await db.update(threads).set({ replyCount: (existing[0].replyCount ?? 0) + 1, lastReplyAt: new Date() }).where(eq(threads.id, existing[0].id));
            } else {
              await db.insert(threads).values({ messageId: input.parentMessageId as number, replyCount: 1, lastReplyAt: new Date() });
            }
          };
          if (isBot) await withServiceAccess(runThreads); else await runThreads();
        }
        // Mirror the message into Discord when the channel has a bridge.
        try {
          const convRows = await withServiceAccess(async () => await db.select({ channelId: conversations.channelId }).from(conversations).where(eq(conversations.id, input.conversationId)).limit(1));
          if (convRows[0]?.channelId) await enqueueDiscordRelay(db, convRows[0].channelId, inserted.id);
          if (convRows[0]?.channelId) await enqueueSlackRelay(db, convRows[0].channelId, inserted.id);
        } catch (e) {
          console.warn("[discord/slack] relay enqueue failed", e instanceof Error ? e.message : e);
        }
        // Enqueue bot event (best effort).
        try {
          const { enqueueEvent } = await import("./bots");
          await enqueueEvent("message.created", {
            messageId: inserted.id,
            conversationId: input.conversationId,
            authorId: actorId,
            content: input.content,
          });
        } catch (e) {
          console.warn("[bots] enqueue failed", e instanceof Error ? e.message : e);
        }
        return { id: inserted.id };
      }),
      edit: protectedProcedure.input(z.object({ id: z.number().int(), content: z.string().trim().min(1).max(8000) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertMessageAccess(db, input.id, ctx.user.id, ctx.user.role);
        const rows = await db.select().from(messages).where(eq(messages.id, input.id)).limit(1);
        if (!rows[0] || rows[0].authorId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN" });
        await db.update(messages).set({ content: input.content, edited: true, updatedAt: new Date() }).where(eq(messages.id, input.id));
        return { ok: true };
      }),
      pin: protectedProcedure.input(z.object({ id: z.number().int(), pinned: z.boolean() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertMessageAccess(db, input.id, ctx.user.id, ctx.user.role);
        const rows = await db.select().from(messages).where(eq(messages.id, input.id)).limit(1);
        if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND" });
        if (rows[0].authorId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        let meta: Record<string, unknown> = {};
        try { if (rows[0].metadata) meta = JSON.parse(rows[0].metadata); } catch { meta = {}; }
        meta.pinned = input.pinned;
        await db.update(messages).set({ metadata: JSON.stringify(meta), updatedAt: new Date() }).where(eq(messages.id, input.id));
        return { ok: true };
      }),
      delete: actorProcedure.input(z.object({ id: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const isBot = !!ctx.bot;
        if (!isBot && ctx.user) {
          await assertMessageAccess(db, input.id, ctx.user.id, ctx.user.role);
        }
        const rows = await db.select().from(messages).where(eq(messages.id, input.id)).limit(1);
        const msg = rows[0];
        if (!msg) throw new TRPCError({ code: "NOT_FOUND" });
        let communityId: number | null = null;
        if (isBot) {
          // resolve community
          const convRows = await withServiceAccess(async () => await db.select().from(conversations).where(eq(conversations.id, msg.conversationId)).limit(1));
          const conv = convRows[0];
          if (conv?.channelId) {
            const chRows = await withServiceAccess(async () => await db.select().from(channels).where(eq(channels.id, conv.channelId as number)).limit(1));
            communityId = chRows[0]?.communityId ?? null;
          }
          if (!communityId || !ctx.bot!.scopes.has(communityId) || !ctx.bot!.scopes.get(communityId)!.has("mod.delete_message")) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Missing mod.delete_message scope." });
          }
          const { isCommunityBotsEnabled, checkBotRateLimit } = await import("./bots");
          if (!(await isCommunityBotsEnabled(communityId))) throw new TRPCError({ code: "FORBIDDEN", message: "Bots disabled." });
          // block actions on moderator/admin authors
          const authorRows = await db.select().from(users).where(eq(users.id, msg.authorId)).limit(1);
          // check if author is community moderator/admin
          const memberRows = await withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, communityId as number), eq(commonsCommunityMembers.userId, msg.authorId))).limit(1));
          const role = memberRows[0]?.role;
          if (role === "owner" || role === "admin" || role === "moderator") {
            throw new TRPCError({ code: "FORBIDDEN", message: "Cannot act on moderator/admin messages." });
          }
          const rl = checkBotRateLimit(ctx.bot!.botId);
          if (!rl.ok) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: rl.reason ?? "Rate limited." });
        } else {
          if (msg.authorId !== ctx.user!.id) throw new TRPCError({ code: "FORBIDDEN" });
        }
        await db.update(messages).set({ deletedAt: new Date(), content: "" }).where(eq(messages.id, input.id));
        if (isBot && ctx.bot) {
          const { writeAudit } = await import("./bots");
          await writeAudit(db, ctx.bot.botId, communityId, "message.deleted", "message", input.id, "spam moderation");
        }
        return { ok: true };
      }),
    }),

    reactions: router({
      toggle: protectedProcedure.input(z.object({ messageId: z.number().int(), emoji: z.string().min(1).max(32) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertMessageAccess(db, input.messageId, ctx.user.id, ctx.user.role);
        const existing = await db.select().from(messageReactions).where(and(eq(messageReactions.messageId, input.messageId), eq(messageReactions.userId, ctx.user.id), eq(messageReactions.emoji, input.emoji))).limit(1);
        if (existing[0]) {
          await db.delete(messageReactions).where(eq(messageReactions.id, existing[0].id));
          return { active: false };
        }
        await db.insert(messageReactions).values({ messageId: input.messageId, userId: ctx.user.id, emoji: input.emoji });
        return { active: true };
      }),
      list: protectedProcedure.input(z.object({ messageId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertMessageAccess(db, input.messageId, ctx.user.id, ctx.user.role);
        return db.select().from(messageReactions).where(eq(messageReactions.messageId, input.messageId));
      }),
    }),

    threads: router({
      replies: protectedProcedure.input(z.object({ parentMessageId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertMessageAccess(db, input.parentMessageId, ctx.user.id, ctx.user.role);
        return db.select().from(messages).where(eq(messages.parentMessageId, input.parentMessageId)).orderBy(asc(messages.id));
      }),
      follow: protectedProcedure.input(z.object({ threadId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const threadRows = await db.select().from(threads).where(eq(threads.id, input.threadId)).limit(1);
        if (!threadRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Thread not found." });
        await assertMessageAccess(db, threadRows[0].messageId, ctx.user.id, ctx.user.role);
        const existing = await db.select().from(threadFollowers).where(and(eq(threadFollowers.threadId, input.threadId), eq(threadFollowers.userId, ctx.user.id))).limit(1);
        if (existing[0]) {
          await db.delete(threadFollowers).where(eq(threadFollowers.id, existing[0].id));
          return { following: false };
        }
        await db.insert(threadFollowers).values({ threadId: input.threadId, userId: ctx.user.id });
        return { following: true };
      }),
    }),

    saved: router({
      toggle: protectedProcedure.input(z.object({ id: z.number().int().optional(), messageId: z.number().int().optional(), resourceId: z.number().int().optional(), collectionId: z.number().int().optional(), note: z.string().optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        // Recheck source access before saving a message reference.
        if (input.messageId) {
          await assertMessageAccess(db, input.messageId, ctx.user.id, ctx.user.role);
        }
        let existing: any[] = [];
        if (input.id) {
          existing = await db.select().from(savedItems).where(and(eq(savedItems.id, input.id), eq(savedItems.userId, ctx.user.id))).limit(1);
        } else {
          const conditions: any[] = [eq(savedItems.userId, ctx.user.id)];
          if (input.messageId !== undefined) conditions.push(eq(savedItems.messageId, input.messageId)); else conditions.push(isNull(savedItems.messageId));
          if (input.resourceId !== undefined) conditions.push(eq(savedItems.resourceId, input.resourceId)); else conditions.push(isNull(savedItems.resourceId));
          existing = await db.select().from(savedItems).where(and(...conditions)).limit(1);
        }
        if (existing[0]) {
          await db.delete(savedItems).where(eq(savedItems.id, existing[0].id));
          return { saved: false };
        }
        if (input.id) {
          return { saved: false };
        }
        await db.insert(savedItems).values({ userId: ctx.user.id, messageId: input.messageId ?? null, resourceId: input.resourceId ?? null, collectionId: input.collectionId ?? null, note: input.note ?? null });
        return { saved: true };
      }),
      list: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const rows = await db.select().from(savedItems).where(eq(savedItems.userId, ctx.user.id)).orderBy(desc(savedItems.createdAt));
        // Recheck source access: a saved reference to a message the user can
        // no longer read (removed from a channel, blocked user, declined
        // request) must not keep exposing its content.
        const visible = [];
        for (const row of rows) {
          if (row.messageId) {
            try {
              await assertMessageAccess(db, row.messageId, ctx.user.id, ctx.user.role);
            } catch {
              continue;
            }
          }
          visible.push(row);
        }
        return visible;
      }),
      updateNote: protectedProcedure.input(z.object({ id: z.number().int(), note: z.string().max(2000).optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await db.select().from(savedItems).where(and(eq(savedItems.id, input.id), eq(savedItems.userId, ctx.user.id))).limit(1);
        if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Saved item not found." });
        await db.update(savedItems).set({ note: input.note ?? null }).where(eq(savedItems.id, input.id));
        return { ok: true };
      }),
      setArchived: protectedProcedure.input(z.object({ id: z.number().int(), archived: z.boolean() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await db.select().from(savedItems).where(and(eq(savedItems.id, input.id), eq(savedItems.userId, ctx.user.id))).limit(1);
        if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Saved item not found." });
        await db.update(savedItems).set({ archived: input.archived }).where(eq(savedItems.id, input.id));
        return { ok: true };
      }),
      collections: router({
        list: protectedProcedure.query(async ({ ctx }) => {
          const db = await requireDb();
          return db.select().from(savedCollections).where(eq(savedCollections.userId, ctx.user.id));
        }),
        create: protectedProcedure.input(z.object({ name: z.string().trim().min(1).max(120) })).mutation(async ({ ctx, input }) => {
          const db = await requireDb();
          const [inserted] = await db.insert(savedCollections).values({ userId: ctx.user.id, name: input.name }).returning();
          return { id: inserted.id };
        }),
      }),
    }),

    moderation: router({
      report: actorProcedure.input(z.object({ targetType: z.enum(["message", "user", "community", "channel"]), targetId: z.number().int(), reason: z.string().trim().min(3).max(2000), communityId: z.number().int().optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const actorId = ctx.bot ? ctx.bot.userId : ctx.user!.id;
        const communityId = input.communityId ?? (await moderationCommunityId(db, input.targetType, input.targetId));
        if (communityId && ctx.user) {
          await assertCommunityPermission(db, communityId, ctx.user, "community.view");
        }
        const [inserted] = await withServiceAccess(async () => await db.insert(moderationReports).values({ reporterId: actorId, targetType: input.targetType, targetId: input.targetId, communityId, reason: input.reason }).returning());
        return { id: inserted.id };
      }),
      list: protectedProcedure.query(async ({ ctx }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can view moderation reports." });
        const db = await requireDb();
        return withServiceAccess(async () => await db.select().from(moderationReports).orderBy(desc(moderationReports.createdAt)).limit(100));
      }),
      /** Community moderators see only the reports for their own community. */
      listCommunity: protectedProcedure.input(z.object({ communityId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertCommunityPermission(db, input.communityId, ctx.user, "community.moderate");
        return withServiceAccess(async () => await db
          .select()
          .from(moderationReports)
          .where(eq(moderationReports.communityId, input.communityId))
          .orderBy(desc(moderationReports.createdAt))
          .limit(100));
      }),
      /** Reports a signed-in member filed, with any appeal on each report. */
      myReports: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const reports = await withServiceAccess(async () => await db
          .select()
          .from(moderationReports)
          .where(eq(moderationReports.reporterId, ctx.user.id))
          .orderBy(desc(moderationReports.createdAt))
          .limit(50));
        const reportIds = reports.map((row) => row.id);
        const appeals = await withServiceAccess(async () => await db
          .select()
          .from(moderationAppeals)
          .where(reportIds.length ? or(eq(moderationAppeals.userId, ctx.user.id), inArray(moderationAppeals.reportId, reportIds))! : eq(moderationAppeals.userId, ctx.user.id))
          .orderBy(desc(moderationAppeals.createdAt))
          .limit(100));
        return reports.map((report) => ({
          ...report,
          appeal: appeals.find((appeal) => appeal.reportId === report.id && appeal.userId === ctx.user.id) ?? null,
        }));
      }),
      resolve: actorProcedure.input(z.object({ reportId: z.number().int(), action: z.enum(["warn", "remove", "restrict", "suspend", "ban"]), scope: z.enum(["message", "community", "platform"]), reason: z.string().trim().min(3).max(2000) })).mutation(async ({ ctx, input }) => {
        if (ctx.user) {
          if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can resolve moderation reports." });
        } else if (ctx.bot) {
          const hasModScope = Array.from(ctx.bot.scopes.values()).some((scopes) => scopes.has("mod.read_reports") || scopes.has("mod.delete_message"));
          if (!hasModScope) throw new TRPCError({ code: "FORBIDDEN", message: "Missing moderation scope." });
        }
        const db = await requireDb();
        const actorId = ctx.bot ? ctx.bot.userId : ctx.user!.id;
        await withServiceAccess(async () => {
          await db.insert(moderationActions).values({ reportId: input.reportId, actorId, action: input.action, scope: input.scope, reason: input.reason });
          await db.update(moderationReports).set({ status: "resolved" }).where(eq(moderationReports.id, input.reportId));
        });
        return { ok: true };
      }),
      /** A community moderator resolves a report inside their own community. */
      resolveCommunity: protectedProcedure.input(z.object({ reportId: z.number().int(), action: z.enum(["warn", "remove", "restrict", "suspend", "ban"]), scope: z.enum(["message", "community"]).default("message"), reason: z.string().trim().min(3).max(2000) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await withServiceAccess(async () => await db.select().from(moderationReports).where(eq(moderationReports.id, input.reportId)).limit(1));
        const report = rows[0];
        if (!report) throw new TRPCError({ code: "NOT_FOUND", message: "Report not found." });
        if (!report.communityId) throw new TRPCError({ code: "FORBIDDEN", message: "This report is not in a community." });
        await assertCommunityPermission(db, report.communityId, ctx.user, "community.moderate");
        await withServiceAccess(async () => {
          await db.insert(moderationActions).values({ reportId: report.id, actorId: ctx.user.id, action: input.action, scope: input.scope, reason: input.reason });
          await db.update(moderationReports).set({ status: "resolved" }).where(eq(moderationReports.id, report.id));
        });
        return { ok: true };
      }),
      audit: protectedProcedure.query(async ({ ctx }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can view audit logs." });
        const db = await requireDb();
        return withServiceAccess(async () => await db.select().from(moderationActions).orderBy(desc(moderationActions.createdAt)).limit(200));
      }),
      /** A reporter or the message author asks for a second look at a closed report. */
      appeal: protectedProcedure.input(z.object({ reportId: z.number().int(), reason: z.string().trim().min(3).max(2000) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await withServiceAccess(async () => await db.select().from(moderationReports).where(eq(moderationReports.id, input.reportId)).limit(1));
        const report = rows[0];
        if (!report) throw new TRPCError({ code: "NOT_FOUND", message: "Report not found." });
        if (report.status === "open" || report.status === "reviewing") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "You can appeal after the report is closed." });
        }
        const targetAuthor = await moderationTargetAuthorId(db, report.targetType, report.targetId);
        if (report.reporterId !== ctx.user.id && targetAuthor !== ctx.user.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only the reporter or the message author can appeal this report." });
        }
        const open = await withServiceAccess(async () => await db
          .select({ id: moderationAppeals.id })
          .from(moderationAppeals)
          .where(and(eq(moderationAppeals.reportId, report.id), eq(moderationAppeals.userId, ctx.user.id), eq(moderationAppeals.status, "open")))
          .limit(1));
        if (open[0]) throw new TRPCError({ code: "CONFLICT", message: "You already have an open appeal for this report." });
        const [inserted] = await withServiceAccess(async () => await db
          .insert(moderationAppeals)
          .values({ reportId: report.id, userId: ctx.user.id, reason: input.reason })
          .returning());
        return { id: inserted.id };
      }),
      appeals: protectedProcedure.input(z.object({ communityId: z.number().int().optional() }).optional()).query(async ({ ctx, input }) => {
        const db = await requireDb();
        if (input?.communityId) {
          await assertCommunityPermission(db, input.communityId, ctx.user, "community.moderate");
        } else if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator or community moderator can view appeals." });
        }
        const reports = await withServiceAccess(async () => await db.select().from(moderationReports).orderBy(desc(moderationReports.createdAt)).limit(500));
        const reportMap = new Map(reports.map((report) => [report.id, report]));
        const allowedIds = input?.communityId
          ? new Set(reports.filter((report) => report.communityId === input.communityId).map((report) => report.id))
          : null;
        const rows = await withServiceAccess(async () => await db.select().from(moderationAppeals).orderBy(desc(moderationAppeals.createdAt)).limit(200));
        return rows
          .filter((row) => !allowedIds || allowedIds.has(row.reportId))
          .map((row) => ({ ...row, report: reportMap.get(row.reportId) ?? null }));
      }),
      resolveAppeal: protectedProcedure.input(z.object({ appealId: z.number().int(), status: z.enum(["upheld", "overturned", "dismissed"]), note: z.string().trim().max(2000).optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await withServiceAccess(async () => await db.select().from(moderationAppeals).where(eq(moderationAppeals.id, input.appealId)).limit(1));
        const appeal = rows[0];
        if (!appeal) throw new TRPCError({ code: "NOT_FOUND", message: "Appeal not found." });
        const reportRows = await withServiceAccess(async () => await db.select().from(moderationReports).where(eq(moderationReports.id, appeal.reportId)).limit(1));
        const report = reportRows[0];
        if (!report) throw new TRPCError({ code: "NOT_FOUND", message: "Report not found." });
        if (report.communityId) {
          await assertCommunityPermission(db, report.communityId, ctx.user, "community.appeals.resolve");
        } else if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can resolve this appeal." });
        }
        await withServiceAccess(async () => await db
          .update(moderationAppeals)
          .set({ status: input.status, resolutionNote: input.note ?? null, resolvedBy: ctx.user.id, resolvedAt: new Date() })
          .where(eq(moderationAppeals.id, appeal.id)));
        return { ok: true };
      }),
    }),

    blocks: router({
      toggle: protectedProcedure.input(z.object({ userId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const existing = await db.select().from(userBlocks).where(and(eq(userBlocks.blockerId, ctx.user.id), eq(userBlocks.blockedId, input.userId))).limit(1);
        if (existing[0]) {
          await db.delete(userBlocks).where(eq(userBlocks.id, existing[0].id));
          return { blocked: false };
        }
        await db.insert(userBlocks).values({ blockerId: ctx.user.id, blockedId: input.userId });
        return { blocked: true };
      }),
      list: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        return db.select().from(userBlocks).where(eq(userBlocks.blockerId, ctx.user.id));
      }),
    }),

    notificationPrefs: router({
      get: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const rows = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, ctx.user.id)).limit(1);
        if (rows[0]) return rows[0];
        const [inserted] = await db.insert(notificationPrefs).values({ userId: ctx.user.id }).returning();
        return inserted;
      }),
      update: protectedProcedure.input(z.object({ mentions: z.boolean().optional(), replies: z.boolean().optional(), dms: z.boolean().optional(), quietHoursStart: z.string().optional(), quietHoursEnd: z.string().optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await db.insert(notificationPrefs).values({ userId: ctx.user.id, mentions: input.mentions ?? true, replies: input.replies ?? true, dms: input.dms ?? true, quietHoursStart: input.quietHoursStart ?? null, quietHoursEnd: input.quietHoursEnd ?? null }).onConflictDoUpdate({ target: notificationPrefs.userId, set: { mentions: input.mentions, replies: input.replies, dms: input.dms, quietHoursStart: input.quietHoursStart ?? null, quietHoursEnd: input.quietHoursEnd ?? null } });
        return { ok: true };
      }),
    }),

    profiles: router({
      list: publicProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        return listCommonsDirectory(db, ctx.user?.id ?? null, { limit: 100 });
      }),
      get: publicProcedure.input(z.object({ userId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        const viewerId = ctx.user?.id ?? null;
        const rows = await commonsDirectorySelect(db).where(eq(commonsProfiles.userId, input.userId)).limit(1);
        const row = rows[0];
        if (!row) return null;
        // A private profile answers like a missing row for everyone else.
        if (!isCommonsProfileVisible({ userId: row.profile.userId, isPrivate: row.isPrivate }, viewerId)) return null;
        return publicCommonsProfile(row.profile, viewerId);
      }),
      upsert: protectedProcedure.input(z.object({ username: z.string().trim().min(1).max(40), bio: z.string().max(1000).optional(), skills: z.string().max(500).optional(), presence: z.enum(["online", "away", "busy", "dnd", "invisible"]).optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const existing = await db.select().from(commonsProfiles).where(eq(commonsProfiles.userId, ctx.user.id)).limit(1);
        if (existing[0]) {
          await db.update(commonsProfiles).set({ username: input.username, bio: input.bio ?? null, skills: input.skills ?? null, presence: input.presence ?? existing[0].presence, updatedAt: new Date() }).where(eq(commonsProfiles.userId, ctx.user.id));
        } else {
          await withServiceAccess(async () => await db.insert(commonsProfiles).values({ userId: ctx.user.id, username: input.username, bio: input.bio ?? null, skills: input.skills ?? null, presence: input.presence ?? "online" }));
        }
        return { ok: true };
      }),
    }),

    search: publicProcedure.input(z.object({ q: z.string().trim().min(1).max(100) })).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const term = `%${input.q}%`;
      const memberCommunityIds = ctx.user ? await activeCommunityIds(db, ctx.user.id) : [];
      const communityFilter = ctx.user?.role === "admin"
        ? undefined
        : memberCommunityIds.length
          ? or(eq(commonsCommunities.visibility, "public"), inArray(commonsCommunities.id, memberCommunityIds))
          : eq(commonsCommunities.visibility, "public");
      const [channelsRes, messagesRes, communitiesRes] = await Promise.all([
        db.select().from(channels).where(and(eq(channels.visibility, "public"), ilike(channels.name, term))).limit(20),
        // Permission rule: only public channel messages and public communities are searchable.
        db
          .select({ id: messages.id, conversationId: messages.conversationId, authorId: messages.authorId, parentMessageId: messages.parentMessageId, content: messages.content, contentFormat: messages.contentFormat, messageType: messages.messageType, edited: messages.edited, deletedAt: messages.deletedAt, deliveryStatus: messages.deliveryStatus, idempotencyKey: messages.idempotencyKey, metadata: messages.metadata, createdAt: messages.createdAt, updatedAt: messages.updatedAt })
          .from(messages)
          .innerJoin(conversations, eq(messages.conversationId, conversations.id))
          .innerJoin(channels, eq(conversations.channelId, channels.id))
          .where(and(isNull(messages.deletedAt), eq(conversations.kind, "channel"), eq(channels.visibility, "public"), ilike(messages.content, term)))
          .limit(20),
        ctx.user?.role === "admin"
          ? withServiceAccess(async () => await db.select().from(commonsCommunities).where(ilike(commonsCommunities.name, term)).limit(20))
          : db.select().from(commonsCommunities).where(and(communityFilter, ilike(commonsCommunities.name, term))).limit(20),
      ]);
      return { channels: channelsRes, messages: messagesRes, communities: communitiesRes };
    }),

    typing: router({
      start: protectedProcedure.input(z.object({ conversationId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationWrite(db, input.conversationId, ctx.user.id, ctx.user.role);
        await db.insert(typingIndicators).values({ conversationId: input.conversationId, userId: ctx.user.id }).onConflictDoUpdate({ target: [typingIndicators.conversationId, typingIndicators.userId], set: { updatedAt: new Date() } });
        return { ok: true };
      }),
      stop: protectedProcedure.input(z.object({ conversationId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationWrite(db, input.conversationId, ctx.user.id, ctx.user.role);
        await db.delete(typingIndicators).where(and(eq(typingIndicators.conversationId, input.conversationId), eq(typingIndicators.userId, ctx.user.id)));
        return { ok: true };
      }),
      list: protectedProcedure.input(z.object({ conversationId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertConversationRead(db, input.conversationId, ctx.user.id, ctx.user.role);
        const cutoff = new Date(Date.now() - 5000);
        return withServiceAccess(async () => await db.select().from(typingIndicators).where(and(eq(typingIndicators.conversationId, input.conversationId), gte(typingIndicators.updatedAt, cutoff))));
      }),
    }),

    discover: publicProcedure.input(z.object({ category: z.enum(["all", "communities", "channels", "members", "discussions"]).default("all"), q: z.string().trim().max(100).optional(), limit: z.number().int().min(1).max(50).default(20), offset: z.number().int().min(0).default(0) }).optional()).query(async ({ ctx, input }) => {
      const db = await requireDb();
      const cat = input?.category ?? "all";
      const needle = input?.q?.trim();
      const limit = input?.limit ?? 20;
      const offset = input?.offset ?? 0;
      // Private and invite-only communities are visible only to active members
      // (and platform admins). Discovery must not reveal their metadata.
      const memberCommunityIds = ctx.user ? await activeCommunityIds(db, ctx.user.id) : [];
      const communityFilter = ctx.user?.role === "admin"
        ? undefined
        : memberCommunityIds.length
          ? or(eq(commonsCommunities.visibility, "public"), inArray(commonsCommunities.id, memberCommunityIds))
          : eq(commonsCommunities.visibility, "public");
      const communitiesRes = (cat === "all" || cat === "communities")
        ? (ctx.user?.role === "admin"
            ? await withServiceAccess(async () => await db.select().from(commonsCommunities).orderBy(desc(commonsCommunities.createdAt)).limit(limit).offset(offset))
            : await db.select().from(commonsCommunities).where(communityFilter).orderBy(desc(commonsCommunities.createdAt)).limit(limit).offset(offset))
        : [];
      const channelsRes = (cat === "all" || cat === "channels")
        ? await db.select().from(channels).where(eq(channels.visibility, "public")).orderBy(desc(channels.createdAt)).limit(limit).offset(offset)
        : [];
      const membersRes = (cat === "all" || cat === "members")
        ? await listCommonsDirectory(db, ctx.user?.id ?? null, { limit, offset })
        : [];
      const discussionsRes = (cat === "all" || cat === "discussions")
        ? await db.select().from(discussions).orderBy(desc(discussions.createdAt)).limit(limit).offset(offset)
        : [];
      const filter = (rows: any[]) => needle ? rows.filter((r) => JSON.stringify(r).toLowerCase().includes(needle.toLowerCase())) : rows;
      const reasonFor = (kind: string) => needle ? `Matches "${needle}"` : `Recent ${kind}`;
      return {
        communities: filter(communitiesRes).map((r: any) => ({ ...r, reason: reasonFor("community") })),
        channels: filter(channelsRes).map((r: any) => ({ ...r, reason: reasonFor("channel") })),
        members: filter(membersRes).map((r: any) => ({ ...r, reason: reasonFor("member") })),
        discussions: filter(discussionsRes).map((r: any) => ({ ...r, reason: reasonFor("discussion") })),
      };
    }),

    communities: router({
      list: publicProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const memberCommunityIds = ctx.user ? await activeCommunityIds(db, ctx.user.id) : [];
        const communityFilter = ctx.user?.role === "admin"
          ? undefined
          : memberCommunityIds.length
            ? or(eq(commonsCommunities.visibility, "public"), inArray(commonsCommunities.id, memberCommunityIds))
            : eq(commonsCommunities.visibility, "public");
        if (ctx.user?.role === "admin") {
          return withServiceAccess(async () => await db.select().from(commonsCommunities).orderBy(desc(commonsCommunities.createdAt)).limit(100));
        }
        return db.select().from(commonsCommunities).where(communityFilter!).orderBy(desc(commonsCommunities.createdAt)).limit(100);
      }),
      managed: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        if (ctx.user.role === "admin") return withServiceAccess(async () => await db.select().from(commonsCommunities).orderBy(desc(commonsCommunities.createdAt)).limit(100));
        const memberships = await db.select({ communityId: commonsCommunityMembers.communityId }).from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.userId, ctx.user.id), eq(commonsCommunityMembers.status, "active"), inArray(commonsCommunityMembers.role, ["owner", "admin"])));
        const ids = memberships.map((m) => m.communityId);
        if (ids.length === 0) return [];
        return db.select().from(commonsCommunities).where(inArray(commonsCommunities.id, ids)).orderBy(desc(commonsCommunities.createdAt)).limit(100);
      }),
      managedModeration: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        if (ctx.user.role === "admin") return withServiceAccess(async () => await db.select().from(commonsCommunities).orderBy(desc(commonsCommunities.createdAt)).limit(100));
        const memberships = await withServiceAccess(async () => await db.select({ communityId: commonsCommunityMembers.communityId }).from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.userId, ctx.user.id), eq(commonsCommunityMembers.status, "active"), inArray(commonsCommunityMembers.role, ["owner", "admin", "moderator"]))));
        const ids = memberships.map((m) => m.communityId);
        if (ids.length === 0) return [];
        return withServiceAccess(async () => await db.select().from(commonsCommunities).where(inArray(commonsCommunities.id, ids)).orderBy(desc(commonsCommunities.createdAt)).limit(100));
      }),
      /** Community home: identity, guidelines, announcements, channels, events, projects and resources. */
      home: publicProcedure.input(z.object({ communityId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await withServiceAccess(async () => await db.select().from(commonsCommunities).where(eq(commonsCommunities.id, input.communityId)).limit(1));
        const community = rows[0];
        if (!community) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
        let canView = community.visibility === "public" || ctx.user?.role === "admin";
        if (!canView && ctx.user) canView = await hasCommunityRole(db, community.id, ctx.user.id, ["owner", "admin", "moderator", "mentor", "contributor", "member", "guest"]);
        if (!canView) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to this community." });
        const [channelRows, eventRows, projectRows, resourceRows, memberRows] = await Promise.all([
          withServiceAccess(async () => await db.select().from(channels).where(eq(channels.communityId, community.id)).orderBy(asc(channels.name))),
          db.select().from(clubEvents).where(and(eq(clubEvents.communityId, community.id), eq(clubEvents.status, "scheduled"))).orderBy(asc(clubEvents.startsAt)).limit(20),
          db.select({ id: projects.id, title: projects.title, slug: projects.slug, summary: projects.summary, status: projects.status, repoUrl: projects.repoUrl }).from(projects).where(eq(projects.communityId, community.id)).orderBy(desc(projects.updatedAt)).limit(12),
          db.select().from(resources).where(or(eq(resources.communityId, community.id), eq(resources.pinned, true))).orderBy(desc(resources.pinned), desc(resources.popularity)).limit(8),
          withServiceAccess(async () => await db.select({ userId: commonsCommunityMembers.userId }).from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, community.id), eq(commonsCommunityMembers.status, "active")))),
        ]);
        const userId = ctx.user?.id;
        const visibleChannels = [] as typeof channelRows;
        for (const row of channelRows) {
          if (row.visibility === "public") { visibleChannels.push(row); continue; }
          const allowed = ctx.user?.role === "admin" || (ctx.user ? await canManageCommunity(db, community.id, ctx.user.id, ctx.user.role) : false) || (userId ? await isChannelMember(db, row.id, userId) : false);
          if (allowed) visibleChannels.push(row);
        }
        const canManage = ctx.user ? await canManageCommunity(db, community.id, ctx.user.id, ctx.user.role) : false;
        const announcements = parseAnnouncements(community.announcements);
        return {
          community: { ...community, announcements },
          channels: visibleChannels,
          events: eventRows,
          projects: projectRows,
          resources: resourceRows,
          memberCount: memberRows.length,
          members: canManage ? memberRows.slice(0, 20) : [],
          canManage,
        };
      }),
      updateHome: protectedProcedure.input(z.object({
        communityId: z.number().int(),
        guidelines: z.string().max(5000).optional(),
        announcements: z.array(z.object({ title: z.string().trim().min(1).max(160), body: z.string().trim().min(1).max(2000) })).max(20).optional(),
      })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await assertCommunityPermission(db, input.communityId, ctx.user, "community.home.manage");
        const updates: Partial<typeof commonsCommunities.$inferInsert> = {};
        if (input.guidelines !== undefined) updates.guidelines = input.guidelines;
        if (input.announcements !== undefined) updates.announcements = JSON.stringify(input.announcements);
        if (Object.keys(updates).length === 0) return { ok: true };
        await withServiceAccess(async () => await db.update(commonsCommunities).set(updates).where(eq(commonsCommunities.id, input.communityId)));
        return { ok: true };
      }),
      create: protectedProcedure.input(z.object({ name: z.string().trim().min(1).max(120), slug: z.string().trim().min(1).max(80), description: z.string().max(500).optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [inserted] = await withServiceAccess(async () => await db.insert(commonsCommunities).values({ name: input.name, slug: input.slug, description: input.description ?? null }).returning());
        await db.insert(commonsCommunityMembers).values({ communityId: inserted.id, userId: ctx.user.id, role: "owner" });
        return { id: inserted.id };
      }),
      members: protectedProcedure.input(z.object({ communityId: z.number().int() })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        const allowed = await canManageCommunity(db, input.communityId, ctx.user.id, ctx.user.role);
        if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to view members." });
        return withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.communityId, input.communityId)));
      }),
      updateMemberRole: protectedProcedure.input(z.object({ communityId: z.number().int(), userId: z.number().int(), role: z.enum(["owner", "admin", "moderator", "mentor", "contributor", "member", "guest"]) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        return db.transaction(async (tx) => {
          // Lock the community row so concurrent role changes are serialised and
          // the final-owner check cannot be raced.
          const communityRows = await withServiceAccess(async () => await tx.select({ id: commonsCommunities.id }).from(commonsCommunities).where(eq(commonsCommunities.id, input.communityId)).for("update").limit(1));
          if (!communityRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
          const members = await withServiceAccess(async () => await tx.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.communityId, input.communityId)).for("update"));
          const actor = members.find((member) => member.userId === ctx.user.id);
          const platformAdmin = ctx.user.role === "admin";
          const actorIsManager = platformAdmin || (!!actor && actor.status === "active" && (actor.role === "owner" || actor.role === "admin"));
          if (!actorIsManager) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to manage roles." });
          const target = members.find((member) => member.userId === input.userId);
          if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Member not found." });
          // Ownership is the highest role. Only an owner (or a platform admin)
          // may grant it, revoke it, or change the role of an existing owner.
          const actorIsOwner = platformAdmin || (!!actor && actor.status === "active" && actor.role === "owner");
          if ((input.role === "owner" || target.role === "owner") && !actorIsOwner) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Only a community owner can change ownership." });
          }
          const activeOwners = members.filter((member) => member.role === "owner" && member.status === "active");
          if (target.role === "owner" && input.role !== "owner" && activeOwners.length <= 1) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "A community must keep at least one owner. Transfer ownership first." });
          }
          await withServiceAccess(async () => await tx.update(commonsCommunityMembers).set({ role: input.role }).where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, input.userId))));
          return { ok: true };
        });
      }),
      removeMember: protectedProcedure.input(z.object({ communityId: z.number().int(), userId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        return db.transaction(async (tx) => {
          const communityRows = await withServiceAccess(async () => await tx.select({ id: commonsCommunities.id }).from(commonsCommunities).where(eq(commonsCommunities.id, input.communityId)).for("update").limit(1));
          if (!communityRows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
          const members = await withServiceAccess(async () => await tx.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.communityId, input.communityId)).for("update"));
          const actor = members.find((member) => member.userId === ctx.user.id);
          const platformAdmin = ctx.user.role === "admin";
          const actorIsManager = platformAdmin || (!!actor && actor.status === "active" && (actor.role === "owner" || actor.role === "admin"));
          if (!actorIsManager) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to remove members." });
          const target = members.find((member) => member.userId === input.userId);
          if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Member not found." });
          if (target.role === "owner") {
            const actorIsOwner = platformAdmin || (!!actor && actor.status === "active" && actor.role === "owner");
            if (!actorIsOwner) throw new TRPCError({ code: "FORBIDDEN", message: "Only a community owner can remove an owner." });
            const activeOwners = members.filter((member) => member.role === "owner" && member.status === "active");
            if (activeOwners.length <= 1) throw new TRPCError({ code: "BAD_REQUEST", message: "A community must keep at least one owner. Transfer ownership first." });
          }
          await withServiceAccess(async () => await tx.delete(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, input.userId))));
          return { ok: true };
        });
      }),
      requestJoin: protectedProcedure.input(z.object({ communityId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const community = await withServiceAccess(async () => await db.select().from(commonsCommunities).where(eq(commonsCommunities.id, input.communityId)).limit(1));
        if (!community[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Community not found." });
        const existing = await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, ctx.user.id))).limit(1);
        if (existing[0]) return { ok: true, status: existing[0].status };
        const status = community[0].visibility === "public" ? "active" : "pending";
        await db.insert(commonsCommunityMembers).values({ communityId: input.communityId, userId: ctx.user.id, role: "member", status, requestedAt: new Date(), joinedAt: new Date() });
        return { ok: true, status };
      }),
      approveMember: protectedProcedure.input(z.object({ communityId: z.number().int(), userId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const allowed = await canManageCommunity(db, input.communityId, ctx.user.id, ctx.user.role);
        if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to approve members." });
        await db.update(commonsCommunityMembers).set({ status: "active", approvedAt: new Date(), approvedBy: ctx.user.id }).where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, input.userId)));
        return { ok: true };
      }),
      rejectMember: protectedProcedure.input(z.object({ communityId: z.number().int(), userId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const allowed = await canManageCommunity(db, input.communityId, ctx.user.id, ctx.user.role);
        if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to reject members." });
        await db.update(commonsCommunityMembers).set({ status: "rejected" }).where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, input.userId)));
        return { ok: true };
      }),
    }),

    discussions: router({
      list: publicProcedure.input(z.object({ limit: z.number().int().min(1).max(50).default(20) }).optional()).query(async ({ input }) => {
        const db = await requireDb();
        const limit = input?.limit ?? 20;
        const rows = await db.select().from(discussions).orderBy(desc(discussions.createdAt)).limit(limit);
        if (!rows.length) return [];
        // One batched read per table instead of three reads for every discussion.
        const discussionIds = rows.map((row) => row.id);
        const pollRows = await db.select().from(polls).where(inArray(polls.discussionId, discussionIds));
        const pollIds = pollRows.map((poll) => poll.id);
        const [optionRows, voteRows] = pollIds.length
          ? await Promise.all([
              db.select().from(pollOptions).where(inArray(pollOptions.pollId, pollIds)),
              withServiceAccess(async () => await db.select().from(pollVotes).where(inArray(pollVotes.pollId, pollIds))),
            ])
          : [[], []];
        const pollByDiscussion = new Map<number, (typeof pollRows)[number]>();
        for (const poll of pollRows) {
          if (!pollByDiscussion.has(poll.discussionId)) pollByDiscussion.set(poll.discussionId, poll);
        }
        const optionsByPoll = new Map<number, Array<(typeof optionRows)[number]>>();
        for (const option of optionRows) {
          const list = optionsByPoll.get(option.pollId) ?? [];
          list.push(option);
          optionsByPoll.set(option.pollId, list);
        }
        const votesByPoll = new Map<number, Array<(typeof voteRows)[number]>>();
        for (const vote of voteRows) {
          const list = votesByPoll.get(vote.pollId) ?? [];
          list.push(vote);
          votesByPoll.set(vote.pollId, list);
        }
        return rows.map((discussion) => {
          const poll = pollByDiscussion.get(discussion.id);
          if (!poll) return { ...discussion, poll: null };
          const opts = optionsByPoll.get(poll.id) ?? [];
          const votes = votesByPoll.get(poll.id) ?? [];
          return {
            ...discussion,
            poll: {
              id: poll.id,
              question: poll.question,
              options: opts.map((option) => ({ ...option, votes: votes.filter((vote) => vote.optionId === option.id).length })),
              totalVotes: votes.length,
            },
          };
        });
      }),
      create: protectedProcedure.input(z.object({ title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(4000), kind: z.enum(["question", "discussion", "poll", "collaboration"]).default("discussion"), conversationId: z.number().int().optional(), pollQuestion: z.string().trim().max(500).optional(), pollOptions: z.array(z.string().trim().min(1).max(200)).max(10).optional() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [inserted] = await db.insert(discussions).values({ authorId: ctx.user.id, title: input.title, body: input.body, kind: input.kind, conversationId: input.conversationId ?? null }).returning();
        if (input.kind === "poll" && input.pollQuestion && input.pollOptions && input.pollOptions.length >= 2) {
          const [poll] = await db.insert(polls).values({ discussionId: inserted.id, question: input.pollQuestion }).returning();
          await db.insert(pollOptions).values(input.pollOptions.map((label) => ({ pollId: poll.id, label })));
        }
        return { id: inserted.id };
      }),
      vote: protectedProcedure.input(z.object({ pollId: z.number().int(), optionId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const opt = await db.select().from(pollOptions).where(eq(pollOptions.id, input.optionId)).limit(1);
        if (!opt[0] || opt[0].pollId !== input.pollId) throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid option." });
        // Replace existing vote for this user on this poll.
        await db.delete(pollVotes).where(and(eq(pollVotes.pollId, input.pollId), eq(pollVotes.userId, ctx.user.id)));
        await db.insert(pollVotes).values({ pollId: input.pollId, optionId: input.optionId, userId: ctx.user.id });
        return { ok: true };
      }),
      acceptAnswer: protectedProcedure.input(z.object({ discussionId: z.number().int(), messageId: z.number().int() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const d = await db.select().from(discussions).where(eq(discussions.id, input.discussionId)).limit(1);
        if (!d[0]) throw new TRPCError({ code: "NOT_FOUND" });
        if (d[0].authorId !== ctx.user.id && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        await db.update(discussions).set({ acceptedAnswerId: input.messageId }).where(eq(discussions.id, input.discussionId));
        return { ok: true };
      }),
    }),
  }),

  ai: router({
    status: publicProcedure.query(() => ({
      configured: isNvidiaConfigured(),
      model: process.env.NVIDIA_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b",
      maxGenerationTokens: MAX_GENERATION_TOKENS,
    })),
    chat: protectedProcedure
      .input(z.object({ messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) })).min(1).max(20) }))
      .mutation(async ({ ctx, input }) => {
        await enforceAiLimits(ctx.user.id, ctx.res);
        const cleaned = input.messages.map((m) => ({ ...m, content: sanitizeInput(m.content) }));
        if (cleaned.some((m) => containsInjection(m.content))) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Request blocked by safety filter." });
        }
        const llmMessages = [
          { role: "system" as const, content: AI_SYSTEM_PROMPT },
          ...cleaned.map((m) => ({
            role: m.role as "user" | "assistant",
            content: m.role === "user" ? `<user>${m.content}</user>` : m.content,
          })),
        ];
        try {
          const outcome = await runAssistant({
            label: "chat",
            messages: llmMessages,
            maxTokens: 4096,
            enableThinking: true,
            temperature: 0.3,
          });
          recordTokenUsage(ctx.user.id, outcome.usage.totalTokens);
          return {
            content: outcome.content,
            model: outcome.model,
            fallback: outcome.fallbackUsed,
            truncated: outcome.truncated,
            usage: outcome.usage,
          };
        } catch (error) {
          throw toTrpcAiError(error);
        }
      }),

    /** Free-form code review, kept for callers without a stored problem. */
    codeHelp: protectedProcedure
      .input(
        z.object({
          language: z.string().trim().min(1).max(40),
          code: z.string().min(1).max(50000),
          context: z.string().trim().max(1000).optional(),
          mode: z.enum(CODE_HELP_MODES).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        await enforceAiLimits(ctx.user.id, ctx.res);
        try {
          const outcome = await generateCodeHelp({
            mode: input.mode ?? "explain",
            language: input.language,
            code: input.code,
            problem: null,
            evidence: input.context
              ? { verdict: "unknown", passed: 0, total: 0, summary: sanitizeInput(input.context) }
              : null,
          });
          recordTokenUsage(ctx.user.id, outcome.usage.totalTokens);
          return {
            content: outcome.content,
            model: outcome.model,
            fallback: outcome.fallbackUsed,
            truncated: outcome.truncated,
          };
        } catch (error) {
          throw toTrpcAiError(error);
        }
      }),
  }),

  /**
   * Engineering council, admin only. One question goes to several model seats
   * in parallel, and each seat reports its own answer. A council answer is
   * advice for a human approver, who stays the approver of record.
   */
  council: router({
    status: adminProcedure.query(() => ({
      seats: COUNCIL_SEATS,
      defaultSeats: councilSeatCount(),
      fallbackModel: councilFallbackModel(),
      nvidiaConfigured: isNvidiaConfigured(),
      groqConfigured: isGroqConfigured(),
    })),

    review: adminProcedure
      .input(
        z.object({
          question: z.string().trim().min(3).max(4000),
          /** Optional code or notes the seats should read with the question. */
          context: z.string().max(20000).optional(),
          seats: z.number().int().min(1).max(COUNCIL_SEATS.length).optional(),
        }),
      )
      .mutation(async ({ input }) => {
        const question = sanitizeInput(input.question);
        if (containsInjection(question)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Request blocked by safety filter." });
        }
        const context = input.context ? sanitizeInput(input.context) : "";
        const content = context ? `${question}\n\n<context>\n${context}\n</context>` : question;

        const outcome = await runCouncil({
          messages: [{ role: "user", content }],
          seats: input.seats,
          maxTokens: 2048,
          temperature: 0.3,
        });

        if (!outcome.ok) {
          throw new TRPCError({
            code: "SERVICE_UNAVAILABLE",
            message: "No council seat answered. Try again later.",
          });
        }
        return outcome;
      }),
  }),

  voice: router({
    status: publicProcedure.query(() => ({ configured: Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET) })),
    /**
     * Batch 1, item 6: room authorization. A room name that names a
     * conversation or a channel may only be joined by a member of that
     * conversation or channel. An arbitrary (ad-hoc) room name is open to
     * any authenticated user, because the live screen creates rooms by name;
     * the name itself is the shared secret for those rooms. The token's room
     * grant is always the name the server decided on, never the raw input.
     */
    token: protectedProcedure
      .input(z.object({ room: z.string().trim().min(1).max(80), passcode: z.string().trim().max(64).optional() }))
      .mutation(async ({ ctx, input }) => {
        if (!process.env.LIVEKIT_URL || !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "LiveKit is not configured. Set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET." });
        }
        let roomName = input.room;
        // Enforce passcode protection for persisted live rooms.
        const db0 = await requireDb();
        const persisted = (await db0.select().from(liveRooms).where(eq(liveRooms.roomId, roomName)).limit(1))[0]
          ?? (await db0.select().from(liveRooms).where(eq(liveRooms.name, roomName)).limit(1))[0];
        if (persisted) {
          if (persisted.visibility === "private") {
            const hash = persisted.passcodeHash;
            if (!hash || !input.passcode) throw new TRPCError({ code: "FORBIDDEN", message: "This room requires a passcode." });
            // verify via scrypt
            const [salt, h] = hash.split(":");
            const { scryptSync, timingSafeEqual } = await import("node:crypto");
            let ok = false;
            try { ok = timingSafeEqual(Buffer.from(h, "hex"), scryptSync(input.passcode, salt, 64)); } catch { ok = false; }
            if (!ok) throw new TRPCError({ code: "FORBIDDEN", message: "The passcode is incorrect." });
          }
          roomName = persisted.roomId;
          // Use the canonical roomId for the token.
          // (fall through; roomName will be replaced below)
        }
        // One clear model: a room name that names a conversation or a channel
        // may only be minted by a member of that entity. Any other name is an
        // open room (shared secret by name) and is available to any user.
        const convMatch = roomName.match(/^conv(?:ersation)?[-:](\d+)$/i);
        const chanMatch = roomName.match(/^channel[-:](\d+)$/i);
        if (convMatch) {
          const id = Number(convMatch[1]);
          const db = await requireDb();
          // The conversation must exist and must be a direct or group thread.
          // A channel conversation is only reachable through a channel- room.
          const conv = await db.select({ id: conversations.id, kind: conversations.kind }).from(conversations).where(eq(conversations.id, id)).limit(1);
          if (!conv[0] || conv[0].kind === "channel") throw new TRPCError({ code: "FORBIDDEN", message: "You are not a member of this conversation." });
          const member = await db
            .select({ id: conversationMembers.id })
            .from(conversationMembers)
            .where(and(eq(conversationMembers.conversationId, id), eq(conversationMembers.userId, ctx.user.id)))
            .limit(1);
          if (member.length === 0) throw new TRPCError({ code: "FORBIDDEN", message: "You are not a member of this conversation." });
        } else if (chanMatch) {
          const id = Number(chanMatch[1]);
          const db = await requireDb();
          // The channel must exist before any membership check, so a deleted
          // channel with a stale membership row cannot mint a token.
          const ch = await db.select({ id: channels.id }).from(channels).where(eq(channels.id, id)).limit(1);
          if (!ch[0]) throw new TRPCError({ code: "FORBIDDEN", message: "You are not a member of this channel." });
          const member = await db
            .select({ id: channelMembers.id })
            .from(channelMembers)
            .where(and(eq(channelMembers.channelId, id), eq(channelMembers.userId, ctx.user.id)))
            .limit(1);
          if (member.length === 0) throw new TRPCError({ code: "FORBIDDEN", message: "You are not a member of this channel." });
        }
        // Lazy import to avoid hard dependency when unused.
        const { AccessToken } = await import("livekit-server-sdk");
        const at = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
          identity: String(ctx.user.id),
          name: ctx.user.name ?? `user-${ctx.user.id}`,
          ttl: "1h",
        });
        at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true });
        const token = await at.toJwt();
        return { token, url: process.env.LIVEKIT_URL, room: roomName };
      }),

    // Aliases for passcode-protected live rooms (delegated to liveRoomsRouter).
    create: protectedProcedure
      .input(z.object({ name: z.string().trim().min(1).max(80), visibility: z.enum(["public", "private"]).default("public"), passcode: z.string().trim().min(4).max(64).optional() }))
      .mutation(({ ctx, input }) => liveRoomsRouter.createCaller(ctx as any).create(input as any)),
    createRoom: protectedProcedure
      .input(z.object({ name: z.string().trim().min(1).max(80), visibility: z.enum(["public", "private"]).default("public"), passcode: z.string().trim().min(4).max(64).optional() }))
      .mutation(({ ctx, input }) => liveRoomsRouter.createCaller(ctx as any).create(input as any)),
    join: protectedProcedure
      .input(z.object({ roomId: z.string().trim().min(1).max(32), passcode: z.string().trim().max(64).optional() }))
      .mutation(({ ctx, input }) => liveRoomsRouter.createCaller(ctx as any).join(input as any)),
    joinRoom: protectedProcedure
      .input(z.object({ roomId: z.string().trim().min(1).max(32), passcode: z.string().trim().max(64).optional() }))
      .mutation(({ ctx, input }) => liveRoomsRouter.createCaller(ctx as any).join(input as any)),
    get: protectedProcedure
      .input(z.object({ roomId: z.string().trim().min(1).max(32) }))
      .query(({ ctx, input }) => liveRoomsRouter.createCaller(ctx as any).get(input as any)),
    list: publicProcedure.query(({ ctx }) => liveRoomsRouter.createCaller(ctx as any).list()),
    listPublic: publicProcedure.query(({ ctx }) => liveRoomsRouter.createCaller(ctx as any).listPublic()),
  }),

  releases: router({
    list: publicProcedure.query(async () => {
      const db = await requireDb();
      return db.select().from(releases).orderBy(desc(releases.releasedAt));
    }),
  }),

  bots: router({
    create: protectedProcedure
      .input(z.object({ name: z.string().trim().min(2).max(80) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        // only admins can create bots
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can create bots." });
        const { createBot } = await import("./bots");
        const result = await createBot({ name: input.name, createdBy: ctx.user.id });
        return result;
      }),

    disable: protectedProcedure
      .input(z.object({ botId: z.number().int(), reason: z.string().trim().max(240).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can disable bots." });
        const { disableBot } = await import("./bots");
        await disableBot(input.botId, input.reason ?? "disabled by admin");
        return { ok: true };
      }),

    update: protectedProcedure
      .input(z.object({ botId: z.number().int(), name: z.string().trim().min(2).max(80).optional(), enabled: z.boolean().optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can update bots." });
        const { updateBot } = await import("./bots");
        await updateBot(input.botId, { name: input.name, enabled: input.enabled });
        return { ok: true };
      }),

    grantScope: protectedProcedure
      .input(z.object({ botId: z.number().int(), communityId: z.number().int(), scope: z.string().trim().min(3).max(40) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const { grantScope } = await import("./bots");
        const result = await grantScope({ botId: input.botId, communityId: input.communityId, scope: input.scope, grantedBy: ctx.user.id });
        if (!result.ok) throw new TRPCError({ code: "FORBIDDEN", message: result.reason ?? "Could not grant scope." });
        return { ok: true };
      }),

    revokeScope: protectedProcedure
      .input(z.object({ botId: z.number().int(), communityId: z.number().int(), scope: z.string().trim().min(3).max(40) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const { revokeScope } = await import("./bots");
        const result = await revokeScope({ botId: input.botId, communityId: input.communityId, scope: input.scope, revokedBy: ctx.user.id });
        if (!result.ok) throw new TRPCError({ code: "FORBIDDEN", message: result.reason ?? "Could not revoke scope." });
        return { ok: true };
      }),

    listAuditLog: protectedProcedure
      .input(z.object({ botId: z.number().int(), communityId: z.number().int().optional(), limit: z.number().int().min(1).max(200).default(50) }))
      .query(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") {
          if (!input.communityId) throw new TRPCError({ code: "FORBIDDEN", message: "Only an administrator can view the full bot audit log." });
          const { canManageCommunity } = await import("./bots");
          if (!(await canManageCommunity(ctx.user.id, input.communityId))) throw new TRPCError({ code: "FORBIDDEN", message: "Only community owners or admins can view this audit log." });
        }
        const db = await requireDb();
        const { listAuditLog } = await import("./bots");
        return listAuditLog(input.botId, input.communityId, input.limit);
      }),

    // Bot-authenticated: list pending events (bots with receive_webhook or mod scope)
    pendingEvents: botProcedure
      .input(z.object({ limit: z.number().int().min(1).max(100).default(50) }).optional())
      .query(async ({ ctx, input }) => {
        const { listPendingEvents } = await import("./bots");
        return listPendingEvents(input?.limit ?? 50);
      }),

    // Bot-authenticated: mark event processed
    markEvent: botProcedure
      .input(z.object({ id: z.number().int(), status: z.enum(["processing", "done", "deferred", "failed"]) }))
      .mutation(async ({ ctx, input }) => {
        const { markEvent } = await import("./bots");
        await markEvent(input.id, input.status);
        return { ok: true };
      }),

    // Admin: run the event worker over pending events
    runEventWorker: protectedProcedure
      .input(z.object({ limit: z.number().int().min(1).max(200).default(50) }).optional())
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        const { processPendingEvents } = await import("./bots");
        return processPendingEvents(input?.limit ?? 50);
      }),

    // Bot-authenticated: classify spam via Freebuff and decide action (does not delete; caller acts)
    classifySpam: botProcedure
      .input(z.object({
        communityId: z.number().int(),
        channelId: z.number().int(),
        messageId: z.number().int(),
        text: z.string().max(4000),
        thresholds: z.record(z.string(), z.number()).default({ spam: 0.8, abuse: 0.7 }),
        mapping: z.record(z.string(), z.enum(["delete", "report"])).default({ spam: "delete", abuse: "report" }),
      }))
      .mutation(async ({ ctx, input }) => {
        const botCtx = ctx.bot!;
        if (!botCtx.scopes.has(input.communityId)) throw new TRPCError({ code: "FORBIDDEN", message: "Bot not bound to this community." });
        const hasMod = botCtx.scopes.get(input.communityId)?.has("mod.delete_message") || botCtx.scopes.get(input.communityId)?.has("mod.read_reports");
        if (!hasMod) throw new TRPCError({ code: "FORBIDDEN", message: "Missing moderation scope." });
        const { classifySpam } = await import("./bots");
        return classifySpam({
          botId: botCtx.botId,
          communityId: input.communityId,
          channelId: input.channelId,
          messageId: input.messageId,
          text: input.text,
          thresholds: input.thresholds,
          mapping: input.mapping,
        });
      }),
  }),

  // Integration Hub: Freebuff <-> Nemotron coordination events.
  integration: router({
    requestAi: protectedProcedure
      .input(z.object({ kind: z.enum(["answer", "summarize", "classify", "moderate", "report"]), payload: z.record(z.string(), z.unknown()), idempotencyKey: z.string().min(8).max(64) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const existing = await db.select().from(integrationEvents).where(eq(integrationEvents.idempotencyKey, input.idempotencyKey)).limit(1);
        if (existing[0]) return { id: existing[0].id, status: existing[0].status };
        const [inserted] = await db.insert(integrationEvents).values({ direction: "freebuff_to_ai", kind: input.kind, idempotencyKey: input.idempotencyKey, payload: input.payload, status: "pending" }).returning();
        return { id: inserted.id, status: "pending" };
      }),
    aiAction: actorProcedure
      .input(z.object({ kind: z.enum(["reminder", "task", "notify", "announcement", "moderation_review"]), payload: z.record(z.string(), z.unknown()), idempotencyKey: z.string().min(8).max(64), requiresApproval: z.boolean().default(true) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        // AI-suggested actions require human approval for sensitive kinds.
        const sensitive = ["announcement", "moderation_review"].includes(input.kind);
        if (sensitive && !input.requiresApproval) throw new TRPCError({ code: "BAD_REQUEST", message: "Sensitive action requires approval." });
        const existing = await db.select().from(integrationEvents).where(eq(integrationEvents.idempotencyKey, input.idempotencyKey)).limit(1);
        if (existing[0]) return { id: existing[0].id, status: existing[0].status };
        const [inserted] = await db.insert(integrationEvents).values({ direction: "ai_to_freebuff", kind: input.kind, idempotencyKey: input.idempotencyKey, payload: input.payload, status: input.requiresApproval ? "pending" : "done" }).returning();
        return { id: inserted.id, status: inserted.status };
      }),
    listPending: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      const db = await requireDb();
      return db.select().from(integrationEvents).where(eq(integrationEvents.status, "pending")).orderBy(desc(integrationEvents.createdAt)).limit(50);
    }),
  }),

  // AI feedback collection.
  aiFeedback: router({
    submit: protectedProcedure
      .input(z.object({ rating: z.enum(["helpful", "unhelpful"]), category: z.enum(["incorrect", "unclear", "code_wrong", "leak", "other"]).optional(), correction: z.string().max(4000).optional(), messageId: z.number().int().optional(), submissionId: z.number().int().optional(), model: z.string().max(120).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        // Privacy filter: never store raw secrets in corrections.
        const { redactSecrets } = await import("./aiSecurity");
        const safeCorrection = input.correction ? redactSecrets(input.correction).slice(0, 4000) : null;
        const [inserted] = await db.insert(aiFeedback).values({ userId: ctx.user.id, messageId: input.messageId ?? null, submissionId: input.submissionId ?? null, rating: input.rating, category: input.category ?? null, correction: safeCorrection, model: input.model ?? null }).returning();
        return { id: inserted.id };
      }),
    list: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      const db = await requireDb();
      return db.select().from(aiFeedback).orderBy(desc(aiFeedback.createdAt)).limit(100);
    }),
  }),

  // Knowledge base.
  knowledge: router({
    add: protectedProcedure
      .input(z.object({ title: z.string().min(3).max(240), content: z.string().min(10).max(20000), source: z.string().max(240).optional(), verified: z.boolean().default(false) }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin" && input.verified) throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can mark verified." });
        const db = await requireDb();
        const { redactSecrets } = await import("./aiSecurity");
        const { embedWithModel } = await import("./embeddings");
        const content = redactSecrets(input.content);
        const { embedding, model: embeddingModel } = await embedWithModel(input.title + " " + content, "passage");
        const [inserted] = await db.insert(knowledgeDocuments).values({ title: input.title, content, source: input.source ?? null, verified: input.verified, createdBy: ctx.user.id, embedding, embeddingModel }).returning();
        return { id: inserted.id };
      }),
    search: protectedProcedure
      .input(z.object({ query: z.string().min(1).max(200), limit: z.number().int().min(1).max(50).default(10) }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        // Embedding retrieval in app code (jsonb vectors, no pgvector yet).
        const { embedWithModel, rankByEmbedding } = await import("./embeddings");
        const rows = await db.select().from(knowledgeDocuments).where(eq(knowledgeDocuments.verified, true)).limit(200);
        // Compute and persist embeddings for verified docs that lack them.
        // The stored model name follows the call that actually ran, so a local
        // fallback is recorded as local-hash-v1, never as an NVIDIA model.
        const missing = rows.filter((r) => !Array.isArray(r.embedding) || (r.embedding as number[]).length === 0);
        if (missing.length > 0) {
          await Promise.all(
            missing.map(async (r) => {
              const { embedding, model } = await embedWithModel(r.title + " " + r.content, "passage");
              await db.update(knowledgeDocuments).set({ embedding, embeddingModel: model }).where(eq(knowledgeDocuments.id, r.id));
              r.embedding = embedding;
              r.embeddingModel = model;
            }),
          );
        }
        return await rankByEmbedding(input.query, rows as any, input.limit);
      }),
    list: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      const db = await requireDb();
      return db.select().from(knowledgeDocuments).orderBy(desc(knowledgeDocuments.createdAt)).limit(100);
    }),
  }),

  // AI security incidents admin.
  aiSecurity: router({
    listIncidents: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      const db = await requireDb();
      return db.select().from(aiSecurityIncidents).orderBy(desc(aiSecurityIncidents.createdAt)).limit(100);
    }),
    recordIncident: protectedProcedure
      .input(z.object({ kind: z.enum(["injection", "secret_leak", "policy_violation", "tool_abuse", "other"]), severity: z.enum(["low", "medium", "high", "critical"]).default("medium"), detail: z.string().min(3).max(2000), blocked: z.boolean().default(true) }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        const db = await requireDb();
        const [inserted] = await db.insert(aiSecurityIncidents).values({ kind: input.kind, severity: input.severity, actorId: ctx.user.id, detail: input.detail, blocked: input.blocked }).returning();
        return { id: inserted.id };
      }),
  }),

  // Model versions / evals admin.
  modelVersions: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      const db = await requireDb();
      return db.select().from(modelVersions).orderBy(desc(modelVersions.createdAt)).limit(50);
    }),
    register: protectedProcedure
      .input(z.object({ name: z.string().min(1).max(120), provider: z.string().min(1).max(80), config: z.record(z.string(), z.unknown()), active: z.boolean().default(false) }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        const db = await requireDb();
        const [inserted] = await db.insert(modelVersions).values({ name: input.name, provider: input.provider, config: input.config, active: input.active }).returning();
        return { id: inserted.id };
      }),
  }),

  courses: coursesRouter,
  study: studyRouter,
  kahoot: kahootRouter,
  attachments: attachmentsRouter,
  developer: developerRouter,
  discord: discordRouter,
  slack: slackRouter,
  services: servicesRouter,
  liveRooms: liveRoomsRouter,
  liveRoom: liveRoomsRouter,
  liveRoomsRouter: liveRoomsRouter,
  rooms: liveRoomsRouter,
  live: liveRoomsRouter,
  voiceRooms: liveRoomsRouter,

  evaluation: router({
    run: protectedProcedure
      .input(z.object({ suite: z.string().min(1).max(80).default("basic"), modelVersionId: z.number().int().optional() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        const { runEvaluationSuite } = await import("./evaluation");
        const result = await runEvaluationSuite(input.suite, input.modelVersionId);
        const db = await requireDb();
        const [inserted] = await db.insert(evalRuns).values({ modelVersionId: input.modelVersionId ?? null, suite: input.suite, metrics: result, passed: (result as { passed?: number; total?: number }).passed === (result as { total?: number }).total && ((result as { total?: number }).total ?? 0) > 0 }).returning();
        return { id: inserted.id, ...(result as { suite: string; configured: boolean; total: number; passed: number; results: unknown[] }) };
      }),
    list: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      const db = await requireDb();
      return db.select().from(evalRuns).orderBy(desc(evalRuns.createdAt)).limit(50);
    }),
  }),

  workspaces: router({
    list: adminProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      return db.select().from(workspaces).orderBy(desc(workspaces.createdAt));
    }),

    create: adminProcedure
      .input(z.object({ name: z.string().min(1).max(120), slug: z.string().min(1).max(80), description: z.string().optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [row] = await db
          .insert(workspaces)
          .values({ name: input.name, slug: input.slug, description: input.description ?? null, ownerId: ctx.user.id, createdBy: ctx.user.id })
          .returning();
        return row;
      }),
  }),
  xp: router({
    adjust: adminProcedure
      .input(z.object({
        userId: z.number().int(),
        amount: z.number().int(),
        reason: z.string().trim().min(3).max(500),
        idempotencyKey: z.string().trim().min(8).max(128).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const key = input.idempotencyKey ?? `admin_adjust:${ctx.user.id}:${Date.now()}`;
        const { awardXp } = await import("./rewards");
        const result = await awardXp({
          userId: input.userId,
          activityType: "admin_adjustment",
          activityRef: String(input.userId),
          amount: input.amount,
          category: "adjustment",
          idempotencyKey: key,
          skipSideEffects: true,
          metadata: { reason: input.reason, actorUserId: ctx.user.id },
        });
        return { ...result, reason: input.reason };
      }),

    ledger: adminProcedure
      .input(z.object({ userId: z.number().int(), limit: z.number().int().min(1).max(200).default(50) }))
      .query(async ({ input }) => {
        const db = await requireDb();
        return db.select().from(xpLedger).where(eq(xpLedger.userId, input.userId)).orderBy(desc(xpLedger.createdAt)).limit(input.limit);
      }),
  }),

  progression: router({
    achievements: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      return db.select().from(memberAchievements).where(eq(memberAchievements.userId, ctx.user.id)).orderBy(desc(memberAchievements.unlockedAt));
    }),

    streak: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db.select().from(memberStreaks).where(eq(memberStreaks.userId, ctx.user.id)).limit(1);
      return rows[0] ?? { userId: ctx.user.id, currentStreak: 0, longestStreak: 0, lastQualifiedDate: null, timezone: "UTC", updatedAt: new Date() };
    }),

    setTimezone: protectedProcedure
      .input(z.object({ timezone: z.string().min(1).max(64) }))
      .mutation(async ({ ctx, input }) => {
        const { setStreakTimezone } = await import("./streaks");
        const tz = await setStreakTimezone(ctx.user.id, input.timezone);
        return { timezone: tz };
      }),

    streakCalendar: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      const rows = await db.select({ day: streakDays.day }).from(streakDays).where(eq(streakDays.userId, ctx.user.id));
      return rows.map((r) => r.day.toISOString().slice(0, 10));
    }),

    xpHistory: protectedProcedure
      .input(z.object({ limit: z.number().int().min(1).max(200).default(50) }).optional())
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const rows = await db
          .select()
          .from(xpLedger)
          .where(eq(xpLedger.userId, ctx.user.id))
          .orderBy(desc(xpLedger.createdAt))
          .limit(input?.limit ?? 50);
        return rows;
      }),

    achievementDefinitions: publicProcedure.query(async () => {
      const { listAchievementDefinitions } = await import("./achievements");
      return listAchievementDefinitions();
    }),
  }),

  quests: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const { listQuestProgress } = await import("./quests");
      const streak = await (await import("./streaks")).getStreak(ctx.user.id);
      return listQuestProgress(ctx.user.id, new Date(), streak.timezone);
    }),
    claim: protectedProcedure
      .input(z.object({ questId: z.number().int(), periodKey: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        const { claimQuest } = await import("./quests");
        const streak = await (await import("./streaks")).getStreak(ctx.user.id);
        return claimQuest(ctx.user.id, input.questId, input.periodKey, new Date(), streak.timezone);
      }),
  }),

  seasons: router({
    list: publicProcedure.query(async () => {
      const { listSeasons } = await import("./seasons");
      return listSeasons();
    }),
    current: protectedProcedure.query(async () => {
      const { getActiveSeason } = await import("./seasons");
      return getActiveSeason(new Date());
    }),
    progress: protectedProcedure.query(async ({ ctx }) => {
      const { getActiveSeason, getSeasonalProgress } = await import("./seasons");
      const season = await getActiveSeason(new Date());
      if (!season) return { season: null, xp: 0 };
      const xp = await getSeasonalProgress(ctx.user.id, season.id);
      return { season, xp };
    }),
    leaderboard: publicProcedure
      .input(z.object({ seasonId: z.number().int(), limit: z.number().int().min(1).max(100).default(50) }))
      .query(async ({ input }) => {
        const { seasonalLeaderboard } = await import("./seasons");
        return seasonalLeaderboard(input.seasonId, input.limit);
      }),
  }),

  leaderboards: router({
    global: publicProcedure
      .input(z.object({ limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0) }).optional())
      .query(async ({ input }) => {
        const { globalLeaderboard } = await import("./leaderboards");
        return globalLeaderboard({ limit: input?.limit, offset: input?.offset });
      }),
    weekly: publicProcedure
      .input(z.object({ limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0) }).optional())
      .query(async ({ input }) => {
        const { weeklyLeaderboard } = await import("./leaderboards");
        return weeklyLeaderboard({ limit: input?.limit, offset: input?.offset });
      }),
  }),

  rewards: router({
    definitions: publicProcedure.query(async () => {
      const { COSMETIC_DEFS, DEFAULT_COSMETIC_KEYS } = await import("./cosmetics");
      return { defs: COSMETIC_DEFS, defaults: DEFAULT_COSMETIC_KEYS };
    }),
    list: protectedProcedure.query(async ({ ctx }) => {
      const { listUnlocks } = await import("./cosmetics");
      return listUnlocks(ctx.user.id);
    }),
    unlock: protectedProcedure
      .input(z.object({ rewardKey: z.string().min(1), rewardType: z.enum(["frame", "title", "showcase", "effect", "badge", "decoration"]).default("badge") }))
      .mutation(async ({ ctx, input }) => {
        const { unlockReward } = await import("./cosmetics");
        return unlockReward(ctx.user.id, input.rewardKey, input.rewardType);
      }),
    equip: protectedProcedure
      .input(z.object({ rewardKey: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        const { equipReward } = await import("./cosmetics");
        return equipReward(ctx.user.id, input.rewardKey);
      }),
    unequip: protectedProcedure
      .input(z.object({ rewardKey: z.string().min(1) }))
      .mutation(async ({ ctx, input }) => {
        const { unequipReward } = await import("./cosmetics");
        return unequipReward(ctx.user.id, input.rewardKey);
      }),
  }),

});

export type AppRouter = typeof appRouter;
