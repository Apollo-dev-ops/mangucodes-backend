import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { getDb } from "../server/db";
import { profiles, users } from "../drizzle/schema";
import { rankItems, runSearch, scoreItem, getSearchMeta } from "../server/search/engine";
import { CATEGORY_CHIPS, TAG_BY_KEY, partitionTags, sortTags, textMatchesKeywords, type ContentType } from "../server/search/taxonomy";
import {
  MAX_SEARCH_HISTORY,
  addHistoryEntry,
  normalizeQuery,
  parseHistory,
  parseListParam,
  removeHistoryEntry,
} from "../lib/search-history";
import { buildResultsHref, buildTagsHref } from "../lib/search-config";

describe("search tag rules", () => {
  it("drops unknown keys and deduplicates", () => {
    const result = partitionTags(["topics:algorithms", "topics:algorithms", "made-up"], []);
    expect(result.include.map((tag) => tag.key)).toEqual(["topics:algorithms"]);
    expect(result.dropped).toEqual(["made-up"]);
  });

  it("never lets a tag sit in both sets: exclusion wins", () => {
    const result = partitionTags(["type:lesson", "difficulty:beginner"], ["type:lesson"]);
    expect(result.include.map((tag) => tag.key)).toEqual(["difficulty:beginner"]);
    expect(result.exclude.map((tag) => tag.key)).toEqual(["type:lesson"]);
  });

  it("matches keywords on token boundaries", () => {
    const java = TAG_BY_KEY["technologies:java"];
    expect(textMatchesKeywords("JavaScript, react", java.keywords)).toBe(false);
    expect(textMatchesKeywords("java, spring", java.keywords)).toBe(true);
    const cpp = TAG_BY_KEY["technologies:cpp"];
    expect(textMatchesKeywords("C++ and python", cpp.keywords)).toBe(true);
  });

  it("sorts by real count or alphabetically", () => {
    const tags = [
      { label: "Zebra", count: 2 },
      { label: "alpha", count: 9 },
      { label: "Beta", count: 5 },
    ];
    expect(sortTags(tags, "popular").map((tag) => tag.label)).toEqual(["alpha", "Beta", "Zebra"]);
    expect(sortTags(tags, "az").map((tag) => tag.label)).toEqual(["alpha", "Beta", "Zebra"]);
    const alphabet = [
      { label: "Web", count: 1 },
      { label: "Algorithms", count: 9 },
      { label: "Data", count: 5 },
    ];
    expect(sortTags(alphabet, "az").map((tag) => tag.label)).toEqual(["Algorithms", "Data", "Web"]);
  });

  it("exposes content type chips that match the server content types", () => {
    expect(CATEGORY_CHIPS[0]).toEqual({ value: "all", label: "All" });
    expect(CATEGORY_CHIPS.map((chip) => chip.value)).toContain("lesson");
    expect(CATEGORY_CHIPS.map((chip) => chip.value)).toContain("member");
  });
});

describe("ranking and deduplication", () => {
  const base = {
    description: "A short description",
    meta: [] as string[],
    tags: [] as string[],
  };
  const make = (id: string, type: ContentType, title: string) => ({ ...base, id, type, title, href: `/x/${id}` });

  it("scores exact and prefix title matches higher than description matches", () => {
    const exact = scoreItem({ ...base, title: "python" }, "python");
    const prefix = scoreItem({ ...base, title: "Python loops" }, "python");
    const body = scoreItem({ ...base, title: "Intro", description: "Learn python today" }, "python");
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(body);
  });

  it("removes duplicate ids and keeps title matches first", () => {
    const items = [
      make("lesson:2", "lesson", "Intro to recursion"),
      make("lesson:1", "lesson", "Recursion basics"),
      make("lesson:2", "lesson", "Intro to recursion"),
    ];
    const ranked = rankItems(items, "recursion");
    expect(ranked).toHaveLength(2);
    expect(ranked[0].title).toBe("Recursion basics");
  });
});

describe("private search history", () => {
  it("adds, deduplicates (case-insensitive) and caps entries", () => {
    let entries = addHistoryEntry([], "  Python   loops ", 1);
    expect(entries).toEqual([{ q: "Python loops", at: 1 }]);
    entries = addHistoryEntry(entries, "python loops", 2);
    expect(entries).toEqual([{ q: "python loops", at: 2 }]);
    for (let i = 0; i < MAX_SEARCH_HISTORY + 4; i += 1) entries = addHistoryEntry(entries, `query ${i}`, 10 + i);
    expect(entries).toHaveLength(MAX_SEARCH_HISTORY);
    expect(entries[0].q).toBe(`query ${MAX_SEARCH_HISTORY + 3}`);
  });

  it("ignores blank queries and removes entries", () => {
    const entries = addHistoryEntry([{ q: "react", at: 1 }], "   ");
    expect(entries).toHaveLength(1);
    expect(removeHistoryEntry(entries, "REACT")).toEqual([]);
  });

  it("parses stored JSON safely", () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory("not json")).toEqual([]);
    expect(parseHistory(JSON.stringify([{ q: "arrays", at: 5 }, "old-style", { nope: true }]))).toEqual([
      { q: "arrays", at: 5 },
      { q: "old-style", at: 0 },
    ]);
  });

  it("normalises queries and route list params", () => {
    expect(normalizeQuery("  a   b  ")).toBe("a b");
    expect(parseListParam("topics:algorithms, type:lesson,topics:algorithms")).toEqual(["topics:algorithms", "type:lesson"]);
  });
});

