import { createHmac } from "node:crypto";
import type { Express, Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../server/db", () => ({ getDb: vi.fn() }));

import { getDb } from "../server/db";
import { getSlackConfigurationStatus, registerSlackRoutes } from "../server/_core/slack";

function fakeResponse() {
  const response = {
    setHeader: vi.fn(),
    status: vi.fn(function status() { return response; }),
    send: vi.fn(function send() { return response; }),
    json: vi.fn(function json() { return response; }),
    redirect: vi.fn(function redirect() { return response; }),
  };
  return response;
}

async function routeHandlers() {
  const handlers: Record<string, (req: Request, res: Response) => Promise<void>> = {};
  const app = {
    get: vi.fn((path: string, handler: (req: Request, res: Response) => Promise<void>) => {
      handlers[path] = handler;
      return app;
    }),
    post: vi.fn((path: string, handler: (req: Request, res: Response) => Promise<void>) => {
      handlers[path] = handler;
      return app;
    }),
  };
  await registerSlackRoutes(app as unknown as Express);
  return handlers;
}

function stubSlackEnvironment() {
  vi.stubEnv("SLACK_CLIENT_ID", "test-client-id");
  vi.stubEnv("SLACK_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv("SLACK_OAUTH_CALLBACK_URL", "https://mangucodes.example.test/api/slack/oauth/callback");
  vi.stubEnv("SLACK_TOKEN_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("SLACK_SIGNING_SECRET", "test-signing-secret");
}

beforeEach(() => {
  stubSlackEnvironment();
  vi.mocked(getDb).mockResolvedValue(null as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Slack configuration", () => {
  it("reports configured when all required values are present", () => {
    const status = getSlackConfigurationStatus();
    expect(status.configured).toBe(true);
    expect(status.missing).toEqual([]);
  });

  it("reports missing values when unconfigured", () => {
    vi.unstubAllEnvs();
    const status = getSlackConfigurationStatus();
    expect(status.configured).toBe(false);
    expect(status.missing.length).toBeGreaterThan(0);
  });
});

describe("Slack event endpoint", () => {
  it("handles url_verification challenge", async () => {
    const handlers = await routeHandlers();
    const handler = handlers["/api/slack/events"];
    expect(handler).toBeTruthy();
    const rawBody = Buffer.from(JSON.stringify({ type: "url_verification", challenge: "abc123" }));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `v0=${createHmac("sha256", "test-signing-secret").update(`v0:${timestamp}:${rawBody.toString("utf8")}`).digest("hex")}`;
    const req = { headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": signature }, rawBody } as unknown as Request;
    const res = fakeResponse();
    await handler(req, res as unknown as Response);
    expect(res.json).toHaveBeenCalledWith({ challenge: "abc123" });
  });

  it("rejects requests with an invalid signature", async () => {
    const handlers = await routeHandlers();
    const handler = handlers["/api/slack/events"];
    const rawBody = Buffer.from(JSON.stringify({ type: "event_callback", event: { type: "message", channel: "C1", ts: "1.0", text: "hi" } }));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const req = { headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": "v0=deadbeef" }, rawBody } as unknown as Request;
    const res = fakeResponse();
    await handler(req, res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("rejects an expired or missing OAuth state", async () => {
    const handlers = await routeHandlers();
    const handler = handlers["/api/slack/oauth/callback"];
    expect(handler).toBeTruthy();
    const req = { query: { state: "nope", code: "abc" } } as unknown as Request;
    const res = fakeResponse();
    await handler(req, res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("rejects stale requests", async () => {
    const handlers = await routeHandlers();
    const handler = handlers["/api/slack/events"];
    const rawBody = Buffer.from(JSON.stringify({ type: "event_callback" }));
    const timestamp = String(Math.floor(Date.now() / 1000) - 1000);
    const signature = `v0=${createHmac("sha256", "test-signing-secret").update(`v0:${timestamp}:${rawBody.toString("utf8")}`).digest("hex")}`;
    const req = { headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": signature }, rawBody } as unknown as Request;
    const res = fakeResponse();
    await handler(req, res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(401);
  });
});