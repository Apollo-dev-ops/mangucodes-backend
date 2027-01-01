import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("../server/db", () => ({ getDb: vi.fn() }));

import { getDb } from "../server/db";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

type Row = Record<string, unknown>;

/**
 * Fake Drizzle db for the Commons directory queries. Each `select` call reads
 * the next queued result, so the real router procedures run with no database.
 */
function fakeDb(results: Row[][]) {
  const queue = [...results];
  const calls: string[] = [];
  const makeChain = () => {
    const chain: Record<string, unknown> = {};
    for (const method of ["from", "leftJoin", "innerJoin", "where", "groupBy", "orderBy", "limit", "offset"]) {
      chain[method] = () => {
        calls.push(method);
        return chain;
      };
    }
    chain.then = (resolve: (value: Row[]) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(queue.shift() ?? []).then(resolve, reject);
    return chain;
  };
  const select = vi.fn(() => makeChain());
  const execute = vi.fn(() => {
    const chain: Record<string, unknown> = {};
    chain.then = (resolve: (value: { rows: Row[] }) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ rows: queue.shift() ?? [] }).then(resolve, reject);
    return chain;
  });
  const db = { select, execute } as never;
  return { db, select, calls };
}

function makeCtx(id: number | null, role: "user" | "admin" = "user"): TrpcContext {
  return {
    user:
      id === null
        ? null
        : ({
            id,
            openId: `user-${id}`,
            email: `user${id}@example.test`,
            name: `User ${id}`,
            loginMethod: "email/password",
            role,
            isBot: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            lastSignedIn: new Date(),
          } as TrpcContext["user"]),
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  } as TrpcContext;
}

const PUBLIC_ID = 1;
const PRIVATE_ID = 2;
const NO_LEGACY_ID = 3;
const OUTSIDER_ID = 4;
const ADMIN_ID = 9;

