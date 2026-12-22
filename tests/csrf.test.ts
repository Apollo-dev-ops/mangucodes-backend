import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { createCorsMiddleware } from "../server/_core/cors";
import { createCsrfGuard, isSafeMethod } from "../server/_core/csrf";
import type { Request } from "express";
import { SESSION_COOKIE_SUFFIX } from "../shared/const";

const SESSION_COOKIE = `__Host-mangucodes_session_${SESSION_COOKIE_SUFFIX}`;
const TRUSTED_ORIGIN = "https://8328-sandbox.example.test";

let server: Server | null = null;

beforeEach(() => {
  vi.stubEnv("EXPO_PACKAGER_PROXY_URL", "");
  vi.stubEnv("EXPO_WEB_PREVIEW_URL", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

async function testServer(
  localApi = false,
  checkBinding?: (rawToken: string, sessionToken: string) => Promise<boolean | null>,
): Promise<string> {
  const app = express();
  const allowed = new Set([TRUSTED_ORIGIN]);
  app.use(createCorsMiddleware(allowed, () => localApi));
  app.use(createCsrfGuard(allowed, () => localApi, checkBinding));
  app.get("/read", (_req, res) => res.json({ ok: true }));
  app.post("/write", (_req, res) => res.json({ ok: true }));
  app.delete("/write", (_req, res) => res.json({ ok: true }));
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return `http://127.0.0.1:${address.port}`;
}

/** A session cookie only counts over HTTPS, so the fake proxy adds the marker. */
function sessionCookie(): string {
  return `${SESSION_COOKIE}=session-token-value`;
}

describe("H5 cookie-authenticated write guard", () => {
  it("lets a read through with the session cookie and no origin", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/read`, {
      headers: { "X-Forwarded-Proto": "https", Cookie: sessionCookie() },
    });
    expect(response.status).toBe(200);
  });

  it.each(["POST", "DELETE"])(
    "refuses a %s with the session cookie and no browser origin signal",
    async (method) => {
      const base = await testServer();
      const response = await fetch(`${base}/write`, {
        method,
        headers: { "X-Forwarded-Proto": "https", Cookie: sessionCookie() },
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "csrf_rejected" });
    },
  );

  it("refuses a write from a foreign origin", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: sessionCookie(),
        Origin: "https://evil.example.test",
      },
    });
    expect(response.status).toBe(403);
  });

  it("accepts a write from the trusted origin", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: sessionCookie(),
        Origin: TRUSTED_ORIGIN,
      },
    });
    expect(response.status).toBe(200);
  });

  it("accepts a same-origin write that sends no origin header", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: sessionCookie(),
        "Sec-Fetch-Site": "same-origin",
      },
    });
    expect(response.status).toBe(200);
  });

  it("accepts a user-initiated write that reports no site", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: sessionCookie(),
        "Sec-Fetch-Site": "none",
      },
    });
    expect(response.status).toBe(200);
  });

  it.each(["same-site", "cross-site"])(
    "refuses a write the browser marks %s",
    async (fetchSite) => {
      const base = await testServer();
      const response = await fetch(`${base}/write`, {
        method: "POST",
        headers: {
          "X-Forwarded-Proto": "https",
          Cookie: sessionCookie(),
          "Sec-Fetch-Site": fetchSite,
        },
      });
      expect(response.status).toBe(403);
    },
  );

  it("keeps native Bearer writes working without an origin", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: { Authorization: "Bearer native-token" },
    });
    expect(response.status).toBe(200);
  });

  it("keeps an unauthenticated write working", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, { method: "POST" });
    expect(response.status).toBe(200);
  });

  // Any page can send an Authorization header, so its shape must not talk the
  // guard out of the origin check while the session cookie is present.
  it.each(["Bearer not-a-real-token", "Bearer ", "Basic dXNlcjpwYXNz"])(
    "refuses a write with the session cookie and a %s header",
    async (authorization) => {
      const base = await testServer();
      const response = await fetch(`${base}/write`, {
        method: "POST",
        headers: {
          "X-Forwarded-Proto": "https",
          Cookie: sessionCookie(),
          Authorization: authorization,
        },
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "csrf_rejected" });
    },
  );

  it("refuses a bad Bearer token plus cookie from a foreign origin", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: sessionCookie(),
        Authorization: "Bearer not-a-real-token",
        Origin: "https://evil.example.test",
      },
    });
    expect(response.status).toBe(403);
  });

  it("accepts a Bearer write with the cookie from the trusted origin", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: sessionCookie(),
        Authorization: "Bearer not-a-real-token",
        Origin: TRUSTED_ORIGIN,
      },
    });
    expect(response.status).toBe(200);
  });

  it("classifies methods", () => {
    expect(isSafeMethod("GET")).toBe(true);
    expect(isSafeMethod("head")).toBe(true);
    expect(isSafeMethod("OPTIONS")).toBe(true);
    expect(isSafeMethod("POST")).toBe(false);
    expect(isSafeMethod("PATCH")).toBe(false);
  });
});

/**
 * F-02 double-submit contract. The cookie and the header must carry the same
 * value, and the Origin / Fetch Metadata check must still pass.
 */
describe("F-02 double-submit CSRF token", () => {
  const TOKEN = "b7N0a1Qx9k3y_token_value";

  function withCookies(...cookies: string[]): string {
    return [sessionCookie(), ...cookies].join("; ");
  }

  it("accepts a write when the header matches the cookie", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        Origin: TRUSTED_ORIGIN,
        "X-CSRF-Token": TOKEN,
      },
    });
    expect(response.status).toBe(200);
  });

  it("accepts the __Host- cookie name", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`__Host-mangucodes_csrf_token=${TOKEN}`),
        "Sec-Fetch-Site": "same-origin",
        "X-CSRF-Token": TOKEN,
      },
    });
    expect(response.status).toBe(200);
  });

  it("refuses a write when the token header is missing", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        Origin: TRUSTED_ORIGIN,
      },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "csrf_rejected" });
  });

  it("refuses a write when the token header differs", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        Origin: TRUSTED_ORIGIN,
        "X-CSRF-Token": `${TOKEN}-different`,
      },
    });
    expect(response.status).toBe(403);
  });

  it("refuses a matching token from a foreign origin", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        Origin: "https://evil.example.test",
        "X-CSRF-Token": TOKEN,
      },
    });
    expect(response.status).toBe(403);
  });

  it("refuses a matching token when the browser gives no origin signal", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        "X-CSRF-Token": TOKEN,
      },
    });
    expect(response.status).toBe(403);
  });

  it("keeps a session without a CSRF cookie on the legacy path", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: sessionCookie(),
        Origin: TRUSTED_ORIGIN,
      },
    });
    expect(response.status).toBe(200);
  });

  it("refuses a matching token that does not belong to the session", async () => {
    const base = await testServer(false, async () => false);
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        Origin: TRUSTED_ORIGIN,
        "X-CSRF-Token": TOKEN,
      },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "csrf_rejected" });
  });

  it("accepts a matching token that belongs to the session", async () => {
    const base = await testServer(false, async () => true);
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        Origin: TRUSTED_ORIGIN,
        "X-CSRF-Token": TOKEN,
      },
    });
    expect(response.status).toBe(200);
  });

  it("accepts when the session has no stored hash", async () => {
    const base = await testServer(false, async () => null);
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`mangucodes_csrf_token=${TOKEN}`),
        Origin: TRUSTED_ORIGIN,
        "X-CSRF-Token": TOKEN,
      },
    });
    expect(response.status).toBe(200);
  });

  it("does not read the legacy cookie aliases any more", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        "X-Forwarded-Proto": "https",
        Cookie: withCookies(`csrf_token=${TOKEN}`),
        Origin: TRUSTED_ORIGIN,
        "X-CSRF-Token": TOKEN,
      },
    });
    // No canonical CSRF cookie, so the session is on the legacy path.
    expect(response.status).toBe(200);
  });

  it("lists X-CSRF-Token in the CORS preflight response", async () => {
    const base = await testServer();
    const response = await fetch(`${base}/write`, {
      method: "OPTIONS",
      headers: {
        Origin: TRUSTED_ORIGIN,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "x-csrf-token",
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("x-csrf-token");
  });
});
