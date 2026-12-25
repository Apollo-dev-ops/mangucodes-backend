import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import {
  attachments,
  courseEnrollments,
  coursePaths,
  courses,
  discordBridges,
  discordConnections,
  discordOAuthStates,
  flashcardDecks,
  flashcardReviews,
  flashcards,
  githubIssues,
  githubPullRequests,
  githubWebhookDeliveries,
  kahootQuizzes,
  kahootRegistrations,
  kahootSessions,
  kanbanCards,
  learningPaths,
  lessons,
  profiles,
  projects,
  users,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import { applyGithubIssue, applyGithubPullRequest } from "../server/_core/githubWebhook";
import { getDb } from "../server/db";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const projectIds: number[] = [];
let ownerCtx: TrpcContext;
let otherCtx: TrpcContext;
let ownerId = 0;
let otherId = 0;
let pathId = 0;

const callerFor = (ctx: TrpcContext) => appRouter.createCaller(ctx);

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-studio-${name}-${randomUUID()}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  await db.insert(profiles).values({
    userId: user.id,
    displayName: name,
    username: `studio-${name.toLowerCase()}-${user.id}`,
    avatar: "bot",
  });
  const ctx: TrpcContext = {
    user: { ...user, isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
  return { ctx, id: user.id };
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  const owner = await makeUser("StudioOwner");
  const other = await makeUser("StudioOther");
  ownerCtx = owner.ctx;
  otherCtx = other.ctx;
  ownerId = owner.id;
  otherId = other.id;

  const [path] = await db
    .insert(learningPaths)
    .values({
      title: `Test path ${Date.now()}`,
      slug: `test-path-${randomUUID().slice(0, 8)}`,
      subject: "testing",
      description: "A path used by the studio test.",
      status: "published",
    })
    .returning();
  pathId = path.id;

  // One lesson with a video, to prove that video fields are returned.
  await db.insert(lessons).values({
    pathId: path.id,
    title: "Test video lesson",
    slug: "test-video-lesson",
    content: "# Video lesson\n\nWatch the clip.",
    videoUrl: "https://example.com/clip.mp4",
    videoProvider: "file",
    videoSeconds: 90,
  });

  const [project] = await db
    .insert(projects)
    .values({
      userId: ownerId,
      title: "Studio board project",
      slug: `studio-board-${randomUUID().slice(0, 8)}`,
      summary: "A project for the Kanban and webhook tests.",
      githubRepoId: "123456789",
      githubRepoVisibility: "private",
      githubRepoOwner: "mang-u-codes",
      githubRepoName: "studio-test",
    })
    .returning();
  projectIds.push(project.id);
});

afterAll(async () => {
  if (!db) return;
  const ownedCourses = await db.select({ id: courses.id }).from(courses).where(inArray(courses.instructorId, userIds.length ? userIds : [-1]));
  if (ownedCourses.length) {
    await db.delete(coursePaths).where(inArray(coursePaths.courseId, ownedCourses.map((row) => row.id)));
    await db.delete(courseEnrollments).where(inArray(courseEnrollments.courseId, ownedCourses.map((row) => row.id)));
    await db.delete(courses).where(inArray(courses.id, ownedCourses.map((row) => row.id)));
  }
  const decks = await db.select({ id: flashcardDecks.id }).from(flashcardDecks).where(inArray(flashcardDecks.ownerId, userIds.length ? userIds : [-1]));
  if (decks.length) {
    const deckIds = decks.map((row) => row.id);
    const cards = await db.select({ id: flashcards.id }).from(flashcards).where(inArray(flashcards.deckId, deckIds));
    if (cards.length) await db.delete(flashcardReviews).where(inArray(flashcardReviews.cardId, cards.map((row) => row.id)));
    await db.delete(flashcards).where(inArray(flashcards.deckId, deckIds));
    await db.delete(flashcardDecks).where(inArray(flashcardDecks.id, deckIds));
  }
  const quizzes = await db.select({ id: kahootQuizzes.id }).from(kahootQuizzes).where(inArray(kahootQuizzes.ownerId, userIds.length ? userIds : [-1]));
  if (quizzes.length) {
    const sessions = await db.select({ id: kahootSessions.id }).from(kahootSessions).where(inArray(kahootSessions.quizId, quizzes.map((row) => row.id)));
    if (sessions.length) await db.delete(kahootRegistrations).where(inArray(kahootRegistrations.sessionId, sessions.map((row) => row.id)));
    await db.delete(kahootSessions).where(inArray(kahootSessions.quizId, quizzes.map((row) => row.id)));
    await db.delete(kahootQuizzes).where(inArray(kahootQuizzes.id, quizzes.map((row) => row.id)));
  }
  if (projectIds.length) {
    await db.delete(kanbanCards).where(inArray(kanbanCards.projectId, projectIds));
    await db.delete(githubPullRequests).where(inArray(githubPullRequests.projectId, projectIds));
    await db.delete(githubIssues).where(inArray(githubIssues.projectId, projectIds));
    await db.delete(githubWebhookDeliveries).where(inArray(githubWebhookDeliveries.projectId, projectIds));
    await db.delete(projects).where(inArray(projects.id, projectIds));
  }
  await db.delete(attachments).where(inArray(attachments.ownerId, userIds.length ? userIds : [-1]));
  await db.delete(discordBridges).where(inArray(discordBridges.createdBy, userIds.length ? userIds : [-1]));
  await db.delete(discordConnections).where(inArray(discordConnections.userId, userIds.length ? userIds : [-1]));
  await db.delete(discordOAuthStates).where(inArray(discordOAuthStates.userId, userIds.length ? userIds : [-1]));
  await db.delete(learningPaths).where(eq(learningPaths.id, pathId));
  await db.delete(profiles).where(inArray(profiles.userId, userIds.length ? userIds : [-1]));
  await db.delete(users).where(inArray(users.id, userIds.length ? userIds : [-1]));
});

describe("learning studio: courses", () => {
  it("blocks publishing an empty course, then publishes and enrols", async () => {
    const owner = callerFor(ownerCtx);
    const created = await owner.courses.create({ title: "Test course", summary: "A course for the studio test.", level: "beginner", accent: "cobalt" });

    await expect(owner.courses.publish({ id: created.id, published: true })).rejects.toThrow(/at least one learning path/i);

    await owner.courses.attachPath({ courseId: created.id, pathId });
    expect(await owner.courses.publish({ id: created.id, published: true })).toEqual({ status: "published" });

    // A second attach is ignored, so one path cannot appear twice.
    await owner.courses.attachPath({ courseId: created.id, pathId });
    const links = await db.select().from(coursePaths).where(eq(coursePaths.courseId, created.id));
    expect(links).toHaveLength(1);

    const detail = await callerFor(otherCtx).courses.detail({ slug: created.slug });
    expect(detail?.paths).toHaveLength(1);
    expect(detail?.paths[0].lessons[0].hasVideo).toBe(true);

    await callerFor(otherCtx).courses.enroll({ courseId: created.id });
    const rows = await db.select().from(courseEnrollments).where(and(eq(courseEnrollments.userId, otherId), eq(courseEnrollments.courseId, created.id)));
    expect(rows).toHaveLength(1);
  });

  it("keeps a draft course out of the public catalogue and away from other members", async () => {
    const created = await callerFor(ownerCtx).courses.create({ title: "Draft course", summary: "Another studio course for the draft test.", level: "advanced", accent: "amber" });
    const list = await callerFor(otherCtx).courses.list();
    expect(list.some((course) => course.id === created.id)).toBe(false);
    expect(await callerFor(otherCtx).courses.detail({ slug: created.slug })).toBeNull();
    expect((await callerFor(ownerCtx).courses.detail({ slug: created.slug }))?.isOwner).toBe(true);
  });
});

describe("learning studio: flashcards", () => {
  it("reviews a published deck and hides a private deck from other members", async () => {
    const owner = callerFor(ownerCtx);
    const deck = await owner.study.createDeck({ title: "Studio cards", topic: "testing", visibility: "public" });
    await expect(owner.study.updateDeck({ id: deck.id, published: true })).rejects.toThrow(/at least one card/i);

    const card = await owner.study.addCard({ deckId: deck.id, front: "What is a test?", back: "A check of behaviour." });
    await owner.study.updateDeck({ id: deck.id, published: true });

    const other = callerFor(otherCtx);
    const view = await other.study.deck({ id: deck.id });
    expect(view?.cards).toHaveLength(1);
    await other.study.review({ cardId: card.id, result: "good" });
    const reviews = await db.select().from(flashcardReviews).where(eq(flashcardReviews.cardId, card.id));
    expect(reviews).toHaveLength(1);
    expect(reviews[0].result).toBe("good");

    // A second review updates the same row instead of adding another.
    await other.study.review({ cardId: card.id, result: "easy" });
    const after = await db.select().from(flashcardReviews).where(eq(flashcardReviews.cardId, card.id));
    expect(after).toHaveLength(1);

    await owner.study.updateDeck({ id: deck.id, visibility: "private" });
    expect(await other.study.deck({ id: deck.id })).toBeNull();
    await expect(other.study.review({ cardId: card.id, result: "again" })).rejects.toThrow(/private/i);
  });
});

describe("learning studio: kahoot discovery", () => {
  it("schedules a session, registers a member and enforces the capacity", async () => {
    const owner = callerFor(ownerCtx);
    const quiz = await owner.kahoot.createQuiz({ title: "Studio quiz", topic: "testing", url: "https://create.kahoot.it/details/test", level: "beginner", format: "live" });
    const session = await owner.kahoot.schedule({ quizId: quiz.id, startsAt: new Date(Date.now() + 86_400_000), joinCode: "123456", capacity: 1 });

    const other = callerFor(otherCtx);
    expect(await other.kahoot.register({ sessionId: session.id })).toEqual({ registered: true });
    const list = await other.kahoot.sessions();
    expect(list.find((row) => row.id === session.id)?.registered).toBe(true);

    const third = await makeUser("StudioThird");
    await expect(callerFor(third.ctx).kahoot.register({ sessionId: session.id })).rejects.toThrow(/full/i);
    await other.kahoot.unregister({ sessionId: session.id });
  });
});

describe("developer hub: kanban and webhook automation", () => {
  it("lets only the project owner change cards", async () => {
    const projectId = projectIds[0];
    const card = await callerFor(ownerCtx).developer.createCard({ projectId, title: "Write the parser", column: "todo" });
    await callerFor(ownerCtx).developer.moveCard({ id: card.id, column: "in_progress" });
    const moved = await db.select().from(kanbanCards).where(eq(kanbanCards.id, card.id));
    expect(moved[0].column).toBe("in_progress");

    // The project is private, so another member cannot read or change the board.
    await expect(callerFor(otherCtx).developer.kanban({ projectId })).rejects.toThrow(/owner/i);
    await expect(callerFor(otherCtx).developer.createCard({ projectId, title: "Not allowed" })).rejects.toThrow(/owner/i);

    await callerFor(ownerCtx).developer.deleteCard({ id: card.id });
  });

  it("turns opened and merged pull requests into board cards", async () => {
    const projectId = projectIds[0];
    await applyGithubPullRequest(projectId, {
      number: 42,
      title: "Add the studio endpoints",
      state: "open",
      html_url: "https://github.com/mang-u-codes/studio-test/pull/42",
      user: { login: "octocat" },
      head: { ref: "feature/studio" },
      base: { ref: "main" },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const openCards = await db.select().from(kanbanCards).where(and(eq(kanbanCards.projectId, projectId), eq(kanbanCards.prNumber, 42)));
    expect(openCards).toHaveLength(1);
    expect(openCards[0].column).toBe("review");

    await applyGithubPullRequest(projectId, { number: 42, title: "Add the studio endpoints", state: "closed", merged: true, merged_at: new Date().toISOString() });
    const mergedCards = await db.select().from(kanbanCards).where(and(eq(kanbanCards.projectId, projectId), eq(kanbanCards.prNumber, 42)));
    expect(mergedCards).toHaveLength(1);
    expect(mergedCards[0].column).toBe("done");

    const pulls = await db.select().from(githubPullRequests).where(and(eq(githubPullRequests.projectId, projectId), eq(githubPullRequests.number, 42)));
    expect(pulls[0].state).toBe("merged");
  });

  it("adds an issue to the backlog and closes its card", async () => {
    const projectId = projectIds[0];
    await applyGithubIssue(projectId, {
      number: 7,
      title: "Board flickers on reload",
      state: "open",
      html_url: "https://github.com/mang-u-codes/studio-test/issues/7",
      user: { login: "octocat" },
      labels: [{ name: "bug" }],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    const cards = await db.select().from(kanbanCards).where(and(eq(kanbanCards.projectId, projectId), eq(kanbanCards.issueNumber, 7)));
    expect(cards[0].column).toBe("backlog");

    await applyGithubIssue(projectId, { number: 7, title: "Board flickers on reload", state: "closed" });
    const closed = await db.select().from(kanbanCards).where(and(eq(kanbanCards.projectId, projectId), eq(kanbanCards.issueNumber, 7)));
    expect(closed[0].column).toBe("done");
  });
});

describe("attachments and services", () => {
  it("reports the upload rules and keeps the review queue to admins", async () => {
    const config = await callerFor(otherCtx).attachments.config();
    expect(config.maxBytes).toBe(20 * 1024 * 1024);
    expect(config.contentTypes).toContain("image/png");
    expect(config.scanning).toBe("none");
    await expect(callerFor(otherCtx).attachments.reviewQueue()).rejects.toThrow(/administrator/i);
  });

  it("lists the connected services with their configuration state", async () => {
    const status = await callerFor(otherCtx).services.status();
    const ids = status.services.map((service) => service.id);
    expect(ids).toEqual(["github", "slack", "storage", "ai", "voice", "judge"]);
    expect(status.services.find((service) => service.id === "judge")?.configured).toBe(true);
  });

  it("refuses a Discord connection start when credentials are missing", async () => {
    const result = await callerFor(otherCtx).discord.status();
    if (result.configured) return;
    await expect(callerFor(otherCtx).discord.startConnect()).rejects.toThrow(/not configured/i);
  });
});
