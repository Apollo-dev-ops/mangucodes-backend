import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { normalizeClientIp, resolveClientIp } from "../server/_core/clientIp";
import { trustProxySetting, warnsAboutUntrustedEdge } from "../server/_core/startupConfig";

let server: Server | null = null;

beforeEach(() => {
  vi.stubEnv("TRUST_RAILWAY_EDGE", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

/** Minimal app that reports the client address the limiter would use. */
async function clientIpServer(): Promise<string> {
  const app = express();
  app.set("trust proxy", trustProxySetting());
  app.get("/whoami", (req, res) => res.json(resolveClientIp(req)));
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return `http://127.0.0.1:${address.port}`;
}

describe("client address for IP rate limits (H1)", () => {
  it("uses the socket address when no forwarded header is trusted", async () => {
    const base = await clientIpServer();
    const response = await fetch(`${base}/whoami`);
    const body = (await response.json()) as { ip: string; source: string };
    expect(body).toEqual({ ip: "127.0.0.1", source: "socket" });
  });

  it("ignores a forged X-Real-IP while the edge flag is off", async () => {
    const base = await clientIpServer();
    const response = await fetch(`${base}/whoami`, {
      headers: { "X-Real-IP": "203.0.113.9" },
    });
    const body = (await response.json()) as { ip: string; source: string };
    expect(body).toEqual({ ip: "127.0.0.1", source: "socket" });
  });

  it("ignores a forged X-Forwarded-For chain in both modes", async () => {
    const base = await clientIpServer();
    const forged = { "X-Forwarded-For": "203.0.113.9, 198.51.100.4" };
    const untrusted = (await (await fetch(`${base}/whoami`, { headers: forged })).json()) as { ip: string };
    expect(untrusted.ip).toBe("127.0.0.1");

    vi.stubEnv("TRUST_RAILWAY_EDGE", "true");
    const trusted = (await (await fetch(`${base}/whoami`, { headers: forged })).json()) as { ip: string };
    expect(trusted.ip).toBe("127.0.0.1");
  });

  it("uses the Railway edge header when the deployment opts in", async () => {
    vi.stubEnv("TRUST_RAILWAY_EDGE", "true");
    const base = await clientIpServer();
    const response = await fetch(`${base}/whoami`, {
      headers: { "X-Real-IP": "203.0.113.9" },
    });
    const body = (await response.json()) as { ip: string; source: string };
    expect(body).toEqual({ ip: "203.0.113.9", source: "x-real-ip" });
  });

  it("gives different clients different buckets when the edge header is trusted", async () => {
    vi.stubEnv("TRUST_RAILWAY_EDGE", "true");
    const base = await clientIpServer();
    const first = (await (await fetch(`${base}/whoami`, { headers: { "X-Real-IP": "203.0.113.9" } })).json()) as { ip: string };
    const second = (await (await fetch(`${base}/whoami`, { headers: { "X-Real-IP": "198.51.100.4" } })).json()) as { ip: string };
    expect(first.ip).not.toBe(second.ip);
  });

  it("falls back to the socket on a malformed edge header", async () => {
    vi.stubEnv("TRUST_RAILWAY_EDGE", "true");
    const base = await clientIpServer();
    for (const value of ["", "not-an-ip", "203.0.113.9:443", "300.1.1.1"]) {
      const body = (await (await fetch(`${base}/whoami`, { headers: { "X-Real-IP": value } })).json()) as { ip: string; source: string };
      expect(body).toEqual({ ip: "127.0.0.1", source: "socket" });
    }
  });

  it("normalizes brackets, IPv4-mapped values and rejects junk", () => {
    expect(normalizeClientIp("[::1]")).toBe("::1");
    expect(normalizeClientIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeClientIp(" 203.0.113.9 ")).toBe("203.0.113.9");
    expect(normalizeClientIp("203.0.113.9:443")).toBeNull();
    expect(normalizeClientIp("")).toBeNull();
    expect(normalizeClientIp(undefined)).toBeNull();
  });

  it("keeps trust proxy off and warns when production has no edge flag", () => {
    expect(trustProxySetting()).toBe(false);
    expect(warnsAboutUntrustedEdge({ NODE_ENV: "production" })).toBe(true);
    expect(warnsAboutUntrustedEdge({ NODE_ENV: "production", TRUST_RAILWAY_EDGE: "true" })).toBe(false);
    expect(warnsAboutUntrustedEdge({ NODE_ENV: "development" })).toBe(false);
  });
});
