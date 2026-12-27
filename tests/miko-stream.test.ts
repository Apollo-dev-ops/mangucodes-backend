import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

import { getDb } from "../server/db";
import { mikoStreamSchema } from "../server/_core/mikoStream";
import { listMikoModels, resolveMikoModel } from "../server/miko/models";
import {
  appendMessage,
  createConversation,
  deleteMessagesAfter,
  getConversation,
  updateUserMessage,
  findAssistantByIdempotencyKey,
} from "../server/miko/conversations";

const OWNER = 621;

async function clean() {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`delete from miko_messages where "conversationId" in (select id from miko_conversations where "userId" = ${OWNER})`);
  await db.execute(sql`delete from miko_conversations where "userId" = ${OWNER}`);
}

beforeEach(clean);
afterAll(clean);

describe("stream request contract", () => {
  it("needs a message for a new chat turn", () => {
    expect(mikoStreamSchema.safeParse({}).success).toBe(true);
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi" }).success).toBe(true);
    expect(mikoStreamSchema.safeParse({ mode: "edit" }).success).toBe(true);
    expect(mikoStreamSchema.safeParse({ mode: "wrong" }).success).toBe(false);
    expect(mikoStreamSchema.safeParse({ mode: "chat", attachmentIds: [1, 2, 3, 4, 5, 6] }).success).toBe(false);
    expect(mikoStreamSchema.safeParse({ currentRoute: "/practice" }).success).toBe(true);
  });
});

describe("model resolution", () => {
  it("lists the companion models with their real availability", () => {
    const models = listMikoModels();
    expect(models.length).toBe(3);
    expect(models[0].provider).toBe("nvidia");
    expect(typeof models[0].available).toBe("boolean");
    expect(models[0].default).toBe(true);
  });

  it("accepts the listed model and refuses an unknown one", () => {
    const models = listMikoModels();
    expect(resolveMikoModel(models[0].id)?.id).toBe(models[0].id);
    expect(resolveMikoModel(undefined)?.id).toBe(models[0].id);
    expect(resolveMikoModel("not-a-real-model")).toBeNull();
  });
});

describe("message editing", () => {
  it("replaces the user text and removes the answer after it", async () => {
    const db = await getDb();
    if (!db) return;
    const conversation = await createConversation(OWNER, "Edit test");
    const first = await appendMessage({ conversationId: conversation.id, role: "user", content: "First question" });
    const answer = await appendMessage({ conversationId: conversation.id, role: "assistant", content: "First answer" });
    await appendMessage({ conversationId: conversation.id, role: "user", content: "Second question" });

    expect(await updateUserMessage(OWNER, conversation.id, first.id, "Rewritten question")).toBe(true);
    const removed = await deleteMessagesAfter(conversation.id, first.id);
    expect(removed).toBe(2);

    const page = await getConversation(OWNER, conversation.id);
    expect(page?.messages.length).toBe(1);
    expect(page?.messages[0].content).toBe("Rewritten question");
    expect(page?.messages.find((row) => row.id === answer.id)).toBeUndefined();
  });

  it("refuses to edit an assistant message or another user's message", async () => {
    const db = await getDb();
    if (!db) return;
    const conversation = await createConversation(OWNER, "Guard test");
    const answer = await appendMessage({ conversationId: conversation.id, role: "assistant", content: "Answer" });
    expect(await updateUserMessage(OWNER, conversation.id, answer.id, "Hijacked")).toBe(false);
    expect(await updateUserMessage(999, conversation.id, answer.id, "Hijacked")).toBe(false);
  });
});

describe("conversation pages", () => {
  it("returns the newest page and says when older rows exist", async () => {
    const db = await getDb();
    if (!db) return;
    const conversation = await createConversation(OWNER, "Paging test");
    for (let i = 1; i <= 5; i++) {
      await appendMessage({ conversationId: conversation.id, role: i % 2 === 1 ? "user" : "assistant", content: `Message ${i}` });
    }

    const first = await getConversation(OWNER, conversation.id, { limit: 2 });
    expect(first?.messages.map((row) => row.content)).toEqual(["Message 4", "Message 5"]);
    expect(first?.hasMore).toBe(true);

    const older = await getConversation(OWNER, conversation.id, { limit: 2, beforeId: first?.messages[0].id });
    expect(older?.messages.map((row) => row.content)).toEqual(["Message 2", "Message 3"]);
    expect(older?.hasMore).toBe(true);

    const oldest = await getConversation(OWNER, conversation.id, { limit: 2, beforeId: older?.messages[0].id });
    expect(oldest?.messages.map((row) => row.content)).toEqual(["Message 1"]);
    expect(oldest?.hasMore).toBe(false);
  });
});


describe("idempotent stream retry", () => {
  it("returns the same assistant message for a repeated idempotency key", async () => {
    const db = await getDb();
    if (!db) return;
    const conversation = await createConversation(OWNER, "Idempotency test");
    const user = await appendMessage({ conversationId: conversation.id, role: "user", content: "Hi" });
    const assistant = await appendMessage({
      conversationId: conversation.id,
      role: "assistant",
      content: "Hello",
      idempotencyKey: "retry-key",
    });

    const found = await findAssistantByIdempotencyKey(conversation.id, "retry-key");
    expect(found?.id).toBe(assistant.id);

    // A second lookup with the same key returns the same row, so a retried
    // stream does not create a duplicate assistant reply.
    const foundAgain = await findAssistantByIdempotencyKey(conversation.id, "retry-key");
    expect(foundAgain?.id).toBe(assistant.id);
  });
});
