import express from "express";
import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createReadinessHandler, databaseReadinessCheck, deployedCommit, livenessBody, readinessBody } from "../server/_core/health";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
  server = null;
});

async function startWith(handler: express.RequestHandler) {
  const app = express();
  app.get("/probe", handler);
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return `http://127.0.0.1:${address.port}/probe`;
}

describe("Phase 3 liveness and readiness", () => {
  it("liveness answers 200 without touching a dependency", () => {
    const body = livenessBody(1_700_000_000_000, "abc1234");
    expect(body).toEqual({ ok: true, status: "live", commit: "abc1234", timestamp: 1_700_000_000_000 });
  });

  it("liveness reports the commit Railway deployed", () => {
    const sha = "3855355a1b2c3d4e5f60718293a4b5c6d7e8f901";
    expect(deployedCommit({ RAILWAY_GIT_COMMIT_SHA: sha })).toBe(sha);
    expect(deployedCommit({ RAILWAY_GIT_COMMIT_SHA: "", SOURCE_COMMIT: "0123abc" })).toBe("0123abc");
    expect(deployedCommit({})).toBe("unknown");
    // Only a hex SHA is echoed back, so a stray value never reaches the response.
    expect(deployedCommit({ RAILWAY_GIT_COMMIT_SHA: "postgres://user:secret@host" })).toBe("unknown");
  });

  it("readiness answers 200 when the database query succeeds", async () => {
    const url = await startWith(createReadinessHandler(async () => {}));
    const res = await fetch(url);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.status).toBe("ready");
    expect(body.checks.database).toBe("up");
  });

  it("readiness answers 503 when the database is unavailable", async () => {
    const messages: string[] = [];
    const url = await startWith(
      createReadinessHandler(async () => {
        throw new Error("connection terminated unexpectedly");
      }, (message) => messages.push(message)),
    );
    const res = await fetch(url);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.status).toBe("not_ready");
    expect(body.checks.database).toBe("down");
    // The reason is logged, never returned.
    expect(JSON.stringify(body)).not.toContain("connection terminated");
    expect(messages[0]).toContain("connection terminated");
  });

  it("the readiness body never names a host, role or driver", () => {
    const body = readinessBody(false);
    expect(Object.keys(body).sort()).toEqual(["checks", "ok", "status", "timestamp"]);
    expect(JSON.stringify(body)).not.toMatch(/postgres|supabase|password|host|5432/i);
  });

  it("the database check fails when no database is configured", async () => {
    const check = databaseReadinessCheck(async () => null);
    await expect(check()).rejects.toThrow(/not configured/);
  });
});
