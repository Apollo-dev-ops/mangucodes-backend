import type { Express, Request, Response } from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import {
  channelMembers,
  channels,
  conversations,
  courseEnrollments,
  coursePaths,
  courses,
  discordBridges,
  githubConnections,
  githubOrgRequests,
  learningPaths,
  lessonProgress,
  lessons,
  messages,
  projects,
  users,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import { registerDiscordRoutes } from "../server/_core/discord";
import { encryptGithubSecret } from "../server/_core/github";
import type { TrpcContext } from "../server/_core/context";

let db: AdminDb;
const userIds: number[] = [];
const communityIds: number[] = [];
const channelIds: number[] = [];
const conversationIds: number[] = [];
const projectIds: number[] = [];
const courseIds: number[] = [];
const pathIds: number[] = [];
const lessonIds: number[] = [];
const orgRequestIds: number[] = [];

let memberId = 0;
let outsiderId = 0;
let adminId = 0;
let instructorId = 0;

const ctxFor = (id: number, role: "user" | "admin" = "user") =>
  ({
    user: {
      id,
      openId: `phase7-${id}`,
      email: `phase7-${id}@example.test`,
      name: `Phase7 ${id}`,
      loginMethod: "email/password",
      role,
      isBot: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  }) as TrpcContext;

async function makeUser(name: string, role: "user" | "admin" = "user") {
  const [user] = await db
    .insert(users)
    .values({ openId: `phase7-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role })
    .returning();
  userIds.push(user.id);
  return user.id;
}

function fakeResponse() {
  const response = {
    statusCode: 200,
    body: null as any,
    setHeader: vi.fn(),
    status: vi.fn(function (this: any, code: number) { response.statusCode = code; return response; }),
    json: vi.fn(function (this: any, body: any) { response.body = body; return response; }),
    send: vi.fn(function () { return response; }),
  };
  return response;
}

beforeAll(async () => {
  db = makeAdminDb().db;
  memberId = await makeUser("Member");
  outsiderId = await makeUser("Outsider");
  adminId = await makeUser("Admin", "admin");
  instructorId = await makeUser("Instructor");
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  if (!db) return;
  if (orgRequestIds.length) await db.delete(githubOrgRequests).where(inArray(githubOrgRequests.id, orgRequestIds));
  if (userIds.length) await db.delete(githubConnections).where(inArray(githubConnections.userId, userIds));
  if (lessonIds.length) await db.delete(lessonProgress).where(inArray(lessonProgress.lessonId, lessonIds));
  if (courseIds.length) await db.delete(courseEnrollments).where(inArray(courseEnrollments.courseId, courseIds));
  if (courseIds.length) await db.delete(coursePaths).where(inArray(coursePaths.courseId, courseIds));
  if (lessonIds.length) await db.delete(lessons).where(inArray(lessons.id, lessonIds));
  if (pathIds.length) await db.delete(learningPaths).where(inArray(learningPaths.id, pathIds));
  if (courseIds.length) await db.delete(courses).where(inArray(courses.id, courseIds));
  if (projectIds.length) await db.delete(projects).where(inArray(projects.id, projectIds));
  if (conversationIds.length) {
    await db.delete(messages).where(inArray(messages.conversationId, conversationIds));
    await db.delete(conversations).where(inArray(conversations.id, conversationIds));
  }
  if (channelIds.length) {
    await db.delete(discordBridges).where(inArray(discordBridges.channelId, channelIds));
    await db.delete(channelMembers).where(inArray(channelMembers.channelId, channelIds));
    await db.delete(channels).where(inArray(channels.id, channelIds));
  }
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("Phase 7 ecosystem: Discord inbound mirroring", () => {
  async function handler() {
    const handlers: Record<string, any> = {};
    const app = { get: () => app, post: (path: string, fn: any) => { handlers[path] = fn; return app; } };
    await registerDiscordRoutes(app as unknown as Express);
    return handlers["/api/discord/inbound"];
  }

  it("rejects a wrong secret and ignores bot messages, then mirrors once", async () => {
    vi.stubEnv("DISCORD_INBOUND_SECRET", "phase7-discord-secret");
    const [channel] = await db.insert(channels).values({ name: "Discord Mirror", slug: `phase7-discord-${Date.now()}`, visibility: "private" }).returning();
    channelIds.push(channel.id);
    await db.insert(channelMembers).values({ channelId: channel.id, userId: memberId });
    const [conv] = await db.insert(conversations).values({ kind: "channel", channelId: channel.id, title: "Discord Mirror" }).returning();
    conversationIds.push(conv.id);
    await db.insert(conversations).values({ kind: "direct", title: null }).returning().then(async ([extra]) => {
      conversationIds.push(extra.id);
    });
    const discordChannelId = String(770000000000000000 + Math.floor(Math.random() * 100000));
    await db.insert(discordBridges).values({ channelId: channel.id, discordChannelId, createdBy: memberId, enabled: true });

    const inbound = await handler();
    const requestFor = (secret: string, body: any) => ({ headers: { "x-discord-secret": secret }, body }) as unknown as Request;

    const wrong = fakeResponse();
    await inbound(requestFor("wrong", { channelId: discordChannelId, content: "hello" }), wrong as unknown as Response);
    expect(wrong.statusCode).toBe(401);

    const bot = fakeResponse();
    await inbound(requestFor("phase7-discord-secret", { channelId: discordChannelId, content: "bot", id: "1", author: { id: "U_BOT", bot: true } }), bot as unknown as Response);
    expect(bot.body.status).toBe("ignored");

    let before = await db.select().from(messages).where(eq(messages.conversationId, conv.id));
    expect(before.length).toBe(0);

    const payload = { channelId: discordChannelId, content: "hello from Discord", id: `M${Date.now()}`, author: { id: "U_MEMBER", username: "member" } };
    const good = fakeResponse();
    await inbound(requestFor("phase7-discord-secret", payload), good as unknown as Response);
    expect(good.statusCode).toBe(200);
    expect(good.body.status).toBe("processed");
    const after = await db.select().from(messages).where(eq(messages.conversationId, conv.id));
    expect(after.length).toBe(1);
    expect(after[0].content).toBe("[Discord] hello from Discord");
    expect(after[0].authorId).toBe(memberId);

    const duplicate = fakeResponse();
    await inbound(requestFor("phase7-discord-secret", payload), duplicate as unknown as Response);
    expect(duplicate.body.status).toBe("ignored");
    const afterDuplicate = await db.select().from(messages).where(eq(messages.conversationId, conv.id));
    expect(afterDuplicate.length).toBe(1);
  });

  it("refuses a private channel when the mapped author is not a member", async () => {
    vi.stubEnv("DISCORD_INBOUND_SECRET", "phase7-discord-secret");
    const [channel] = await db.insert(channels).values({ name: "Discord Private", slug: `phase7-discord-private-${Date.now()}`, visibility: "private" }).returning();
    channelIds.push(channel.id);
    const [conv] = await db.insert(conversations).values({ kind: "channel", channelId: channel.id, title: "Discord Private" }).returning();
    conversationIds.push(conv.id);
    const discordChannelId = String(880000000000000000 + Math.floor(Math.random() * 100000));
    await db.insert(discordBridges).values({ channelId: channel.id, discordChannelId, createdBy: outsiderId, enabled: true });

    const inbound = await handler();
    const res = fakeResponse();
    await inbound(
      { headers: { "x-discord-secret": "phase7-discord-secret" }, body: { channelId: discordChannelId, content: "sneak", id: `M${Date.now()}`, author: { id: "U_OUT", username: "outsider" } } } as unknown as Request,
      res as unknown as Response,
    );
    expect(res.statusCode).toBe(403);
    const rows = await db.select().from(messages).where(eq(messages.conversationId, conv.id));
    expect(rows.length).toBe(0);
  });
});

describe("Phase 7 ecosystem: GitHub activity, teams and organization requests", () => {
  const key = Buffer.alloc(32, 7).toString("base64");

  function stubGithubEnv() {
    vi.stubEnv("GITHUB_APP_CLIENT_ID", "client-id");
    vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "client-secret");
    vi.stubEnv("GITHUB_APP_SLUG", "mangucodes");
    vi.stubEnv("GITHUB_OAUTH_CALLBACK_URL", "https://example.test/api/github/callback");
    vi.stubEnv("GITHUB_TOKEN_ENCRYPTION_KEY", key);
  }

  async function connectGithub(userId: number) {
    stubGithubEnv();
    await db.insert(githubConnections).values({
      userId,
      githubUserId: `gh-${userId}-${Date.now()}`,
      login: `user-${userId}`,
      encryptedAccessToken: encryptGithubSecret("gho_test_token", Buffer.from(key, "base64")),
    });
  }

  it("returns commits, branches and repository data for a linked project and hides private projects", async () => {
    const [project] = await db.insert(projects).values({
      userId: memberId,
      title: "Phase7 Activity",
      slug: `phase7-activity-${Date.now()}`,
      summary: "Repository activity test project",
      githubRepoOwner: "mang-u-codes",
      githubRepoName: "demo-repo",
      githubRepoVisibility: "public",
    }).returning();
    projectIds.push(project.id);
    const [privateProject] = await db.insert(projects).values({
      userId: memberId,
      title: "Phase7 Private",
      slug: `phase7-private-${Date.now()}`,
      summary: "Private repository test project",
      githubRepoOwner: "mang-u-codes",
      githubRepoName: "private-repo",
      githubRepoVisibility: "private",
    }).returning();
    projectIds.push(privateProject.id);

    const fetchMock = vi.fn(async (url: string) => {
      const text = String(url);
      if (text.endsWith("/commits?per_page=10")) {
        return { ok: true, status: 200, json: async () => [{ sha: "abcdef1234567890", html_url: "https://github.com/x/y/commit/abcdef1", commit: { message: "Fix bug\n\nDetails", author: { name: "Dev", date: "2026-12-01T10:00:00Z" } }, author: { login: "dev" } }] };
      }
      if (text.endsWith("/branches?per_page=20")) {
        return { ok: true, status: 200, json: async () => [{ name: "main", protected: true, commit: { sha: "abcdef1234567890" } }, { name: "feature", protected: false, commit: { sha: "1234567890abcdef" } }] };
      }
      return { ok: true, status: 200, json: async () => ({ full_name: "mang-u-codes/demo-repo", description: "Demo", default_branch: "main", visibility: "public", stargazers_count: 5, open_issues_count: 2, pushed_at: "2026-12-01T10:00:00Z", html_url: "https://github.com/mang-u-codes/demo-repo" }) };
    });
    vi.stubGlobal("fetch", fetchMock as any);

    const caller = appRouter.createCaller(ctxFor(memberId));
    const activity = await caller.github.repoActivity({ projectId: project.id });
    expect(activity.repository.fullName).toBe("mang-u-codes/demo-repo");
    expect(activity.repository.stars).toBe(5);
    expect(activity.commits[0].message).toBe("Fix bug");
    expect(activity.commits[0].sha).toBe("abcdef123456");
    expect(activity.commits[0].author).toBe("dev");
    expect(activity.branches.map((item) => item.name)).toEqual(["main", "feature"]);

    await expect(appRouter.createCaller(ctxFor(outsiderId)).github.repoActivity({ projectId: privateProject.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.github.repoActivity({ projectId: 999_999_999 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    vi.unstubAllGlobals();
  });

  it("returns organization teams and repositories, and flags a missing scope", async () => {
    await connectGithub(memberId);
    const fetchMock = vi.fn(async (url: string) => {
      const text = String(url);
      if (text.includes("/user/teams")) {
        return { ok: true, status: 200, json: async () => [
          { id: 1, name: "Web", slug: "web", privacy: "closed", permission: "push", organization: { login: "mang-u-codes" } },
          { id: 2, name: "Other Org", slug: "other", privacy: "closed", permission: "pull", organization: { login: "someone-else" } },
        ] };
      }
      return { ok: true, status: 200, json: async () => [{ full_name: "mang-u-codes/site", private: false, description: "Site", pushed_at: "2026-12-01T10:00:00Z", html_url: "https://github.com/mang-u-codes/site" }] };
    });
    vi.stubGlobal("fetch", fetchMock as any);
    const caller = appRouter.createCaller(ctxFor(memberId));
    const teams = await caller.github.teams();
    expect(teams.scopeLimited).toBe(false);
    expect(teams.teams.map((team) => team.name)).toEqual(["Web"]);
    expect(teams.orgRepositories[0].fullName).toBe("mang-u-codes/site");

    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, json: async () => null })) as any);
    const limited = await caller.github.teams();
    expect(limited.scopeLimited).toBe(true);
    expect(limited.note).toContain("read:org");
    vi.unstubAllGlobals();
  });

  it("records one pending organization request and lets only an admin resolve it", async () => {
    const disconnected = await makeUser("No GitHub");
    await expect(
      appRouter.createCaller(ctxFor(disconnected)).github.requestOrgAccess({ message: "Please add me to the web team." }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await connectGithub(outsiderId);
    const caller = appRouter.createCaller(ctxFor(outsiderId));
    const created = await caller.github.requestOrgAccess({ message: "Please add me to the web team." });
    orgRequestIds.push(created.id);
    await expect(caller.github.requestOrgAccess({ message: "Please add me to the web team again." })).rejects.toMatchObject({ code: "CONFLICT" });
    const mine = await caller.github.myOrgRequests();
    expect(mine.some((item: any) => item.id === created.id && item.status === "pending")).toBe(true);
    await expect(caller.github.orgRequests()).rejects.toMatchObject({ code: "FORBIDDEN" });

    const adminCaller = appRouter.createCaller(ctxFor(adminId, "admin"));
    const all = await adminCaller.github.orgRequests();
    expect(all.some((item: any) => item.id === created.id && item.requester?.id === outsiderId)).toBe(true);
    await adminCaller.github.resolveOrgRequest({ id: created.id, status: "approved", note: "Added to Web" });
    const after = await caller.github.myOrgRequests();
    expect(after.find((item: any) => item.id === created.id)?.status).toBe("approved");
    await expect(adminCaller.github.resolveOrgRequest({ id: created.id, status: "rejected" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("Phase 7 intelligence: instructor analytics and platform analytics", () => {
  it("shows an instructor only their own courses with real completion data", async () => {
    const courseSlug = `phase7-course-${Date.now()}`;
    const [course] = await db.insert(courses).values({
      slug: courseSlug,
      title: "Phase7 Course",
      summary: "Analytics test course",
      instructorId: instructorId,
      status: "published",
    }).returning();
    courseIds.push(course.id);
    const [path] = await db.insert(learningPaths).values({
      title: "Phase7 Path",
      slug: `phase7-path-${Date.now()}`,
      subject: "CS",
      description: "Analytics path",
    }).returning();
    pathIds.push(path.id);
    const [lessonOne] = await db.insert(lessons).values({ pathId: path.id, title: "Lesson One", slug: `lesson-one-${Date.now()}`, content: "x", status: "published" }).returning();
    const [lessonTwo] = await db.insert(lessons).values({ pathId: path.id, title: "Lesson Two", slug: `lesson-two-${Date.now()}`, content: "y", status: "published" }).returning();
    lessonIds.push(lessonOne.id, lessonTwo.id);
    await db.insert(coursePaths).values({ courseId: course.id, pathId: path.id });
    await db.insert(courseEnrollments).values([{ userId: memberId, courseId: course.id }, { userId: outsiderId, courseId: course.id }]);
    await db.insert(lessonProgress).values([
      { userId: memberId, pathId: path.id, lessonId: lessonOne.id },
      { userId: outsiderId, pathId: path.id, lessonId: lessonOne.id },
      { userId: memberId, pathId: path.id, lessonId: lessonTwo.id },
    ]);

    const caller = appRouter.createCaller(ctxFor(instructorId));
    const overview = await caller.courses.instructorOverview();
    const row = overview.courses.find((item: any) => item.id === course.id);
    expect(row?.enrolledCount).toBe(2);
    expect(row?.lessonCount).toBe(2);
    expect(row?.lessonCompletions).toBe(3);
    expect(row?.completionRate).toBe(75);
    expect(overview.totals.courses).toBeGreaterThanOrEqual(1);

    const other = await appRouter.createCaller(ctxFor(memberId)).courses.instructorOverview();
    expect(other.courses.some((item: any) => item.id === course.id)).toBe(false);
    await expect(appRouter.createCaller(ctxFor(memberId)).courses.courseAnalytics({ courseId: course.id })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const analytics = await caller.courses.courseAnalytics({ courseId: course.id });
    expect(analytics.enrolledCount).toBe(2);
    expect(analytics.lessons.find((item: any) => item.title === "Lesson One")?.completions).toBe(2);
    expect(analytics.lessons.find((item: any) => item.title === "Lesson Two")?.completions).toBe(1);
    expect(analytics.dailyEnrollments).toHaveLength(14);
  });

  it("gives platform analytics and integration overview only to admins", async () => {
    const adminCaller = appRouter.createCaller(ctxFor(adminId, "admin"));
    const analytics = await adminCaller.platform.analytics.overview();
    expect(analytics.users.total).toBeGreaterThanOrEqual(4);
    expect(analytics.series.newUsers).toHaveLength(14);
    expect(analytics.series.lessonCompletions).toHaveLength(14);
    expect(analytics.learning.courseEnrollments).toBeGreaterThanOrEqual(2);

    const overview = await adminCaller.platform.integrations.overview();
    expect(overview.services.map((item: any) => item.id)).toEqual(["github", "slack", "discord", "storage", "ai", "voice"]);
    expect(typeof overview.queues.integrationEvents.pending).toBe("number");
    expect(typeof overview.queues.pendingGithubOrgRequests).toBe("number");

    const userCaller = appRouter.createCaller(ctxFor(memberId));
    await expect(userCaller.platform.analytics.overview()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(userCaller.platform.integrations.overview()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
