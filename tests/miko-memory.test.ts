import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

import { getDb } from "../server/db";
import {
  addMemory,
  clearMemories,
  deleteMemory,
  isMemoryEnabled,
  listMemories,
  memoryLinesForContext,
  setMemoryEnabled,
} from "../server/miko/memory";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

const USER = 611;
const OTHER = 612;

function makeCtx(id: number | null): TrpcContext {
  const user = id
    ? ({
        id,
        openId: `open-${id}`,
        email: `u${id}@example.com`,
        name: "Test user",
        loginMethod: "email/password",
        role: "user",
        isBot: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      } as TrpcContext["user"])
    : null;
  return {
    user,
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

async function clean() {
  const db = await getDb();
  if (!db) return;
  await db.execute(sql`delete from miko_memories where "userId" in (${USER}, ${OTHER})`);
  await db.execute(sql`delete from miko_preferences where "userId" in (${USER}, ${OTHER})`);
}

beforeEach(clean);
afterAll(clean);

describe("Miko memory store", () => {
  it("saves, lists and removes a memory for its owner only", async () => {
    const db = await getDb();
    if (!db) return;
    const saved = await addMemory(USER, "  I learn best with small examples.  ");
    expect(saved?.content).toBe("I learn best with small examples.");

    expect((await listMemories(USER)).length).toBe(1);
    expect((await listMemories(OTHER)).length).toBe(0);

    expect(saved ? await deleteMemory(OTHER, saved.id) : false).toBe(false);
    expect(saved ? await deleteMemory(USER, saved.id) : true).toBe(true);
    expect((await listMemories(USER)).length).toBe(0);
  });

  it("clears only one user's memories", async () => {
    const db = await getDb();
    if (!db) return;
    await addMemory(USER, "Prefers TypeScript.");
    await addMemory(OTHER, "Prefers Python.");
    await clearMemories(USER);
    expect((await listMemories(USER)).length).toBe(0);
    expect((await listMemories(OTHER)).length).toBe(1);
  });

  it("sends no memory lines when the user turns memory off", async () => {
    const db = await getDb();
    if (!db) return;
    await addMemory(USER, "Uses a 13 inch laptop.");
    expect(await isMemoryEnabled(USER)).toBe(true);
    expect(await memoryLinesForContext(USER)).toEqual(["Uses a 13 inch laptop."]);

    await setMemoryEnabled(USER, false);
    expect(await isMemoryEnabled(USER)).toBe(false);
    expect(await memoryLinesForContext(USER)).toEqual([]);

    // Turning it back on restores the saved rows: nothing was deleted.
    await setMemoryEnabled(USER, true);
    expect(await memoryLinesForContext(USER)).toEqual(["Uses a 13 inch laptop."]);
  });

  it("refuses a memory of another user through the router", async () => {
    const db = await getDb();
    if (!db) return;
    const saved = await addMemory(USER, "Works on a big project.");
    if (!saved) return;
    const other = appRouter.createCaller(makeCtx(OTHER));
    await expect(other.miko.memory.remove({ id: saved.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const anonymous = appRouter.createCaller(makeCtx(null));
    await expect(anonymous.miko.memory.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("never lists a chat file target without a Miko conversation", async () => {
    const db = await getDb();
    if (!db) return;
    const caller = appRouter.createCaller(makeCtx(USER));
    const rows = await caller.attachments.list({ targetType: "miko", targetId: 999999 });
    expect(rows).toEqual([]);
  });
});
