import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { notifications, posts, profiles, userBlocks, userFollows, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: AdminDb;
const userIds: number[] = [];
let alice: TrpcContext;
let bob: TrpcContext;
let carol: TrpcContext;
let dave: TrpcContext;
let aliceId = 0;
let bobId = 0;
let carolId = 0;
let daveId = 0;
let aliceUsername = "";
let bobUsername = "";
let carolUsername = "";
let daveUsername = "";

const callerFor = (ctx: TrpcContext) => appRouter.createCaller(ctx);

async function makeUser(name: string, isPrivate = false) {
  const [user] = await db
    .insert(users)
    .values({ openId: `test-social-${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role: "user" })
    .returning();
  userIds.push(user.id);
  // Profiles are looked up by lower-case username everywhere in the app.
  const username = `${name.toLowerCase()}-${Date.now().toString().slice(-6)}-${user.id}`;
  await db.insert(profiles).values({ userId: user.id, displayName: name, username, avatar: "bot", isPrivate });
  const ctx: TrpcContext = {
    user: { ...user, isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
  return { ctx, id: user.id, username };
}

beforeAll(async () => {
  const _ad = makeAdminDb(); db = _ad.db;
  if (!db) throw new Error("no db");
  const a = await makeUser("Alice");
  const b = await makeUser("Bob", true);
  const c = await makeUser("Carol");
  const d = await makeUser("Dave");
  alice = a.ctx;
  bob = b.ctx;
  carol = c.ctx;
  dave = d.ctx;
  aliceId = a.id;
  bobId = b.id;
  carolId = c.id;
  daveId = d.id;
  aliceUsername = a.username;
  bobUsername = b.username;
  carolUsername = c.username;
  daveUsername = d.username;
});

afterAll(async () => {
  if (!db) return;
  if (userIds.length) {
    await db.delete(userFollows).where(inArray(userFollows.followerId, userIds));
    await db.delete(userFollows).where(inArray(userFollows.followingId, userIds));
    await db.delete(userBlocks).where(inArray(userBlocks.blockerId, userIds));
    await db.delete(notifications).where(inArray(notifications.userId, userIds));
    await db.delete(posts).where(inArray(posts.userId, userIds));
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("social follow graph (real database)", () => {
  it("follows a public profile, and a second follow adds no row", async () => {
    const carolCaller = callerFor(carol);
    expect(await carolCaller.social.follow({ username: daveUsername })).toEqual({ state: "accepted" });
    expect(await carolCaller.social.follow({ username: daveUsername })).toEqual({ state: "accepted" });
    const rows = await db.select().from(userFollows).where(and(eq(userFollows.followerId, carolId), eq(userFollows.followingId, daveId)));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("accepted");

    // Carol's follower list tells her that she already follows Dave back.
    expect(await callerFor(dave).social.follow({ username: carolUsername })).toEqual({ state: "accepted" });
    const followers = await callerFor(carol).social.followers({ username: carolUsername });
    const daveRow = followers.find((row) => row.username === daveUsername);
    expect(daveRow?.isFollowing).toBe(true);
  });

  it("rejects following yourself", async () => {
    await expect(callerFor(alice).social.follow({ username: aliceUsername })).rejects.toThrow(/cannot follow yourself/i);
  });

  it("keeps a request pending on a private profile until it is accepted", async () => {
    expect(await callerFor(alice).social.follow({ username: bobUsername })).toEqual({ state: "pending" });

    const member = await callerFor(alice).community.member({ username: bobUsername });
    expect(member?.followState).toBe("pending");
    expect(member?.restricted).toBe(true);
    expect(member?.recentPosts).toHaveLength(0);

    const requests = await callerFor(bob).social.requests();
    expect(requests.some((row) => row.username === aliceUsername)).toBe(true);

    expect(await callerFor(bob).social.respond({ username: aliceUsername, accept: true })).toEqual({ state: "accepted" });
    const after = await callerFor(alice).community.member({ username: bobUsername });
    expect(after?.followState).toBe("accepted");
    expect(after?.restricted).toBe(false);

    // Bob's decision reaches Alice as one follow notice.
    const notices = await db.select().from(notifications).where(and(eq(notifications.userId, aliceId), eq(notifications.kind, "follow")));
    expect(notices.some((row) => /accepted your follow request/i.test(row.title))).toBe(true);
  });

  it("builds a feed from followed members only", async () => {
    await db.insert(posts).values({ userId: bobId, title: "Bob builds a ray tracer", body: "Long post body about rendering.", kind: "text" });
    await db.insert(posts).values({ userId: carolId, title: "Carol writes a parser", body: "Long post body about parsing.", kind: "text" });

    const feed = await callerFor(alice).social.feed({ limit: 10 });
    expect(feed.some((item) => item.title === "Bob builds a ray tracer")).toBe(true);
    // Carol is not followed by Alice, so her post stays out of the feed.
    expect(feed.some((item) => item.title === "Carol writes a parser")).toBe(false);
  });

  it("keeps a blocked member from following", async () => {
    await db.insert(userBlocks).values({ blockerId: bobId, blockedId: carolId });
    await expect(callerFor(carol).social.follow({ username: bobUsername })).rejects.toThrow(/cannot follow/i);
    await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, bobId), eq(userBlocks.blockedId, carolId)));
  });

  it("removes a follower and unfollows", async () => {
    expect(await callerFor(bob).social.removeFollower({ username: aliceUsername })).toEqual({ removed: true });
    expect(await callerFor(carol).social.unfollow({ username: daveUsername })).toEqual({ state: "none" });
    const rows = await db.select().from(userFollows).where(and(eq(userFollows.followerId, aliceId), eq(userFollows.followingId, bobId)));
    expect(rows).toHaveLength(0);
  });
});