const commonsProfile = (userId: number, username: string, bio: string, skills: string) => ({
  id: userId * 10,
  userId,
  username,
  bio,
  skills,
  presence: "online",
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

const publicRow = { profile: commonsProfile(PUBLIC_ID, "alice", "public bio", "react"), isPrivate: false };
const privateRow = { profile: commonsProfile(PRIVATE_ID, "bob", "secret bio", "secret skills"), isPrivate: true };
const noLegacyRow = { profile: commonsProfile(NO_LEGACY_ID, "carol", "carol bio", "go"), isPrivate: null };

describe("P3-02 Commons directory privacy", () => {
  it("lists a public profile with its fields for another user", async () => {
    const fake = fakeDb([[publicRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const rows = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.profiles.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: PUBLIC_ID, username: "alice", bio: "public bio", skills: "react" });
  });

  it("hides a private profile and its bio and skills from another user", async () => {
    const fake = fakeDb([[privateRow, publicRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const rows = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.profiles.list();
    expect(rows.map((row) => row.userId)).toEqual([PUBLIC_ID]);
    const payload = JSON.stringify(rows);
    expect(payload).not.toContain("secret bio");
    expect(payload).not.toContain("secret skills");
    expect(payload).not.toContain("bob");
  });

  it("hides a private profile from anonymous callers", async () => {
    const fake = fakeDb([[privateRow, publicRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const rows = await appRouter.createCaller(makeCtx(null)).commons.profiles.list();
    expect(rows.map((row) => row.userId)).toEqual([PUBLIC_ID]);
  });

  it("keeps a private profile visible to its owner", async () => {
    const fake = fakeDb([[privateRow, publicRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const rows = await appRouter.createCaller(makeCtx(PRIVATE_ID)).commons.profiles.list();
    const own = rows.find((row) => row.userId === PRIVATE_ID);
    expect(own).toMatchObject({ bio: "secret bio", skills: "secret skills" });
  });

  it("keeps the owner's own profile readable through profiles.get", async () => {
    const fake = fakeDb([[privateRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const own = await appRouter.createCaller(makeCtx(PRIVATE_ID)).commons.profiles.get({ userId: PRIVATE_ID });
    expect(own).toMatchObject({ userId: PRIVATE_ID, bio: "secret bio", skills: "secret skills" });
  });

  it("returns null from profiles.get for another user's private profile", async () => {
    const forOutsider = fakeDb([[privateRow]]);
    vi.mocked(getDb).mockResolvedValue(forOutsider.db);
    await expect(
      appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.profiles.get({ userId: PRIVATE_ID }),
    ).resolves.toBeNull();

    const forAnon = fakeDb([[privateRow]]);
    vi.mocked(getDb).mockResolvedValue(forAnon.db);
    await expect(
      appRouter.createCaller(makeCtx(null)).commons.profiles.get({ userId: PRIVATE_ID }),
    ).resolves.toBeNull();
  });

  it("keeps a public profile readable through profiles.get", async () => {
    const fake = fakeDb([[publicRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const profile = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.profiles.get({ userId: PUBLIC_ID });
    expect(profile).toMatchObject({ userId: PUBLIC_ID, bio: "public bio" });
  });

  it("does not leak a private profile through discover search", async () => {
    // The first query is the viewer's active community ids, then the members page.
    const privateSearch = fakeDb([[], [privateRow, publicRow]]);
    vi.mocked(getDb).mockResolvedValue(privateSearch.db);
    const hidden = await appRouter
      .createCaller(makeCtx(OUTSIDER_ID))
      .commons.discover({ category: "members", q: "secret" });
    expect(hidden.members).toEqual([]);

    const publicSearch = fakeDb([[], [privateRow, publicRow]]);
    vi.mocked(getDb).mockResolvedValue(publicSearch.db);
    const found = await appRouter
      .createCaller(makeCtx(OUTSIDER_ID))
      .commons.discover({ category: "members", q: "alice" });
    expect(found.members.map((row: { userId: number }) => row.userId)).toEqual([PUBLIC_ID]);
  });

  it("does not leak a private profile through a later discover page", async () => {
    const fake = fakeDb([[], [privateRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const page = await appRouter
      .createCaller(makeCtx(OUTSIDER_ID))
      .commons.discover({ category: "members", limit: 20, offset: 20 });
    expect(page.members).toEqual([]);
  });

  it("filters hidden rows inside the page window, before limit and offset", async () => {
    const list = fakeDb([[publicRow]]);
    vi.mocked(getDb).mockResolvedValue(list.db);
    await appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.profiles.list();
    expect(list.calls).toContain("where");
    // A hidden row must be removed by the query, so it cannot use a page slot.
    expect(list.calls.indexOf("where")).toBeLessThan(list.calls.indexOf("limit"));

    const discover = fakeDb([[], [publicRow]]);
    vi.mocked(getDb).mockResolvedValue(discover.db);
    await appRouter
      .createCaller(makeCtx(OUTSIDER_ID))
      .commons.discover({ category: "members", limit: 20, offset: 20 });
    expect(discover.calls.lastIndexOf("where")).toBeLessThan(discover.calls.lastIndexOf("limit"));
    expect(discover.calls.lastIndexOf("where")).toBeLessThan(discover.calls.lastIndexOf("offset"));
  });

  it("does not leak a private profile through the all-category discover view", async () => {
    // Community ids, communities, channels, members (under test), discussions.
    const fake = fakeDb([[], [], [], [privateRow], []]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const result = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.discover();
    expect(result.members).toEqual([]);
  });

  it("treats a Commons profile with no legacy profile row as public", async () => {
    const fake = fakeDb([[noLegacyRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const rows = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.profiles.list();
    expect(rows.map((row) => row.userId)).toEqual([NO_LEGACY_ID]);

    const fakeGet = fakeDb([[noLegacyRow]]);
    vi.mocked(getDb).mockResolvedValue(fakeGet.db);
    await expect(
      appRouter.createCaller(makeCtx(OUTSIDER_ID)).commons.profiles.get({ userId: NO_LEGACY_ID }),
    ).resolves.toMatchObject({ userId: NO_LEGACY_ID });
  });

  it("does not let a platform admin see another user's private profile in the directory", async () => {
    const fake = fakeDb([[privateRow, publicRow]]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const rows = await appRouter.createCaller(makeCtx(ADMIN_ID, "admin")).commons.profiles.list();
    expect(rows.map((row) => row.userId)).toEqual([PUBLIC_ID]);
  });

  const legacyPrivate = {
    userId: PRIVATE_ID,
    displayName: "Bob",
    username: "bob",
    bio: "secret bio",
    interests: "secret interests",
    avatar: "bot",
    skillLevel: "beginner",
    isPrivate: true,
    dailyGoal: 1,
  };
  // profile.public runs the profile select, six engagement selects, then the
  // follow check before it reads posts and projects.
  const privatePageQueue = (follow: Row[]) => follow.length ? [[legacyPrivate], [], follow, [], []] : [[legacyPrivate], [], []];
  // community.member runs the profile select, four relationship selects, then
  // posts, projects and six engagement selects when the viewer may see work.
  const memberQueue = (follow: Row[]) => [[legacyPrivate], follow, [], [], [], [], [], [], [], [], [], []];

  it("hides the bio of a private profile from an outsider on the social profile page", async () => {
    const fake = fakeDb(privatePageQueue([]));
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const forOutsider = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).profile.public({ username: "bob" });
    expect(forOutsider?.profile.bio).toBeNull();
    expect(JSON.stringify(forOutsider)).not.toContain("secret bio");
  });

  it("hides the interests of a private profile from an outsider on the social profile page", async () => {
    const fake = fakeDb(privatePageQueue([]));
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const forOutsider = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).profile.public({ username: "bob" });
    expect(forOutsider?.profile.interests).toBeNull();
    expect(JSON.stringify(forOutsider)).not.toContain("secret interests");
  });

  it("keeps the interests of a private profile for the owner and accepted followers", async () => {
    const ownFake = fakeDb(privatePageQueue([]));
    vi.mocked(getDb).mockResolvedValue(ownFake.db);
    const forOwner = await appRouter.createCaller(makeCtx(PRIVATE_ID)).profile.public({ username: "bob" });
    expect(forOwner?.profile.interests).toBe("secret interests");

    const followerFake = fakeDb(privatePageQueue([{ id: 1 }]));
    vi.mocked(getDb).mockResolvedValue(followerFake.db);
    const forFollower = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).profile.public({ username: "bob" });
    expect(forFollower?.profile.interests).toBe("secret interests");
  });

  it("keeps the bio of a private profile for the owner and accepted followers", async () => {
    const ownFake = fakeDb(privatePageQueue([]));
    vi.mocked(getDb).mockResolvedValue(ownFake.db);
    const forOwner = await appRouter.createCaller(makeCtx(PRIVATE_ID)).profile.public({ username: "bob" });
    expect(forOwner?.profile.bio).toBe("secret bio");

    const followerFake = fakeDb(privatePageQueue([{ id: 1 }]));
    vi.mocked(getDb).mockResolvedValue(followerFake.db);
    const forFollower = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).profile.public({ username: "bob" });
    expect(forFollower?.profile.bio).toBe("secret bio");
  });

  it("hides the bio of a private profile on the member page from outsiders", async () => {
    const outsiderFake = fakeDb(memberQueue([]));
    vi.mocked(getDb).mockResolvedValue(outsiderFake.db);
    const forOutsider = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).community.member({ username: "bob" });
    expect(forOutsider?.restricted).toBe(true);
    expect(forOutsider?.profile.bio).toBeNull();
    expect(forOutsider?.profile.interests).toBeNull();
    expect(JSON.stringify(forOutsider)).not.toContain("secret bio");
    expect(JSON.stringify(forOutsider)).not.toContain("secret interests");
  });

  it("hides the interests of a private profile on the member page from anonymous callers", async () => {
    const anonFake = fakeDb(memberQueue([]));
    vi.mocked(getDb).mockResolvedValue(anonFake.db);
    const forAnon = await appRouter.createCaller(makeCtx(null)).community.member({ username: "bob" });
    expect(forAnon?.profile.interests).toBeNull();
    expect(JSON.stringify(forAnon)).not.toContain("secret interests");
  });

  it("keeps the bio and interests of a private profile on the member page for accepted followers", async () => {
    const followerFake = fakeDb(memberQueue([{ status: "accepted" }]));
    vi.mocked(getDb).mockResolvedValue(followerFake.db);
    const forFollower = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).community.member({ username: "bob" });
    expect(forFollower?.restricted).toBe(false);
    expect(forFollower?.profile.bio).toBe("secret bio");
    expect(forFollower?.profile.interests).toBe("secret interests");
  });

  it("keeps the interests of a private profile on the member page for the owner", async () => {
    const ownFake = fakeDb(memberQueue([]));
    vi.mocked(getDb).mockResolvedValue(ownFake.db);
    const forOwner = await appRouter.createCaller(makeCtx(PRIVATE_ID)).community.member({ username: "bob" });
    expect(forOwner?.isSelf).toBe(true);
    expect(forOwner?.profile.interests).toBe("secret interests");
  });

  it("keeps the bio and interests of a public profile for an outsider", async () => {
    const legacyPublic = { ...legacyPrivate, isPrivate: false };
    const fake = fakeDb([[legacyPublic], [], [], [], [], [], [], [], [], []]);
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const forOutsider = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).profile.public({ username: "bob" });
    expect(forOutsider?.profile.bio).toBe("secret bio");
    expect(forOutsider?.profile.interests).toBe("secret interests");
  });

  it("keeps private profiles off the practice and community leaderboards", async () => {
    const legacyPublic = { ...legacyPrivate, userId: PUBLIC_ID, interests: null, displayName: "Alice", username: "alice", isPrivate: false };

    const practice = fakeDb([[legacyPrivate, legacyPublic], [], [], [], [], [], []]);
    vi.mocked(getDb).mockResolvedValue(practice.db);
    const practiceRows = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).practice.leaderboard();
    expect(practiceRows.map((row) => row.userId)).toEqual([PUBLIC_ID]);

    const community = fakeDb([[legacyPrivate, legacyPublic], [], [], [], [], [], []]);
    vi.mocked(getDb).mockResolvedValue(community.db);
    const communityRows = await appRouter.createCaller(makeCtx(OUTSIDER_ID)).community.leaderboard();
    expect(communityRows.map((row) => row.userId)).toEqual([PUBLIC_ID]);
  });

  it("keeps the Search 2.0 member provider filtering private profiles in both queries", () => {
    const source = readFileSync(new URL("../server/search/engine.ts", import.meta.url), "utf8");
    const start = source.indexOf("const memberProvider");
    const end = source.indexOf("const eventProvider");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const memberProvider = source.slice(start, end);
    const filters = memberProvider.match(/eq\(profiles\.isPrivate, false\)/g) ?? [];
    // One filter in the rows query and one in the count query.
    expect(filters).toHaveLength(2);
  });
});
