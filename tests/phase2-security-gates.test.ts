import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { redactForLog } from "../server/_core/redact";
import { createApiRateLimitMiddleware } from "../server/_core/apiRateLimit";
import {
  restoreRateLimitDbProvider,
  setRateLimitDbProviderForTests,
} from "../server/_core/rateLimit";

function fakeResponse() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function fakeRequest(ip = "203.0.113.7", path = "/trpc") {
  return {
    path,
    headers: {},
    socket: { remoteAddress: ip },
  } as never;
}

afterEach(() => {
  restoreRateLimitDbProvider();
});

describe("Phase 2 PII redaction in logs", () => {
  it("masks an email address", () => {
    const output = redactForLog("Sign-in failed for Ada@Example.com from the web");
    expect(output).toContain("[email]");
    expect(output).not.toContain("Ada@Example.com");
  });

  it("masks a bearer token, a JWT and a password parameter", () => {
    const bearer = redactForLog("Authorization: Bearer abcdefghijklmnop123456");
    expect(bearer).not.toContain("abcdefghijklmnop123456");
    expect(bearer).toContain("[token]");

    const jwt = redactForLog("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdefghijklmnop123456");
    expect(jwt).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(jwt).toContain("[token]");

    const password = redactForLog("password=hunter2 token=abc");
    expect(password).not.toContain("hunter2");
    expect(password).toContain("[redacted]");
  });

  it("masks a phone number", () => {
    const output = redactForLog("Contact +2348012345678 about the account");
    expect(output).toContain("[phone]");
    expect(output).not.toContain("2348012345678");
  });
});

describe("Phase 2 shared API rate limit", () => {
  it("blocks a client over the shared limit with 429 and Retry-After", async () => {
    setRateLimitDbProviderForTests(async () => ({
      execute: async () => ({ rows: [{ count: 9999 }] }),
    }));
    const middleware = createApiRateLimitMiddleware(10, 60_000);
    const req = fakeRequest();
    const res = fakeResponse();
    let nextCalled = false;
    await middleware(req, res as never, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(429);
    expect(res.headers["retry-after"]).toBeDefined();
    expect(Number(res.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect((res.body as { code?: string }).code).toBe("RATE_LIMITED");
  });

  it("lets a client under the limit continue and skips health checks", async () => {
    setRateLimitDbProviderForTests(async () => ({
      execute: async () => ({ rows: [{ count: 1 }] }),
    }));
    const middleware = createApiRateLimitMiddleware(10, 60_000);
    const res = fakeResponse();
    let nextCalled = false;
    await middleware(fakeRequest(), res as never, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(true);

    let healthNext = false;
    await middleware(fakeRequest("203.0.113.7", "/health"), fakeResponse() as never, () => {
      healthNext = true;
    });
    expect(healthNext).toBe(true);
  });

  it("is mounted for every /api route before the headers middleware", () => {
    const source = readFileSync(new URL("../server/_core/index.ts", import.meta.url), "utf8");
    const limiter = source.indexOf('app.use("/api", createApiRateLimitMiddleware())');
    const headers = source.indexOf('app.use("/api", createSecurityHeaders');
    expect(limiter).toBeGreaterThanOrEqual(0);
    expect(headers).toBeGreaterThan(limiter);
  });
});

describe("Phase 2 email verification gate", () => {
  const authSource = readFileSync(new URL("../server/_core/firebaseAuth.ts", import.meta.url), "utf8");
  const loginStart = authSource.indexOf('app.post("/api/auth/login"');
  const loginEnd = authSource.indexOf('app.post("/api/auth/google"');
  const login = authSource.slice(loginStart, loginEnd);

  it("blocks sign-in before issuing a session when the email is not verified", () => {
    const block = login.indexOf("EMAIL_NOT_VERIFIED");
    const issue = login.indexOf("const sessionToken = await issueSession");
    expect(block).toBeGreaterThanOrEqual(0);
    expect(issue).toBeGreaterThan(block);
  });

  it("resends the verification email with a 3-per-hour limit and an enumeration-safe answer", () => {
    const start = authSource.indexOf('app.post("/api/auth/resend-verification"');
    const end = authSource.indexOf('app.post("/api/push/register"');
    const resend = authSource.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(resend).toContain("resend-verify-");
    expect(resend).toMatch(/resend-verify-[^\n]+, 3, 60 \* 60_000/);
    expect(resend).toContain("If an account needs verification, a new link has been sent.");
    // Both a known and an unknown identifier reach the same final response.
    expect(resend).not.toMatch(/status\(404\)/);
  });

  it("ships the migration that flags unverified accounts", () => {
    const migration = readFileSync(
      new URL("../drizzle/migrations/0043_phase2_email_verification.sql", import.meta.url),
      "utf8",
    );
    expect(migration).toMatch(/UPDATE users[\s\S]*"emailVerified" = false/);
  });
});
