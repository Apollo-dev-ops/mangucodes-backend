/**
 * Approved knowledge retrieval for Miko.
 *
 * Only rows an administrator marked `verified` are read. Ranking uses the same
 * embedding service as the knowledge screen, so the stored embedding model is
 * kept and a local fallback stays labelled `local-hash-v1`. Content is cut to a
 * small snippet before it reaches the prompt.
 */

import { eq } from "drizzle-orm";
import { getDb } from "../../db";
import { knowledgeDocuments } from "../../../drizzle/schema";
import { rankByEmbedding } from "../../embeddings";

export type KnowledgeSnippet = { id: number; title: string; content: string; embeddingModel: string | null };

const MAX_DOCUMENTS = 200;
const MAX_SNIPPET_CHARS = 1200;

export async function retrieveKnowledgeDocuments(query: string, limit = 3): Promise<KnowledgeSnippet[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      id: knowledgeDocuments.id,
      title: knowledgeDocuments.title,
      content: knowledgeDocuments.content,
      embedding: knowledgeDocuments.embedding,
      embeddingModel: knowledgeDocuments.embeddingModel,
    })
    .from(knowledgeDocuments)
    .where(eq(knowledgeDocuments.verified, true))
    .limit(MAX_DOCUMENTS);

  if (rows.length === 0) return [];

  const docs = rows.map((row) => ({
    id: row.id,
    title: row.title,
    content: row.content,
    embedding: Array.isArray(row.embedding) ? (row.embedding as number[]) : null,
    embeddingModel: row.embeddingModel,
  }));

  let ranked = docs.slice(0, limit);
  try {
    const order = await rankByEmbedding(query, docs, limit);
    const byId = new Map(docs.map((doc) => [doc.id, doc]));
    ranked = order.map((row) => byId.get(row.id)).filter((row): row is (typeof docs)[number] => Boolean(row));
  } catch {
    // Retrieval must never stop a chat turn.
  }

  return ranked.map((doc) => ({
    id: doc.id,
    title: doc.title,
    content: doc.content.replace(/\s+/g, " ").trim().slice(0, MAX_SNIPPET_CHARS),
    embeddingModel: doc.embeddingModel,
  }));
}
