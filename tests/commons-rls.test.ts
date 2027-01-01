import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

const ADMIN_URL = process.env.DATABASE_URL!;
const USER_A = 920001;
const USER_B = 920002;

let admin: pg.Client;
let app: pg.Client;

async function setupAppClient() {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect();
  await c.query("SET ROLE mangucodes_app");
  return c;
}

async function asUser<T>(userId: number, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  await app.query("SELECT set_config('app.user_id', $1, true)", [String(userId)]);
  try {
    const r = await fn(app);
    await app.query("COMMIT");
    return r;
  } catch (e) {
    await app.query("ROLLBACK");
    throw e;
  }
}

async function asService<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  await app.query("BEGIN");
  await app.query("SELECT set_config('app.service', 'on', true)");
  try {
    const r = await fn(app);
    await app.query("COMMIT");
    return r;
  } catch (e) {
    await app.query("ROLLBACK");
    throw e;
  }
}

beforeAll(async () => {
  admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  // clean
  await admin.query("DELETE FROM public.commons_saved_items WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
  await admin.query("DELETE FROM public.commons_typing_indicators WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
  await admin.query("DELETE FROM public.commons_user_blocks WHERE \"blockerId\" IN ($1,$2) OR \"blockedId\" IN ($1,$2)", [USER_A, USER_B]);
  await admin.query("DELETE FROM public.support_tickets WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
  // seed
  await admin.query("INSERT INTO public.commons_saved_items (\"userId\", \"messageId\") VALUES ($1, 1), ($2, 2)", [USER_A, USER_B]);
  await admin.query("INSERT INTO public.commons_typing_indicators (\"userId\", \"conversationId\") VALUES ($1, 1), ($2, 1)", [USER_A, USER_B]);
  await admin.query("INSERT INTO public.commons_user_blocks (\"blockerId\", \"blockedId\") VALUES ($1, $2)", [USER_A, USER_B]);
  await admin.query("INSERT INTO public.support_tickets (\"userId\", subject, category, description) VALUES ($1, 'a', 'security', 'a'), ($2, 'b', 'security', 'b')", [USER_A, USER_B]);
  app = await setupAppClient();
});

afterAll(async () => {
  await admin.query("DELETE FROM public.commons_saved_items WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
  await admin.query("DELETE FROM public.commons_typing_indicators WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
  await admin.query("DELETE FROM public.commons_user_blocks WHERE \"blockerId\" IN ($1,$2) OR \"blockedId\" IN ($1,$2)", [USER_A, USER_B]);
  await admin.query("DELETE FROM public.support_tickets WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
  await app.end();
  await admin.end();
});

describe("commons RLS policies", () => {
  it("owner-access table returns only the signed-in user's rows", async () => {
    const rowsA = await asUser(USER_A, async (c) => {
      const r = await c.query("SELECT \"userId\" FROM public.commons_saved_items");
      return r.rows;
    });
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0].userId).toBe(USER_A);

    const rowsB = await asUser(USER_B, async (c) => {
      const r = await c.query("SELECT \"userId\" FROM public.commons_saved_items");
      return r.rows;
    });
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0].userId).toBe(USER_B);
  });

  it("owner-access table allows service reads of all rows", async () => {
    const rows = await asService(async (c) => {
      const r = await c.query("SELECT \"userId\" FROM public.commons_saved_items ORDER BY \"userId\"");
      return r.rows;
    });
    expect(rows).toHaveLength(2);
  });

  it("typing indicators isolated per user", async () => {
    const rowsA = await asUser(USER_A, async (c) => {
      const r = await c.query("SELECT \"userId\" FROM public.commons_typing_indicators");
      return r.rows;
    });
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0].userId).toBe(USER_A);
  });

  it("user blocks visible to either party", async () => {
    const rowsA = await asUser(USER_A, async (c) => {
      const r = await c.query("SELECT \"blockerId\", \"blockedId\" FROM public.commons_user_blocks");
      return r.rows;
    });
    expect(rowsA).toHaveLength(1);
    const rowsB = await asUser(USER_B, async (c) => {
      const r = await c.query("SELECT \"blockerId\", \"blockedId\" FROM public.commons_user_blocks");
      return r.rows;
    });
    expect(rowsB).toHaveLength(1);
  });

  it("support tickets isolated per user", async () => {
    const rowsA = await asUser(USER_A, async (c) => {
      const r = await c.query("SELECT \"userId\" FROM public.support_tickets");
      return r.rows;
    });
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0].userId).toBe(USER_A);
  });

  it("no user context returns zero rows (fail closed)", async () => {
    await app.query("BEGIN");
    // no set_config
    const r = await app.query("SELECT count(*)::int AS c FROM public.commons_saved_items WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
    await app.query("ROLLBACK");
    expect(r.rows[0].c).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Membership-scoped RLS for the 13 shared-content commons tables (Phase 2).
// ---------------------------------------------------------------------------
describe("commons membership-scoped RLS", () => {
  const COMM_A = "rls-test-comm-a";
  const COMM_B = "rls-test-comm-b";
  let commAId = 0;
  let commBId = 0;
  let channelAId = 0;
  let channelBId = 0;
  let convAId = 0;
  let convBId = 0;
  let msgAId = 0;
  let msgBId = 0;

  beforeAll(async () => {
    // clean any prior run
    await admin.query("DELETE FROM public.commons_messages WHERE \"authorId\" IN ($1,$2)", [USER_A, USER_B]);
    await admin.query("DELETE FROM public.commons_conversations WHERE title IN ('rls-conv-a','rls-conv-b')");
    await admin.query("DELETE FROM public.commons_channels WHERE slug IN ('rls-chan-a','rls-chan-b')");
    await admin.query("DELETE FROM public.commons_community_members WHERE \"userId\" IN ($1,$2)", [USER_A, USER_B]);
    await admin.query("DELETE FROM public.commons_communities WHERE slug IN ($1,$2)", [COMM_A, COMM_B]);

    const cA = await admin.query(
      "INSERT INTO public.commons_communities (name, slug, visibility) VALUES ($1,$2,'public') RETURNING id",
      ["RLS Comm A", COMM_A],
    );
    commAId = cA.rows[0].id;
    const cB = await admin.query(
      "INSERT INTO public.commons_communities (name, slug, visibility) VALUES ($1,$2,'private') RETURNING id",
      ["RLS Comm B", COMM_B],
    );
    commBId = cB.rows[0].id;

    await admin.query(
      "INSERT INTO public.commons_community_members (\"communityId\", \"userId\", role, status) VALUES ($1,$2,'owner','active')",
      [commAId, USER_A],
    );
    await admin.query(
      "INSERT INTO public.commons_community_members (\"communityId\", \"userId\", role, status) VALUES ($1,$2,'member','active')",
      [commBId, USER_B],
    );

    const chA = await admin.query(
      "INSERT INTO public.commons_channels (name, slug, \"communityId\", visibility) VALUES ($1,$2,$3,'public') RETURNING id",
      ["chan a", "rls-chan-a", commAId],
    );
    channelAId = chA.rows[0].id;
    const chB = await admin.query(
      "INSERT INTO public.commons_channels (name, slug, \"communityId\", visibility) VALUES ($1,$2,$3,'private') RETURNING id",
      ["chan b", "rls-chan-b", commBId],
    );
    channelBId = chB.rows[0].id;

    await admin.query(
      "INSERT INTO public.commons_channel_members (\"channelId\", \"userId\") VALUES ($1,$2)",
      [channelAId, USER_A],
    );
    await admin.query(
      "INSERT INTO public.commons_channel_members (\"channelId\", \"userId\") VALUES ($1,$2)",
      [channelBId, USER_B],
    );

    const convA = await admin.query(
      "INSERT INTO public.commons_conversations (kind, \"channelId\", title) VALUES ('channel',$1,'rls-conv-a') RETURNING id",
      [channelAId],
    );
    convAId = convA.rows[0].id;
    const convB = await admin.query(
      "INSERT INTO public.commons_conversations (kind, \"channelId\", title) VALUES ('channel',$1,'rls-conv-b') RETURNING id",
      [channelBId],
    );
    convBId = convB.rows[0].id;

    await admin.query(
      "INSERT INTO public.commons_conversation_members (\"conversationId\", \"userId\", \"requestStatus\") VALUES ($1,$2,'accepted')",
      [convAId, USER_A],
    );
    await admin.query(
      "INSERT INTO public.commons_conversation_members (\"conversationId\", \"userId\", \"requestStatus\") VALUES ($1,$2,'accepted')",
      [convBId, USER_B],
    );

    const mA = await admin.query(
      "INSERT INTO public.commons_messages (\"conversationId\", \"authorId\", content) VALUES ($1,$2,'hello a') RETURNING id",
      [convAId, USER_A],
    );
    msgAId = mA.rows[0].id;
    const mB = await admin.query(
      "INSERT INTO public.commons_messages (\"conversationId\", \"authorId\", content) VALUES ($1,$2,'hello b') RETURNING id",
      [convBId, USER_B],
    );
    msgBId = mB.rows[0].id;
  });

  afterAll(async () => {
    await admin.query("DELETE FROM public.commons_messages WHERE id IN ($1,$2)", [msgAId, msgBId]);
    await admin.query("DELETE FROM public.commons_conversation_members WHERE \"conversationId\" IN ($1,$2)", [convAId, convBId]);
    await admin.query("DELETE FROM public.commons_conversations WHERE id IN ($1,$2)", [convAId, convBId]);
    await admin.query("DELETE FROM public.commons_channel_members WHERE \"channelId\" IN ($1,$2)", [channelAId, channelBId]);
    await admin.query("DELETE FROM public.commons_channels WHERE id IN ($1,$2)", [channelAId, channelBId]);
    await admin.query("DELETE FROM public.commons_community_members WHERE \"communityId\" IN ($1,$2)", [commAId, commBId]);
    await admin.query("DELETE FROM public.commons_communities WHERE id IN ($1,$2)", [commAId, commBId]);
  });

  it("non-member sees zero messages in a private channel conversation", async () => {
    const rows = await asUser(USER_A, async (c) => {
      const r = await c.query("SELECT id FROM public.commons_messages WHERE \"conversationId\" = $1", [convBId]);
      return r.rows;
    });
    expect(rows).toHaveLength(0);
  });

  it("member sees their own messages in a private channel conversation", async () => {
    const rows = await asUser(USER_B, async (c) => {
      const r = await c.query("SELECT id FROM public.commons_messages WHERE \"conversationId\" = $1", [convBId]);
      return r.rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(msgBId);
  });

  it("public channel is visible without a signed-in user", async () => {
    await app.query("BEGIN");
    const r = await app.query("SELECT id FROM public.commons_channels WHERE visibility = 'public' AND id = $1", [channelAId]);
    await app.query("ROLLBACK");
    expect(r.rows).toHaveLength(1);
  });

  it("private community is hidden from a non-member", async () => {
    const rows = await asUser(USER_A, async (c) => {
      const r = await c.query("SELECT id FROM public.commons_communities WHERE id = $1", [commBId]);
      return r.rows;
    });
    expect(rows).toHaveLength(0);
  });

  it("service reads all messages and channels", async () => {
    const msgs = await asService(async (c) => {
      const r = await c.query("SELECT id FROM public.commons_messages WHERE \"conversationId\" IN ($1,$2) ORDER BY id", [convAId, convBId]);
      return r.rows;
    });
    expect(msgs).toHaveLength(2);
    const chans = await asService(async (c) => {
      const r = await c.query("SELECT id FROM public.commons_channels WHERE id IN ($1,$2) ORDER BY id", [channelAId, channelBId]);
      return r.rows;
    });
    expect(chans).toHaveLength(2);
  });

  it("no user context returns zero messages (fail closed)", async () => {
    await app.query("BEGIN");
    const r = await app.query("SELECT count(*)::int AS c FROM public.commons_messages WHERE \"conversationId\" = $1", [convBId]);
    await app.query("ROLLBACK");
    expect(r.rows[0].c).toBe(0);
  });
});
