import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { makeAdminDb, type AdminDb } from "./testAdminDb";
import { appRouter } from "../server/routers";
import { legalAcceptances, legalDocuments, users } from "../drizzle/schema";
import type { TrpcContext } from "../server/_core/context";

let db: AdminDb;
let pool: ReturnType<typeof makeAdminDb>["pool"];
let userId = 0;

function ctxFor(user: TrpcContext["user"] | null): TrpcContext {
  return {
    user,
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

beforeAll(async () => {
  const admin = makeAdminDb();
  db = admin.db;
  pool = admin.pool;
  const [user] = await db
    .insert(users)
    .values({ openId: `test-legal-${Date.now()}`, name: "Legal Test", role: "user" })
    .returning();
  userId = user.id;
});

afterAll(async () => {
  if (userId) {
    await db.delete(legalAcceptances).where(eq(legalAcceptances.userId, userId));
    await db.delete(users).where(eq(users.id, userId));
  }
  await pool.end();
});

describe("legal acceptance gate", () => {
  it("rejects unauthenticated access to acceptance status", async () => {
    const caller = appRouter.createCaller(ctxFor(null));
    await expect(caller.support.acceptanceStatus()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rejects unauthenticated access to the private library", async () => {
    const caller = appRouter.createCaller(ctxFor(null));
    await expect(caller.support.privateLibrary()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("reports all published policies as unaccepted for a new user", async () => {
    const user = { id: userId, openId: "x", email: null, name: "Legal Test", loginMethod: "email/password", role: "user", isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"];
    const caller = appRouter.createCaller(ctxFor(user));
    const status = await caller.support.acceptanceStatus();
    expect(status.length).toBeGreaterThan(0);
    expect(status.every((item) => item.accepted === false)).toBe(true);
  });

  it("gates the private library until terms are accepted", async () => {
    const user = { id: userId, openId: "x", email: null, name: "Legal Test", loginMethod: "email/password", role: "user", isBot: false, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } as TrpcContext["user"];
    const caller = appRouter.createCaller(ctxFor(user));
    const before = await caller.support.privateLibrary();
    expect(before.requiresTerms).toBe(true);

    const docs = await caller.support.acceptanceStatus();
    for (const doc of docs) {
      await caller.support.accept({ documentId: doc.id });
    }

    const after = await caller.support.privateLibrary();
    expect(after.requiresTerms).toBe(false);
  });

  it("serves all three published policies by slug", async () => {
    for (const slug of ["terms", "privacy", "cookies"] as const) {
      const doc = await appRouter.createCaller(ctxFor(null)).support.legalDocuments({ slug });
      expect(doc).not.toBeNull();
      expect(doc?.slug).toBe(slug);
      expect(doc?.status).toBe("published");
    }
  });
});
