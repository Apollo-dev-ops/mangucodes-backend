import { describe, expect, it } from "vitest";
import { afterAll, beforeAll } from "vitest";
import { eq, inArray } from "drizzle-orm";

import { getDb } from "../server/db";
import { profiles, users } from "../drizzle/schema";
import {
  isValidAdmissionNumber,
  normalizeAdmissionNumber,
  permittedGraduationYears,
  admissionNumberError,
} from "../shared/admission-number";

describe("admission number validation", () => {
  const now = new Date("2026-12-25T00:00:00.000Z");

  it("accepts the documented example", () => {
    expect(isValidAdmissionNumber("27+1138", now)).toBe(true);
  });

  it("normalizes surrounding whitespace", () => {
    expect(normalizeAdmissionNumber("  27+1138  ")).toBe("27+1138");
  });

  it("rejects malformed values", () => {
    for (const value of ["271138", "27-1138", "27+113", "27+11389", "ab+1234"]) {
      expect(isValidAdmissionNumber(value, now)).toBe(false);
    }
  });

  it("rejects graduation years below the permitted minimum", () => {
    expect(isValidAdmissionNumber("26+1138", now)).toBe(false);
    expect(admissionNumberError("26+1138", now)).toContain("before");
  });

  it("rejects years outside the four-year window", () => {
    expect(isValidAdmissionNumber("31+1138", now)).toBe(false);
  });

  it("derives four consecutive years from the current year", () => {
    expect(permittedGraduationYears(now)).toEqual([2027, 2028, 2029, 2030]);
  });
});

describe("admission number uniqueness", () => {
  let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
  const userIds: number[] = [];

  beforeAll(async () => {
    db = (await getDb())!;
  });

  afterAll(async () => {
    if (!db || userIds.length === 0) return;
    await db.delete(profiles).where(inArray(profiles.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  });

  it("enforces uniqueness in the database", async () => {
    const [firstUser] = await db.insert(users).values({ openId: `adm-${Date.now()}-1`, name: "First", role: "user" }).returning();
    const [secondUser] = await db.insert(users).values({ openId: `adm-${Date.now()}-2`, name: "Second", role: "user" }).returning();
    userIds.push(firstUser.id, secondUser.id);

    await db.insert(profiles).values({ userId: firstUser.id, displayName: "First", username: `first_${Date.now()}`, admissionNumber: "28+0001", onboarded: true });

    await expect(
      db.insert(profiles).values({ userId: secondUser.id, displayName: "Second", username: `second_${Date.now()}`, admissionNumber: "28+0001", onboarded: true }),
    ).rejects.toThrow();
  });
});