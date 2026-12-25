import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import {
  clubEvents,
  eventRegistrations,
  notifications,
  practiceSubmissions,
  problems,
  profiles,
  projects,
  supportTickets,
  users,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";
import type { JudgeResult } from "../server/judge";

/**
 * Phase 4: the four critical journeys that had no end-to-end coverage —
 * practice submit, project create, event register and support create.
 *
 * Each test drives the real tRPC procedure against the real local database
 * (RLS enforced), then reads the row back. Only the external judge call is
 * replaced, because the suite never calls Judge0.
 */

const judgeState = vi.hoisted(() => ({ result: null as JudgeResult | null }));

vi.mock("../server/judge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/judge")>();
  return {
    ...actual,
    judgeCode: async () => {
      if (!judgeState.result) throw new Error("judgeState.result not set");
      return judgeState.result;
    },
  };
});

const passedResult: JudgeResult = {
  verdict: "passed",
  passed: 2,
  total: 2,
  score: 100,
  summary: "All test cases passed.",
  results: [
    { index: 1, ok: true, input: "1", expected: "1", got: "1" },
    { index: 2, ok: true, input: "2", expected: "2", got: "2" },
  ],
};

const unavailableResult: JudgeResult = {
  verdict: "unavailable",
  passed: 0,
  total: 0,
  summary: "The judge is unavailable. Your submission was saved.",
  results: [],
};

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const problemIds: number[] = [];
const projectIds: number[] = [];
const eventIds: number[] = [];
const ticketIds: number[] = [];

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({
      openId: `test-journey-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      role: "user",
      emailVerified: true,
    })
    .returning();
  userIds.push(user.id);
  await db.insert(profiles).values({
    userId: user.id,
    displayName: name,
    username: `journey-${name}-${user.id}`,
  });
  return user.id;
}

function ctxFor(id: number | null): TrpcContext {
  return {
    user: id === null
      ? null
      : ({
          id,
          openId: `user-${id}`,
          email: `user${id}@example.test`,
          name: `Journey ${id}`,
          loginMethod: "email/password",
          role: "user",
          isBot: false,
          emailVerified: true,
          deletedAt: null,
          totpSecret: null,
          totpEnabled: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        } as TrpcContext["user"]),
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  } as TrpcContext;
}

async function makeProblem(input: { platform: "mangucodes" | "codeforces"; label: string }) {
  const [row] = await db
    .insert(problems)
    .values({
      title: `Journey problem ${input.label}`,
      slug: `journey-problem-${input.label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      topic: "strings",
      platform: input.platform,
      ...(input.platform === "codeforces" ? { externalId: `cf-${Date.now()}` } : {}),
      difficulty: "easy",
      statement: "Print the number you read.",
      testCases: JSON.stringify([{ input: "1", expected: "1" }]),
      status: "published",
    })
    .returning();
  problemIds.push(row.id);
  return row;
}

