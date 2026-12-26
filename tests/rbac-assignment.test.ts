import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../server/db";
import { users, profiles, commonsCommunities, commonsCommunityMembers, roleDefinitions, roleAssignments, roleAuditLog } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const userIds: number[] = [];
const communityIds: number[] = [];

let ownerCtx: TrpcContext;
let adminCtx: TrpcContext;
let memberCtx: TrpcContext;
let ownerId = 0;
let adminId = 0;
let memberId = 0;
let communityId = 0;

const callerFor = (ctx: TrpcContext) => appRouter.createCaller(ctx);

async function makeUser(name: string, role: "user" | "admin" = "user") {
  const [user] = await db.insert(users).values({ openId: `test-rbac-${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role }).returning();
  userIds.push(user.id);
  const username = `${name.toLowerCase()}-${Date.now().toString().slice(-6)}-${user.id}`;
  await db.insert(profiles).values({ userId: user.id, displayName: name, username, avatar: "bot" });
  const ctx: TrpcContext = { user: { ...user, isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"], bot: null, req: { protocol: "https", headers: {} } as TrpcContext["req"], res: {} as TrpcContext["res"] };
  return { ctx, id: user.id };
}

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no db");
  const o = await makeUser("Owner", "user");
  const a = await makeUser("Admin", "user");
  const m = await makeUser("Member", "user");
  ownerCtx = o.ctx; adminCtx = a.ctx; memberCtx = m.ctx;
  ownerId = o.id; adminId = a.id; memberId = m.id;

  const [community] = await db.insert(commonsCommunities).values({ name: "RBAC Test Community", slug: `rbac-test-${Date.now()}` }).returning();
  communityIds.push(community.id);
  communityId = community.id;
  await db.insert(commonsCommunityMembers).values([
    { communityId, userId: ownerId, role: "owner" },
    { communityId, userId: adminId, role: "admin" },
    { communityId, userId: memberId, role: "member" },
  ]);
});

afterAll(async () => {
  if (!db) return;
  if (communityIds.length) {
    await db.delete(roleAuditLog).where(inArray(roleAuditLog.scopeId, communityIds));
    await db.delete(roleAssignments).where(inArray(roleAssignments.scopeId, communityIds));
    await db.delete(commonsCommunityMembers).where(inArray(commonsCommunityMembers.communityId, communityIds));
    await db.delete(commonsCommunities).where(inArray(commonsCommunities.id, communityIds));
  }
  if (userIds.length) {
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
});

describe("RBAC community assignment", () => {
  it("owner can assign moderator role", async () => {
    const res = await callerFor(ownerCtx).rbac.community.assignRole({ communityId, userId: memberId, role: "moderator", reason: "test" });
    expect(res.ok).toBe(true);
  });

  it("member cannot assign roles", async () => {
    await expect(callerFor(memberCtx).rbac.community.assignRole({ communityId, userId: ownerId, role: "member" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("admin cannot appoint owner", async () => {
    await expect(callerFor(adminCtx).rbac.community.assignRole({ communityId, userId: memberId, role: "owner" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("admin cannot appoint admin", async () => {
    await expect(callerFor(adminCtx).rbac.community.assignRole({ communityId, userId: memberId, role: "admin" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("temporary assignment expires and is enforced", async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    await callerFor(ownerCtx).rbac.community.assignRole({ communityId, userId: memberId, role: "moderator", expiresAt: past });
    // hasCommunityRole should now be false due to expiry
    const { hasCommunityRole } = await import("../server/commons/permissions");
    const db2 = db;
    const ok = await hasCommunityRole(db2, communityId, memberId, ["moderator"]);
    expect(ok).toBe(false);
  });

  it("owner cannot be removed when last owner", async () => {
    // demote the only other... actually ownerId is only owner. Try to revoke ownerId via removeMember should fail.
    await expect(callerFor(ownerCtx).rbac.community.revoke({ communityId, userId: ownerId, reason: "test" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("assignment history is recorded", async () => {
    const h = await callerFor(ownerCtx).rbac.community.history({ communityId, limit: 50 });
    expect(h.length).toBeGreaterThan(0);
  });

  it("permission registry lists permissions", async () => {
    const perms = await callerFor(memberCtx).rbac.permissions.list();
    expect(perms.length).toBeGreaterThan(10);
  });

  it("custom role creation validates permissions", async () => {
    await expect(callerFor(ownerCtx).rbac.roles.create({ scopeType: "community", scopeId: communityId, name: "Bad Role", permissions: ["not.a.permission"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("custom role creation succeeds with valid permissions", async () => {
    const res = await callerFor(ownerCtx).rbac.roles.create({ scopeType: "community", scopeId: communityId, name: "Custom Mod", permissions: ["communities.view", "messages.send"] });
    expect(res.id).toBeGreaterThan(0);
  });

  it("platform staff assignment requires admin", async () => {
    await expect(callerFor(memberCtx).rbac.assignments.assign({ principalId: memberId, roleKey: "platform.moderator", scopeType: "platform", reason: "test" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});