import { describe, expect, it, vi } from "vitest";

vi.mock("../server/db", () => ({ getDb: vi.fn() }));

import { getDb } from "../server/db";
import { conversations, conversationMembers, messages } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

type Row = Record<string, unknown>;

/**
 * A fake Drizzle db that answers `select` from per-table queues. No database is
 * needed, so this test can drive the real messages.send mutation anywhere.
 */
function fakeDb(rows: { conversations?: Row[][]; conversationMembers?: Row[][] }) {
  const queue = new Map<unknown, Row[][]>();
  queue.set(conversations, rows.conversations ?? []);
  queue.set(conversationMembers, rows.conversationMembers ?? []);

  const select = vi.fn(() => ({
    from: (table: unknown) => ({
      where: () => {
        const next = () => Promise.resolve(queue.get(table)?.shift() ?? []);
        return {
          limit: () => next(),
          then: (resolve: (value: Row[]) => unknown, reject: (reason: unknown) => unknown) => next().then(resolve, reject),
        };
      },
    }),
  }));

  const values = vi.fn((table: unknown) => ({
    returning: async () => [{ id: table === messages ? 501 : 1 }],
    onConflictDoNothing: async () => undefined,
  }));
  const insert = vi.fn((table: unknown) => ({ values: () => values(table) }));

  return { db: { select, insert } as never, select, insert, values };
}

function makeCtx(id: number): TrpcContext {
  return {
    user: {
      id,
      openId: `user-${id}`,
      email: `user${id}@example.test`,
      name: `User ${id}`,
      loginMethod: "email/password",
      role: "user",
      isBot: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    } as TrpcContext["user"],
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

const sender = 1;
const recipient = 2;

describe("messages.send on a declined direct request", () => {
  it("rejects the sender through the real mutation and writes no message", async () => {
    const fake = fakeDb({
      conversations: [[{ id: 10, kind: "direct", channelId: null }]],
      conversationMembers: [
        [{ requestStatus: "accepted" }],
        [{ requestStatus: "declined" }],
      ],
    });
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const caller = appRouter.createCaller(makeCtx(sender));
    await expect(caller.commons.messages.send({ conversationId: 10, content: "Hello again" }))
      .rejects.toMatchObject({ code: "FORBIDDEN", message: "This person declined your message request." });

    expect(fake.insert).not.toHaveBeenCalled();
  });

  it("allows the sender when the other member accepted", async () => {
    const fake = fakeDb({
      conversations: [[{ id: 11, kind: "direct", channelId: null }]],
      conversationMembers: [[{ requestStatus: "accepted" }], []],
    });
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const caller = appRouter.createCaller(makeCtx(sender));
    await expect(caller.commons.messages.send({ conversationId: 11, content: "Hello" }))
      .resolves.toEqual({ id: 501 });
    expect(fake.insert).toHaveBeenCalled();
  });

  it("keeps a group conversation writable when one member declined", async () => {
    const fake = fakeDb({
      conversations: [[{ id: 12, kind: "group", channelId: null }]],
      conversationMembers: [
        [{ requestStatus: "accepted" }],
        [{ requestStatus: "declined" }],
      ],
    });
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const caller = appRouter.createCaller(makeCtx(sender));
    await expect(caller.commons.messages.send({ conversationId: 12, content: "Group note" }))
      .resolves.toEqual({ id: 501 });
  });

  it("reports the decline only for a direct conversation", async () => {
    const direct = fakeDb({
      conversations: [[{ id: 14, kind: "direct", channelId: null }], [{ id: 14, kind: "direct", channelId: null }]],
      conversationMembers: [[{ requestStatus: "accepted" }], [{ id: 9 }]],
    });
    vi.mocked(getDb).mockResolvedValue(direct.db);
    await expect(appRouter.createCaller(makeCtx(sender)).commons.conversations.requestState({ conversationId: 14 }))
      .resolves.toEqual({ declinedByOther: true });

    const group = fakeDb({
      conversations: [[{ id: 15, kind: "group", channelId: null }], [{ id: 15, kind: "group", channelId: null }]],
      conversationMembers: [[{ requestStatus: "accepted" }]],
    });
    vi.mocked(getDb).mockResolvedValue(group.db);
    await expect(appRouter.createCaller(makeCtx(sender)).commons.conversations.requestState({ conversationId: 15 }))
      .resolves.toEqual({ declinedByOther: false });
  });

  it("rejects the recipient whose own request was declined", async () => {
    const fake = fakeDb({
      conversations: [[{ id: 13, kind: "direct", channelId: null }]],
      conversationMembers: [[{ requestStatus: "declined" }]],
    });
    vi.mocked(getDb).mockResolvedValue(fake.db);

    const caller = appRouter.createCaller(makeCtx(recipient));
    await expect(caller.commons.messages.send({ conversationId: 13, content: "Back" }))
      .rejects.toMatchObject({ code: "FORBIDDEN", message: "This message request was declined." });
    expect(fake.insert).not.toHaveBeenCalled();
  });
});
