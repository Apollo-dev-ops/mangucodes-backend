import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { Server } from "node:http";

import { registerFirebaseAuthRoutes } from "../server/_core/firebaseAuth";
import { clearRateLimitCounters } from "../server/_core/rateLimit";

let server: Server | null = null;
let baseUrl = "";

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  registerFirebaseAuthRoutes(app);
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  baseUrl = `http://127.0.0.1:${address.port}`;
    for (const prefix of ["login-ip:", "register-ip:", "google-login-ip:", "verify-email-ip:", "resend-verify-ip:", "reset-ip:"]) {
      await clearRateLimitCounters(prefix);
    }
});

afterAll(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server?.close((e) => (e ? reject(e) : resolve())));
  server = null;
});

describe("auth endpoint contracts", () => {
  it("rejects login with missing fields as 400 INVALID_INPUT", async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("INVALID_INPUT");
    expect(typeof body.message).toBe("string");
  });

  it("rejects registration with missing fields as 400 INVALID_INPUT", async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("INVALID_INPUT");
  });

  it("rejects forgot-password with no identifier as 400 INVALID_INPUT", async () => {
    const res = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("INVALID_INPUT");
  });

  it("rejects verify-email with no oobCode as 400 INVALID_INPUT", async () => {
    const res = await fetch(`${baseUrl}/api/auth/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("INVALID_INPUT");
  });

  it("rejects resend-verification with no identifier as 400 INVALID_INPUT", async () => {
    const res = await fetch(`${baseUrl}/api/auth/resend-verification`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("INVALID_INPUT");
  });

  it("rejects google sign-in with a too-short idToken as 400 INVALID_INPUT", async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: "short" }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("INVALID_INPUT");
  });

  it("returns 401 with { user: null } on /api/auth/me without a session", async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.user).toBeNull();
  });

  it("returns 401 with { sessions: [] } on /api/auth/sessions without a session", async () => {
    const res = await fetch(`${baseUrl}/api/auth/sessions`);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(Array.isArray(body.sessions)).toBe(true);
  });

  it("logout without a session still returns { success: true }", async () => {
    const res = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it("forgot-password for an unknown identifier still returns the generic message", async () => {
    const res = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "nobody@example.test" }),
    });
    // Either 200 generic or a rate-limit; contract is the shape when 200.
    if (res.status === 200) {
      const body = await res.json();
      expect(typeof body.message).toBe("string");
      expect(body.message).toContain("password-reset");
    } else {
      expect(res.status).toBe(429);
    }
  });
});