describe("search routes", () => {
  it("builds results and tag routes with encoded filters", () => {
    expect(buildResultsHref({ q: "python", include: ["type:lesson"], exclude: ["difficulty:advanced"] })).toBe(
      "/search/results?q=python&include=type%3Alesson&exclude=difficulty%3Aadvanced",
    );
    expect(buildTagsHref({ include: ["type:lesson"], q: "web" })).toBe("/search/tags?q=web&include=type%3Alesson");
  });
});

/* ------------------------------------------------------- real database tests */

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
let privateUserId = 0;
const privateName = `Zqprivate${Date.now()}`;
const privateUsername = `zqprivate-${Date.now()}`;

beforeAll(async () => {
  db = (await getDb())!;
  if (!db) throw new Error("no database");
  const [user] = await db
    .insert(users)
    .values({ openId: `test-search-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: privateName, role: "user" })
    .returning();
  privateUserId = user.id;
  await db.insert(profiles).values({ userId: user.id, displayName: privateName, username: privateUsername, avatar: "bot", isPrivate: true, interests: "python" });
});

afterAll(async () => {
  if (!db || !privateUserId) return;
  await db.delete(profiles).where(eq(profiles.userId, privateUserId));
  await db.delete(users).where(eq(users.id, privateUserId));
});

describe("search engine (real database)", () => {
  it("returns normalised results with real counts", async () => {
    const result = await runSearch(db, { q: "python", page: 1, limit: 5 });
    expect(result.partial).toBe(false);
    expect(result.total).toBeGreaterThan(0);
    expect(result.counts.all).toBe(result.total);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.length).toBeLessThanOrEqual(5);
    for (const item of result.items) {
      expect(item.href.startsWith("/")).toBe(true);
      expect(item.title.length).toBeGreaterThan(0);
    }
  });

  it("applies include and exclude tags and keeps sets disjoint", async () => {
    const result = await runSearch(db, {
      q: "",
      include: ["difficulty:beginner", "difficulty:beginner"],
      exclude: ["difficulty:beginner", "difficulty:advanced"],
      contentType: "problem",
      page: 1,
      limit: 5,
    });
    expect(result.include).toEqual([]);
    expect(result.exclude).toEqual(["difficulty:beginner", "difficulty:advanced"]);
    expect(result.items.some((item) => /beginner/i.test(item.meta.join(" ")))).toBe(false);
    expect(result.items.some((item) => /advanced/i.test(item.meta.join(" ")))).toBe(false);

    const onlyBeginner = await runSearch(db, { q: "", include: ["difficulty:beginner"], contentType: "problem", page: 1, limit: 5 });
    expect(onlyBeginner.total).toBeGreaterThan(0);
    expect(onlyBeginner.items.every((item) => item.meta.some((part) => /beginner/i.test(part)))).toBe(true);
  });

  it("returns an empty result set for a query with no matches and for an empty request", async () => {
    const none = await runSearch(db, { q: "zzzznothingmatchesthis", page: 1, limit: 5 });
    expect(none.total).toBe(0);
    expect(none.items).toEqual([]);
    expect(none.pages).toBe(1);
    const blank = await runSearch(db, { q: "", page: 1, limit: 5 });
    expect(blank.total).toBe(0);
  });

  it("never returns private member profiles", async () => {
    const result = await runSearch(db, { q: privateName, contentType: "member", page: 1, limit: 10 });
    expect(result.items.some((item) => item.type === "member")).toBe(false);
    expect(result.total).toBe(0);
  });

  it("computes tag counts and popular terms from real content", async () => {
    const meta = await getSearchMeta(db);
    expect(meta.categories.map((category) => category.key)).toEqual(["topics", "technologies", "difficulty", "contentTypes"]);
    const contentTypes = meta.categories.find((category) => category.key === "contentTypes");
    expect(contentTypes?.tags.every((tag) => tag.count >= 0)).toBe(true);
    expect(meta.popular.length).toBeGreaterThan(0);
    for (const term of meta.popular) expect(term.count).toBeGreaterThan(0);
  });

  it("handles the legacy search query shape without private messages", async () => {
    const legacy = await runSearch(db, { q: "the", contentType: "post", page: 1, limit: 3 });
    expect(legacy.items.every((item) => item.type === "post")).toBe(true);
  });
});