async function makeEvent(input: {
  label: string;
  capacity?: number | null;
  status?: "scheduled" | "done" | "cancelled";
  startsAt?: Date;
}) {
  const [row] = await db
    .insert(clubEvents)
    .values({
      title: `Journey event ${input.label}`,
      slug: `journey-event-${input.label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: "workshop",
      startsAt: input.startsAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      capacity: input.capacity ?? null,
      status: input.status ?? "scheduled",
    })
    .returning();
  eventIds.push(row.id);
  return row;
}

beforeAll(async () => {
  const handle = await getDb();
  if (!handle) throw new Error("test database is not configured");
  db = handle;
});

afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(practiceSubmissions).where(inArray(practiceSubmissions.userId, userIds));
    await db.delete(eventRegistrations).where(inArray(eventRegistrations.userId, userIds));
    await db.delete(supportTickets).where(inArray(supportTickets.userId, userIds));
    await db.delete(notifications).where(inArray(notifications.userId, userIds));
    await db.delete(projects).where(inArray(projects.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
  }
  if (problemIds.length) await db.delete(problems).where(inArray(problems.id, problemIds));
  if (eventIds.length) await db.delete(clubEvents).where(inArray(clubEvents.id, eventIds));
  if (ticketIds.length) await db.delete(supportTickets).where(inArray(supportTickets.id, ticketIds));
  if (projectIds.length) await db.delete(projects).where(inArray(projects.id, projectIds));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("Journey D — coding practice submit", () => {
  it("stores a judged submission for its owner and hides it from another member", async () => {
    const ownerId = await makeUser("practice-owner");
    const otherId = await makeUser("practice-other");
    const problem = await makeProblem({ platform: "mangucodes", label: "owner" });
    judgeState.result = passedResult;

    const owner = appRouter.createCaller(ctxFor(ownerId));
    const result = await owner.practice.submit({
      problemId: problem.id,
      language: "python",
      code: "print(input())",
    });

    expect(result.submissionId).toBeGreaterThan(0);
    expect(result.status).toBe("reviewed");

    const [row] = await db
      .select()
      .from(practiceSubmissions)
      .where(eq(practiceSubmissions.id, result.submissionId));
    expect(row.userId).toBe(ownerId);
    expect(row.status).toBe("reviewed");
    expect(row.score).toBe(100);
    expect(row.feedback).toContain("passed");
    expect(row.judgeResult).toBeTruthy();

    const ownerView = await owner.practice.problem({ slug: problem.slug });
    expect(ownerView?.submissions.map((s) => s.id)).toContain(result.submissionId);
    expect(ownerView?.solved).toBe(true);

    const otherView = await appRouter.createCaller(ctxFor(otherId)).practice.problem({ slug: problem.slug });
    expect(otherView?.submissions).toHaveLength(0);
    expect(otherView?.solved).toBe(false);
  });

  it("rejects a guest, an unsupported language and an external problem", async () => {
    const userId = await makeUser("practice-guards");
    const problem = await makeProblem({ platform: "mangucodes", label: "guards" });
    const external = await makeProblem({ platform: "codeforces", label: "external" });
    judgeState.result = passedResult;

    await expect(
      appRouter.createCaller(ctxFor(null)).practice.submit({ problemId: problem.id, language: "python", code: "x" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    const caller = appRouter.createCaller(ctxFor(userId));
    await expect(
      caller.practice.submit({ problemId: problem.id, language: "brainfuck", code: "x" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      caller.practice.submit({ problemId: external.id, language: "python", code: "x" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const rows = await db.select().from(practiceSubmissions).where(eq(practiceSubmissions.userId, userId));
    expect(rows).toHaveLength(0);
  });

  it("keeps the submission when the judge is unavailable", async () => {
    const userId = await makeUser("practice-unavailable");
    const problem = await makeProblem({ platform: "mangucodes", label: "unavailable" });
    judgeState.result = unavailableResult;

    const result = await appRouter.createCaller(ctxFor(userId)).practice.submit({
      problemId: problem.id,
      language: "python",
      code: "print(1)",
    });

    expect(result.status).toBe("needs_revision");
    const [row] = await db
      .select()
      .from(practiceSubmissions)
      .where(eq(practiceSubmissions.id, result.submissionId));
    expect(row.status).toBe("needs_revision");
    expect(row.total).toBe(0);
  });

  it("rate-limits a second submit of the same problem", async () => {
    const userId = await makeUser("practice-cooldown");
    const problem = await makeProblem({ platform: "mangucodes", label: "cooldown" });
    judgeState.result = passedResult;
    const caller = appRouter.createCaller(ctxFor(userId));

    await caller.practice.submit({ problemId: problem.id, language: "python", code: "print(1)" });
    await expect(
      caller.practice.submit({ problemId: problem.id, language: "python", code: "print(1)" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

    const rows = await db
      .select()
      .from(practiceSubmissions)
      .where(and(eq(practiceSubmissions.userId, userId), eq(practiceSubmissions.problemId, problem.id)));
    expect(rows).toHaveLength(1);
  });
});

describe("Journey E — project create and edit", () => {
  it("creates a project for its owner and blocks another member from editing it", async () => {
    const ownerId = await makeUser("project-owner");
    const otherId = await makeUser("project-other");
    const owner = appRouter.createCaller(ctxFor(ownerId));

    const created = await owner.projects.create({
      title: "Journey project",
      summary: "A small project created by the Phase 4 journey test.",
      techStack: "TypeScript",
    });
    expect(created.slug).toContain("journey-project");

    const [row] = await db.select().from(projects).where(eq(projects.slug, created.slug));
    projectIds.push(row.id);
    expect(row.userId).toBe(ownerId);

    const detail = await owner.projects.detail({ slug: created.slug });
    expect(detail?.isOwner).toBe(true);

    const mine = await owner.projects.mine();
    expect(mine.map((project) => project.id)).toContain(row.id);

    await expect(
      appRouter.createCaller(ctxFor(otherId)).projects.update({ id: row.id, title: "Stolen project" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await owner.projects.update({ id: row.id, title: "Journey project edited", status: "completed" });
    const [updated] = await db.select().from(projects).where(eq(projects.id, row.id));
    expect(updated.title).toBe("Journey project edited");
    expect(updated.status).toBe("completed");
  });

  it("rejects a guest, a short title and a manual GitHub link", async () => {
    const userId = await makeUser("project-guards");
    const caller = appRouter.createCaller(ctxFor(userId));

    await expect(
      appRouter.createCaller(ctxFor(null)).projects.create({ title: "Guest project", summary: "A summary long enough." }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    await expect(caller.projects.create({ title: "ab", summary: "A summary long enough." })).rejects.toThrow();

    await expect(
      caller.projects.create({
        title: "GitHub project",
        summary: "A summary long enough for the schema.",
        repoUrl: "https://github.com/example/repo",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("Journey H — event register", () => {
  it("registers once, shows the count to others, and cancels only the caller's row", async () => {
    const userId = await makeUser("event-member");
    const otherId = await makeUser("event-other");
    const event = await makeEvent({ label: "register" });

    const caller = appRouter.createCaller(ctxFor(userId));
    const other = appRouter.createCaller(ctxFor(otherId));

    await expect(
      appRouter.createCaller(ctxFor(null)).events.register({ eventId: event.id }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.events.register({ eventId: 999_999_999 })).rejects.toMatchObject({ code: "NOT_FOUND" });

    await caller.events.register({ eventId: event.id });
    await caller.events.register({ eventId: event.id });

    const rows = await db
      .select()
      .from(eventRegistrations)
      .where(and(eq(eventRegistrations.userId, userId), eq(eventRegistrations.eventId, event.id)));
    expect(rows).toHaveLength(1);

    const otherView = await other.events.detail({ slug: event.slug });
    expect(otherView?.registeredCount).toBe(1);
    expect(otherView?.registered).toBe(false);

    await other.events.register({ eventId: event.id });
    const afterSecond = await other.events.detail({ slug: event.slug });
    expect(afterSecond?.registeredCount).toBe(2);
    expect(afterSecond?.registered).toBe(true);

    await caller.events.cancel({ eventId: event.id });
    const remaining = await db
      .select()
      .from(eventRegistrations)
      .where(eq(eventRegistrations.eventId, event.id));
    expect(remaining.map((row) => row.userId)).toEqual([otherId]);
  });

  it("refuses a cancelled event and a full event", async () => {
    const firstId = await makeUser("event-full-first");
    const secondId = await makeUser("event-full-second");
    const full = await makeEvent({ label: "full", capacity: 1 });
    const cancelled = await makeEvent({ label: "cancelled", status: "cancelled" });

    await appRouter.createCaller(ctxFor(firstId)).events.register({ eventId: full.id });
    await expect(
      appRouter.createCaller(ctxFor(secondId)).events.register({ eventId: full.id }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      appRouter.createCaller(ctxFor(secondId)).events.register({ eventId: cancelled.id }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const rows = await db.select().from(eventRegistrations).where(eq(eventRegistrations.eventId, cancelled.id));
    expect(rows).toHaveLength(0);
  });
});

describe("Journey I — support ticket create", () => {
  it("creates a ticket with a confirmation notification, visible only to its owner", async () => {
    const userId = await makeUser("support-owner");
    const otherId = await makeUser("support-other");
    const caller = appRouter.createCaller(ctxFor(userId));

    await expect(
      appRouter.createCaller(ctxFor(null)).support.createTicket({
        subject: "Guest ticket",
        category: "account",
        description: "A guest cannot open a ticket.",
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });

    await expect(
      caller.support.createTicket({ subject: "Too short", category: "account", description: "short" }),
    ).rejects.toThrow();

    const created = await caller.support.createTicket({
      subject: "Cannot open a lesson",
      category: "learning",
      priority: "high",
      description: "The lesson page stays on the loading state for me.",
    });
    ticketIds.push(created.id);

    const [ticket] = await db.select().from(supportTickets).where(eq(supportTickets.id, created.id));
    expect(ticket.userId).toBe(userId);
    expect(ticket.priority).toBe("high");
    expect(ticket.status).toBe("open");

    const notes = await db.select().from(notifications).where(eq(notifications.userId, userId));
    expect(notes.some((note) => note.title === "Support ticket received")).toBe(true);

    const mine = await caller.support.tickets();
    expect(mine.map((row) => row.id)).toContain(created.id);

    const theirs = await appRouter.createCaller(ctxFor(otherId)).support.tickets();
    expect(theirs.map((row) => row.id)).not.toContain(created.id);
  });
});
