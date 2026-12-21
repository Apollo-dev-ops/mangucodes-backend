import { afterEach, describe, expect, it } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { createRequestIdMiddleware } from "../server/_core/requestId";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

async function start(): Promise<string> {
  const app = express();
  app.use(createRequestIdMiddleware());
  app.get("/x", (req, res) => {
    res.json({ rid: (req as { requestId?: string }).requestId });
  });
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return `http://127.0.0.1:${address.port}`;
}

describe("F-04 request ID middleware", () => {
  it("generates a UUID when no id is supplied", async () => {
    const base = await start();
    const res = await fetch(`${base}/x`);
    const id = res.headers.get("x-request-id");
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    const body = await res.json();
    expect(body.rid).toBe(id);
  });

  it("preserves a valid incoming id", async () => {
    const base = await start();
    const res = await fetch(`${base}/x`, { headers: { "X-Request-Id": "abc-123.test_id" } });
    expect(res.headers.get("x-request-id")).toBe("abc-123.test_id");
  });

  it("replaces a malformed id", async () => {
    const base = await start();
    const res = await fetch(`${base}/x`, { headers: { "X-Request-Id": "bad id with spaces" } });
    const id = res.headers.get("x-request-id")!;
    expect(id).not.toBe("bad id with spaces");
    expect(id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("replaces an oversized id", async () => {
    const base = await start();
    const long = "a".repeat(200);
    const res = await fetch(`${base}/x`, { headers: { "X-Request-Id": long } });
    const id = res.headers.get("x-request-id")!;
    expect(id).not.toBe(long);
    expect(id.length).toBeLessThanOrEqual(128);
  });

  it("preserves x-correlation-id fallback", async () => {
    const base = await start();
    const res = await fetch(`${base}/x`, { headers: { "X-Correlation-Id": "corr-99" } });
    expect(res.headers.get("x-request-id")).toBe("corr-99");
  });

  it("generates unique ids across concurrent requests", async () => {
    const base = await start();
    const results = await Promise.all(
      Array.from({ length: 20 }, () => fetch(`${base}/x`).then((r) => r.headers.get("x-request-id"))),
    );
    const unique = new Set(results);
    expect(unique.size).toBe(20);
  });
});