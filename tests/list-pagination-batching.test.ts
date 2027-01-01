import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { discussions, pollOptions, pollVotes, polls, problems, profiles, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: AdminDb;
let pool: { end: () => Promise<void> };
const problemIds: number[] = [];
const discussionIds: number[] = [];
const pollIds: number[] = [];
const userIds: number[] = [];

const anonCtx = {
  user: null,
  bot: null,
  req: { protocol: "https", headers: {} } as TrpcContext["req"],
  res: {} as TrpcContext["res"],
} as TrpcContext;

async function makeProblem(token: string, index: number) {
  const [row] = await db
    .insert(problems)
    .values({
      title: `Pagination ${token} ${index}`,
      slug: `pagination-${token}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      topic: "strings",
      platform: "mangucodes",
      difficulty: "easy",
      statement: "Print the input.",
      testCases: JSON.stringify([{ input: "1", expected: "1" }]),
      status: "published",
    })
    .returning();
  problemIds.push(row.id);
  return row;
}

async function makeUser(name: string) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-list-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  await db.insert(profiles).values({
    userId: user.id,
    displayName: name,
    username: `${name}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  });
  return user.id;
}

beforeAll(async () => {
  const admin = makeAdminDb();
  db = admin.db;
  pool = admin.pool;
  if (!db) throw new Error("test database is not configured");
});

afterAll(async () => {
  if (!db) return;
  if (pollIds.length) {
    await db.delete(pollVotes).where(inArray(pollVotes.pollId, pollIds));
    await db.delete(pollOptions).where(inArray(pollOptions.pollId, pollIds));
    await db.delete(polls).where(inArray(polls.id, pollIds));
  }
  if (discussionIds.length) await db.delete(discussions).where(inArray(discussions.id, discussionIds));
  if (problemIds.length) await db.delete(problems).where(inArray(problems.id, problemIds));
  if (userIds.length) {
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
  await pool?.end();
});

describe("practice.problems pagination", () => {
  it("uses the pagination helper for page size, offset and totals", async () => {
    const token = `pg${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    for (let index = 1; index <= 5; index += 1) await makeProblem(token, index);

    const caller = appRouter.createCaller(anonCtx);
    const second = await caller.practice.problems({ q: token, page: 2, limit: 2 });
    expect(second.total).toBe(5);
    expect(second.page).toBe(2);
    expect(second.pages).toBe(3);
    expect(second.problems).toHaveLength(2);
    expect(second.problems.every((problem) => problem.title.includes(token))).toBe(true);

    const fourth = await caller.practice.problems({ q: token, page: 4, limit: 2 });
    expect(fourth.problems).toHaveLength(0);
    expect(fourth.total).toBe(5);
    expect(fourth.pages).toBe(3);
  });
});

describe("commons.discussions.list batched polls", () => {
  it("returns poll options and vote counts for many discussions from batched reads", async () => {
    const voterA = await makeUser("voterA");
    const voterB = await makeUser("voterB");
    const author = await makeUser("author");

    const created: Array<{ discussionId: number; pollId: number; optionA: number; optionB: number }> = [];
    for (let index = 1; index <= 3; index += 1) {
      const [discussion] = await db
        .insert(discussions)
        .values({ authorId: author, title: `Batched poll ${Date.now()} ${index}`, body: "Pick one.", kind: "poll" })
        .returning();
      discussionIds.push(discussion.id);
      const [poll] = await db
        .insert(polls)
        .values({ discussionId: discussion.id, question: `Question ${index}` })
        .returning();
      pollIds.push(poll.id);
      const insertedOptions = await db
        .insert(pollOptions)
        .values([
          { pollId: poll.id, label: "Option A" },
          { pollId: poll.id, label: "Option B" },
        ])
        .returning();
      created.push({
        discussionId: discussion.id,
        pollId: poll.id,
        optionA: insertedOptions[0].id,
        optionB: insertedOptions[1].id,
      });
      await db.insert(pollVotes).values([
        { pollId: poll.id, optionId: insertedOptions[0].id, userId: voterA },
        { pollId: poll.id, optionId: insertedOptions[0].id, userId: voterB },
      ]);
    }
    const [plain] = await db
      .insert(discussions)
      .values({ authorId: author, title: `No poll ${Date.now()}`, body: "Just talk.", kind: "discussion" })
      .returning();
    discussionIds.push(plain.id);

    const rows = await appRouter.createCaller(anonCtx).commons.discussions.list({ limit: 50 });
    for (const item of created) {
      const row = rows.find((entry) => entry.id === item.discussionId);
      expect(row).toBeDefined();
      expect(row?.poll?.id).toBe(item.pollId);
      expect(row?.poll?.totalVotes).toBe(2);
      const votes = new Map(row?.poll?.options.map((option) => [option.id, option.votes]));
      expect(votes.get(item.optionA)).toBe(2);
      expect(votes.get(item.optionB)).toBe(0);
    }
    const plainRow = rows.find((entry) => entry.id === plain.id);
    expect(plainRow?.poll).toBeNull();
  });
});
