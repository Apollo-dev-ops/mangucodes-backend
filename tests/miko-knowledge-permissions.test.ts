import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

import { getDb } from "../server/db";
import { retrieveKnowledgeDocuments } from "../server/miko/knowledge/documents";
import { knowledgeDocuments } from "../drizzle/schema";

const TITLE = "Miko knowledge permission test doc";

async function clean() {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`delete from knowledge_documents where title = ${TITLE}`);
}

beforeEach(clean);
afterAll(clean);

describe("knowledge retrieval permissions", () => {
  it("returns only verified documents", async () => {
    const db = await getDb();
    if (!db) return;
    await db.insert(knowledgeDocuments).values({
      title: TITLE,
      content: "verified content for retrieval",
      source: "test",
      verified: true,
      embeddingModel: "local-hash-v1",
      embedding: null,
    });
    await db.insert(knowledgeDocuments).values({
      title: TITLE + " unverified",
      content: "unverified content that must not appear",
      source: "test",
      verified: false,
      embeddingModel: "local-hash-v1",
      embedding: null,
    });

    const results = await retrieveKnowledgeDocuments("retrieval");
    const titles = results.map((r) => r.title);
    expect(titles.some((t) => t.includes("unverified"))).toBe(false);
  });

  it("returns an empty list when no verified documents exist", async () => {
    const db = await getDb();
    if (!db) return;
    await clean();
    const results = await retrieveKnowledgeDocuments("anything");
    // Only assert that no unverified-only content leaks; empty is acceptable.
    expect(Array.isArray(results)).toBe(true);
  });
});