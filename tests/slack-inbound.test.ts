import { createHmac } from "node:crypto";
import type { Express, Request, Response } from "express";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { getDb } from "../server/db";
import { registerSlackRoutes } from "../server/_core/slack";
import { communities, channels, conversations, messages, slackBridges } from "../drizzle/schema";
import { eq } from "drizzle-orm";

let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const secret = "test-signing-secret-inbound";

function fakeResponse() {
  const response = { setHeader: vi.fn(), status: vi.fn(function () { return response; }), json: vi.fn(function () { return response; }), send: vi.fn(function () { return response; }) };
  return response;
}

import { vi } from "vitest";

beforeAll(async () => {
  process.env.SLACK_SIGNING_SECRET = secret;
  db = (await getDb())!;
});

describe("Slack inbound mirroring permission checks", () => {
  it("does not mirror into a private channel for a non-member author", async () => {
    // Minimal setup: create a private commons channel + conversation + bridge
    const [community] = await db.insert(communities).values({ name: "Slack Test Community", slug: `slack-test-${Date.now()}` }).returning();
    const [channel] = await db.insert(channels).values({ communityId: community.id, name: "private-ch", slug: `private-ch-${Date.now()}`, visibility: "private" }).returning();
    const [conv] = await db.insert(conversations).values({ kind: "channel", channelId: channel.id }).returning();
    await db.insert(slackBridges).values({ channelId: channel.id, slackChannelId: "CPRIVATE1", createdBy: 999999, enabled: true });

    const handlers: Record<string, any> = {};
    const app = { get: () => app, post: (p: string, h: any) => { handlers[p] = h; return app; } };
    await registerSlackRoutes(app as unknown as Express);
    const handler = handlers["/api/slack/events"];

    const payload = { type: "event_callback", team_id: "T1", event_id: `E${Date.now()}`, event: { type: "message", channel: "CPRIVATE1", ts: `${Date.now()}.0`, text: "hello", user: "U_NONMEMBER" } };
    const rawBody = Buffer.from(JSON.stringify(payload));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody.toString("utf8")}`).digest("hex")}`;
    const req = { headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": signature }, rawBody } as unknown as Request;
    const res = fakeResponse();
    await handler(req, res as unknown as Response);

    // No message should have been created in the conversation
    const msgs = await db.select().from(messages).where(eq(messages.conversationId, conv.id));
    expect(msgs.length).toBe(0);
  });
});

afterEach(async () => {
  // cleanup not strictly required for test db
});