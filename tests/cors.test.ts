import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express, { type Request } from "express";
import type { Server } from "node:http";
import {
  createCorsMiddleware,
  isLoopbackApiHost,
  isSameOriginRequest,
  trustedExpoWebOrigins,
} from "../server/_core/cors";
import {
  clearLegacySessionCookie,
  currentSessionCookie,
  getLegacySessionCookieOptions,
  getSessionCookieName,
  getSessionCookieOptions,
} from "../server/_core/cookies";
import {
  LEGACY_COOKIE_NAME,
  SESSION_COOKIE_SUFFIX,
} from "../shared/const";

let server: Server | null = null;

beforeEach(() => {
  // The real Mobile runtime injects both values. Each test owns its complete origin input so
  // a platform URL cannot leak into a case that intentionally exercises only loopback data.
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
  localApi = true,
  allowedOrigins = new Set([
    "https://8081-sandbox.example.test",
    "https://8328-sandbox.example.test",
  ]),
): Promise<string> {
  const app = express();
  app.use(
    createCorsMiddleware(
      allowedOrigins,
      () => localApi,
    ),
  );
  app.get("/read", (_req, res) => res.json({ ok: true }));
  app.post("/write", (_req, res) => res.json({ ok: true }));
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return `http://127.0.0.1:${address.port}`;
}

describe("Mobile API origin and cookie isolation", () => {
  it("derives only the paired 8328 preview from the platform 8081 origin", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv(
      "EXPO_PACKAGER_PROXY_URL",
      "https://8081-sandbox.region.preview.example.test",
    );
    vi.stubEnv(
      "EXPO_WEB_PREVIEW_URL",
      "https://8328-sandbox.region.preview.example.test",
    );
    expect([...trustedExpoWebOrigins()].sort()).toEqual([
      "https://8081-sandbox.region.preview.example.test",
      "https://8328-sandbox.region.preview.example.test",
    ]);
  });

  it.each(["GET", "POST", "OPTIONS"])(
    "rejects credentialed %s from an unpaired web origin",
    async (method) => {
      const base = await testServer();
      const response = await fetch(`${base}/${method === "GET" ? "read" : "write"}`, {
        method,
        headers: { Origin: "https://evil.example.test" },
      });

      expect(response.status).toBe(403);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    },
  );

  it.each([
    "https://3001-sandbox.example.test",
    "https://8328-other-sandbox.example.test",
    "https://evil.example.test",
  ])("rejects an unpaired preview origin: %s", async (origin) => {
    const base = await testServer();
    const response = await fetch(`${base}/read`, { headers: { Origin: origin } });
    expect(response.status).toBe(403);
  });

  it.each([
    "https://8081-sandbox.example.test",
    "https://8328-sandbox.example.test",
  ])("allows a paired Expo Web origin: %s", async (origin) => {
    const base = await testServer();
    const web = await fetch(`${base}/read`, {
      headers: { Origin: origin },
    });
    expect(web.status).toBe(200);
    expect(web.headers.get("access-control-allow-origin")).toBe(origin);
    expect(web.headers.get("access-control-allow-credentials")).toBe("true");
    expect(web.headers.get("vary")).toContain("Origin");
  });

  it("allows only the exact dynamic packager and Dashboard origins for a loopback API", async () => {
    vi.stubEnv("EXPO_PACKAGER_PROXY_URL", "http://localhost:48081");
    vi.stubEnv("EXPO_WEB_PREVIEW_URL", "http://127.0.0.1:48328");
    const base = await testServer();
    for (const origin of ["http://localhost:48081", "http://127.0.0.1:48328"]) {
      const local = await fetch(`${base}/read`, { headers: { Origin: origin } });
      expect(local.status).toBe(200);
      expect(local.headers.get("access-control-allow-origin")).toBe(origin);
    }
    const guessed = await fetch(`${base}/read`, {
      headers: { Origin: "http://localhost:8081" },
    });
    expect(guessed.status).toBe(403);
    expect(isLoopbackApiHost("127.0.0.1")).toBe(true);
    expect(isLoopbackApiHost("127.0.0.42")).toBe(true);
    expect(isLoopbackApiHost("app.localhost.")).toBe(true);
    expect(isLoopbackApiHost("[::1]")).toBe(true);
    expect(isLoopbackApiHost("[::ffff:7f00:1]")).toBe(true);
    expect(isLoopbackApiHost("3000-sandbox.preview.example.test")).toBe(false);
  });

  it("rejects localhost for a remote API even in development mode", async () => {
    vi.stubEnv("EXPO_PACKAGER_PROXY_URL", "http://localhost:48081");
    vi.stubEnv("EXPO_WEB_PREVIEW_URL", "http://127.0.0.1:48328");
    const base = await testServer(false);
    for (const origin of ["http://localhost:48081", "http://127.0.0.1:48328"]) {
      const remote = await fetch(`${base}/read`, { headers: { Origin: origin } });
      expect(remote.status).toBe(403);
    }
  });

  it.each([
    "http://localhost.:8081",
    "http://app.localhost:8081",
    "http://127.0.0.42:8081",
    "http://2130706433:8081",
    "http://[0:0:0:0:0:0:0:1]:8081",
    "http://[::ffff:127.0.0.1]:8081",
    "https://localhost:8081",
    "http://127.0.0.42:9090",
    "https://[::ffff:127.0.0.1]:8081",
  ])("never promotes a loopback-equivalent origin into a remote API allowlist: %s", async (origin) => {
    const previousPackager = process.env.EXPO_PACKAGER_PROXY_URL;
    try {
      process.env.EXPO_PACKAGER_PROXY_URL = origin;
      expect([...trustedExpoWebOrigins()]).toEqual([]);
      const base = await testServer(
        false,
        new Set([origin]),
      );
      const remote = await fetch(`${base}/read`, {
        headers: { Origin: origin },
      });
      expect(remote.status).toBe(403);
    } finally {
      if (previousPackager === undefined) delete process.env.EXPO_PACKAGER_PROXY_URL;
      else process.env.EXPO_PACKAGER_PROXY_URL = previousPackager;
    }
  });

  it("allows the current hosted preview origin without a fixed URL", async () => {
    const base = await testServer(false);
    const origin = "https://pv-0123abcd-a37l-69b47fb6.freebuff.site";
    const response = await fetch(`${base}/write`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "same-origin",
      },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(origin);
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
  });

  it.each(["same-site", "cross-site", "none", undefined])(
    "rejects a preview-domain origin that the browser does not mark same-origin: %s",
    async (secFetchSite) => {
      const base = await testServer(false);
      const headers: Record<string, string> = {
        Origin: "https://pv-ffff0000-other.freebuff.site",
      };
      if (secFetchSite) headers["Sec-Fetch-Site"] = secFetchSite;
      const response = await fetch(`${base}/read`, { headers });
      expect(response.status).toBe(403);
    },
  );

  it.each([
    "http://pv-0123abcd.freebuff.site",
    "https://freebuff.site.example.test",
    "https://notfreebuff.site",
    "https://pv-0123abcd.freebuff.site.example.test",
  ])("rejects an origin that only looks like a preview host: %s", async (origin) => {
    const base = await testServer(false);
    const response = await fetch(`${base}/read`, { headers: { Origin: origin } });
    expect(response.status).toBe(403);
  });

  it("allows the app's own origin, which the deploy serves from this same host", async () => {
    const base = await testServer(false);
    const ownOrigin = new URL(base).origin;
    const write = await fetch(`${base}/write`, {
      method: "POST",
      headers: { Origin: ownOrigin, "Content-Type": "application/json" },
    });
    expect(write.status).toBe(200);
    expect(write.headers.get("access-control-allow-origin")).toBe(ownOrigin);
    expect(write.headers.get("access-control-allow-credentials")).toBe("true");
  });

  it("keeps refusing a browser origin on another host or port", async () => {
    const base = await testServer(false);
    const port = new URL(base).port;
    for (const origin of [
      `http://127.0.0.1:${Number(port) + 1}`,
      "https://mangucodes-backend-production.up.railway.app",
      "https://app.mangucodes.example",
    ]) {
      const response = await fetch(`${base}/write`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
      });
      expect(response.status).toBe(403);
    }
  });

  it("treats the forwarded host as same-origin for a proxied request", () => {
    const origin = "https://mangucodes-backend-production.up.railway.app";
    expect(
      isSameOriginRequest({ headers: { host: "internal:8080", "x-forwarded-host": "mangucodes-backend-production.up.railway.app" } }, origin),
    ).toBe(true);
    expect(isSameOriginRequest({ headers: {} }, origin)).toBe(false);
    expect(isSameOriginRequest({ headers: { host: "evil.example" } }, origin)).toBe(false);
  });

  it("keeps native no-Origin requests separate", async () => {
    const base = await testServer();
    const native = await fetch(`${base}/write`, { method: "POST" });
    expect(native.status).toBe(200);
    expect(native.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("keeps session cookies host-only across different sandbox API hosts", () => {
    for (const hostname of [
      "3000-sandbox-a.preview.example.test",
      "3000-sandbox-b.preview.example.test",
    ]) {
      const options = getSessionCookieOptions({
        protocol: "https",
        headers: {},
        hostname,
      } as Request);
      expect(options).not.toHaveProperty("domain");
      expect(options).toMatchObject({
        httpOnly: true,
        path: "/",
        sameSite: "none",
        secure: true,
      });
    }
  });

  it("keeps insecure local HTTP session cookies compatible with localhost", () => {
    const options = getSessionCookieOptions({
      protocol: "http",
      headers: {},
      hostname: "localhost",
    } as Request);
    expect(options).toMatchObject({ sameSite: "lax", secure: false });
  });

  it("ignores the old parent-domain cookie when the project cookie is also present", () => {
    const request = {
      protocol: "https",
      headers: {},
      hostname: "3000-sandbox.preview.example.test",
    } as Request;
    const currentName = getSessionCookieName(request);
    const tossableParentName = `manus_session_${SESSION_COOKIE_SUFFIX}`;
    expect(currentName.startsWith("__Host-")).toBe(true);
    expect(
      getSessionCookieName({ ...request, protocol: "http" } as Request),
    ).toBe(`mangucodes_local_session_${SESSION_COOKIE_SUFFIX}`);
    for (const cookie of [
      `${LEGACY_COOKIE_NAME}=legacy-token; ${currentName}=current-project-token`,
      `${tossableParentName}=attacker-token; ${currentName}=current-project-token`,
      `${currentName}=current-project-token; ${LEGACY_COOKIE_NAME}=legacy-token`,
    ]) {
      expect(
        currentSessionCookie({
          ...request,
          headers: { cookie },
        } as Request),
      ).toBe("current-project-token");
    }
  });

  it("expires the legacy parent-domain cookie from a recognized preview API host", () => {
    const previousPackager = process.env.EXPO_PACKAGER_PROXY_URL;
    process.env.EXPO_PACKAGER_PROXY_URL =
      "https://8081-sandbox.preview.example.test";
    const cleared: Array<{ name: string; options: unknown }> = [];
    try {
      const middleware = clearLegacySessionCookie();
      middleware(
        {
          protocol: "https",
          headers: {},
          hostname: "3000-sandbox.preview.example.test",
        } as Request,
        {
          clearCookie: (name: string, options: unknown) => {
            cleared.push({ name, options });
          },
        } as never,
        () => {},
      );
    } finally {
      if (previousPackager === undefined) delete process.env.EXPO_PACKAGER_PROXY_URL;
      else process.env.EXPO_PACKAGER_PROXY_URL = previousPackager;
    }
    expect(cleared).toEqual([
      {
        name: LEGACY_COOKIE_NAME,
        options: expect.objectContaining({
          domain: ".example.test",
          path: "/",
          secure: true,
        }),
      },
    ]);
  });

  it("does not synthesize a parent Domain outside a recognized preview API host", () => {
    const previousPackager = process.env.EXPO_PACKAGER_PROXY_URL;
    process.env.EXPO_PACKAGER_PROXY_URL =
      "https://8081-sandbox.preview.example.test";
    const options = getLegacySessionCookieOptions({
      protocol: "https",
      headers: {},
      hostname: "api.customer.example",
    } as Request);
    expect(options.domain).toBeUndefined();
    if (previousPackager === undefined) delete process.env.EXPO_PACKAGER_PROXY_URL;
    else process.env.EXPO_PACKAGER_PROXY_URL = previousPackager;
  });
});
