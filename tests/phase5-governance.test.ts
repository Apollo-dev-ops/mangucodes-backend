import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import {
  channels,
  commonsCommunities,
  commonsCommunityMembers,
  moderationActions,
  moderationAppeals,
  moderationReports,
  users,
} from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

let db: AdminDb;
const userIds: number[] = [];
const communityIds: number[] = [];
const channelIds: number[] = [];
const reportIds: number[] = [];

let ownerId = 0;
let moderatorId = 0;
let memberId = 0;
let outsiderId = 0;
let adminId = 0;

const ctxFor = (id: number, role: "user" | "admin" = "user") =>
  ({
    user: {
      id,
      openId: `phase5-${id}`,
      email: `phase5-${id}@example.test`,
      name: `Phase5 ${id}`,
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
    .values({ openId: `phase5-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, role })
    .returning();
  userIds.push(user.id);
  return user.id;
}

beforeAll(async () => {
  const setup = makeAdminDb();
  db = setup.db;
  ownerId = await makeUser("Owner");
  moderatorId = await makeUser("Moderator");
  memberId = await makeUser("Member");
  outsiderId = await makeUser("Outsider");
  adminId = await makeUser("Admin", "admin");
});

afterAll(async () => {
  if (!db) return;
  if (reportIds.length) {
    await db.delete(moderationAppeals).where(inArray(moderationAppeals.reportId, reportIds));
    await db.delete(moderationActions).where(inArray(moderationActions.reportId, reportIds));
    await db.delete(moderationReports).where(inArray(moderationReports.id, reportIds));
  }
  if (channelIds.length) await db.delete(channels).where(inArray(channels.id, channelIds));
  if (communityIds.length) {
    await db.delete(commonsCommunityMembers).where(inArray(commonsCommunityMembers.communityId, communityIds));
    await db.delete(commonsCommunities).where(inArray(commonsCommunities.id, communityIds));
  }
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
});

describe("Phase 5 governance: community home, scopes, moderation and appeals", () => {
  it("lets the owner publish guidelines and announcements and blocks a member", async () => {
    const [community] = await db
      .insert(commonsCommunities)
      .values({ name: "Phase5 Home", slug: `phase5-home-${Date.now()}`, visibility: "public" })
      .returning();
    communityIds.push(community.id);
    await db.insert(commonsCommunityMembers).values([
      { communityId: community.id, userId: ownerId, role: "owner", status: "active" },
      { communityId: community.id, userId: moderatorId, role: "moderator", status: "active" },
      { communityId: community.id, userId: memberId, role: "member", status: "active" },
    ]);

    const ownerCaller = appRouter.createCaller(ctxFor(ownerId));
    await ownerCaller.commons.communities.updateHome({
      communityId: community.id,
      guidelines: "Be kind and share sources.",
      announcements: [{ title: "Welcome", body: "First community meeting on Friday." }],
    });
    await expect(
      appRouter.createCaller(ctxFor(memberId)).commons.communities.updateHome({ communityId: community.id, guidelines: "Hijack" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const home = await appRouter.createCaller(ctxFor(outsiderId)).commons.communities.home({ communityId: community.id });
    expect(home.community.guidelines).toBe("Be kind and share sources.");
    expect(home.community.announcements).toEqual([{ title: "Welcome", body: "First community meeting on Friday." }]);
    expect(home.memberCount).toBe(3);
    expect(home.canManage).toBe(false);

    const ownerHome = await ownerCaller.commons.communities.home({ communityId: community.id });
    expect(ownerHome.canManage).toBe(true);
  });

  it("enforces community and platform channel creation scopes", async () => {
    const [community] = await db
      .insert(commonsCommunities)
      .values({ name: "Phase5 Channels", slug: `phase5-channels-${Date.now()}`, visibility: "private" })
      .returning();
    communityIds.push(community.id);
    await db.insert(commonsCommunityMembers).values([
      { communityId: community.id, userId: ownerId, role: "owner", status: "active" },
      { communityId: community.id, userId: memberId, role: "member", status: "active" },
    ]);

    const ownerCaller = appRouter.createCaller(ctxFor(ownerId));
    const created = await ownerCaller.commons.channels.create({ name: "Scoped", slug: `phase5-scoped-${Date.now()}`, communityId: community.id });
    channelIds.push(created.id);

    await expect(
      appRouter.createCaller(ctxFor(memberId)).commons.channels.create({ name: "No", slug: `phase5-no-${Date.now()}`, communityId: community.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      appRouter.createCaller(ctxFor(memberId)).commons.channels.create({ name: "Global", slug: `phase5-global-${Date.now()}` }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const adminCreated = await appRouter.createCaller(ctxFor(adminId, "admin")).commons.channels.create({ name: "Global admin", slug: `phase5-global-admin-${Date.now()}` });
    channelIds.push(adminCreated.id);

    const privateHome = appRouter.createCaller(ctxFor(memberId)).commons.communities.home({ communityId: community.id });
    await expect(privateHome).resolves.toBeTruthy();
    await expect(
      appRouter.createCaller(ctxFor(outsiderId)).commons.communities.home({ communityId: community.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("runs community moderation, member appeals and moderator appeal decisions", async () => {
    const [community] = await db
      .insert(commonsCommunities)
      .values({ name: "Phase5 Moderation", slug: `phase5-mod-${Date.now()}`, visibility: "private" })
      .returning();
    communityIds.push(community.id);
    await db.insert(commonsCommunityMembers).values([
      { communityId: community.id, userId: ownerId, role: "owner", status: "active" },
      { communityId: community.id, userId: moderatorId, role: "moderator", status: "active" },
      { communityId: community.id, userId: memberId, role: "member", status: "active" },
    ]);

    const memberCaller = appRouter.createCaller(ctxFor(memberId));
    const moderatorCaller = appRouter.createCaller(ctxFor(moderatorId));
    const outsiderCaller = appRouter.createCaller(ctxFor(outsiderId));

    await expect(
      outsiderCaller.commons.moderation.report({ targetType: "community", targetId: community.id, reason: "No access" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const report = await memberCaller.commons.moderation.report({
      targetType: "community",
      targetId: community.id,
      reason: "Spam in the community feed",
    });
    reportIds.push(report.id);
    const [row] = await db.select().from(moderationReports).where(inArray(moderationReports.id, [report.id]));
    expect(row.communityId).toBe(community.id);

    await expect(
      memberCaller.commons.communities.managedModeration(),
    ).resolves.toEqual([]);
    const moderatorCommunities = await moderatorCaller.commons.communities.managedModeration();
    expect(moderatorCommunities.some((item: any) => item.id === community.id)).toBe(true);

    const queue = await moderatorCaller.commons.moderation.listCommunity({ communityId: community.id });
    expect(queue.some((item: any) => item.id === report.id)).toBe(true);
    await expect(memberCaller.commons.moderation.listCommunity({ communityId: community.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(outsiderCaller.commons.moderation.listCommunity({ communityId: community.id })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      memberCaller.commons.moderation.resolveCommunity({ reportId: report.id, action: "warn", reason: "Not allowed" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await moderatorCaller.commons.moderation.resolveCommunity({ reportId: report.id, action: "warn", scope: "community", reason: "Reviewed by moderator" });

    const myReports = await memberCaller.commons.moderation.myReports();
    expect(myReports.find((item: any) => item.id === report.id)?.status).toBe("resolved");

    const appeal = await memberCaller.commons.moderation.appeal({ reportId: report.id, reason: "I want a second review" });
    await expect(
      memberCaller.commons.moderation.appeal({ reportId: report.id, reason: "Duplicate appeal" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      outsiderCaller.commons.moderation.appeal({ reportId: report.id, reason: "Not my report" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const appeals = await moderatorCaller.commons.moderation.appeals({ communityId: community.id });
    expect(appeals.some((item: any) => item.id === appeal.id && item.report?.id === report.id)).toBe(true);
    await expect(
      memberCaller.commons.moderation.appeals({ communityId: community.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      memberCaller.commons.moderation.resolveAppeal({ appealId: appeal.id, status: "overturned" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await moderatorCaller.commons.moderation.resolveAppeal({ appealId: appeal.id, status: "overturned", note: "Second look agreed" });
    const myAfter = await memberCaller.commons.moderation.myReports();
    expect(myAfter.find((item: any) => item.id === report.id)?.appeal?.status).toBe("overturned");

    await expect(
      moderatorCaller.commons.moderation.audit(),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const adminReports = await appRouter.createCaller(ctxFor(adminId, "admin")).commons.moderation.list();
    expect(adminReports.some((item: any) => item.id === report.id)).toBe(true);
  });
});
