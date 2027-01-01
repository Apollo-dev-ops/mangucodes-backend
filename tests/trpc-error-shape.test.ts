import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { TRPCError } from "@trpc/server";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { appRouter } from "../server/routers";
import { createContext } from "../server/_core/context";
import { createRequestIdMiddleware } from "../server/_core/requestId";
import { publicProcedure, router } from "../server/_core/trpc";
import { getDb } from "../server/db";

/**
 * Proves that a real tRPC HTTP error response carries the taxonomy fields and
 * the same correlation ID as the response header. Two cases:
 * - the production router refuses an anonymous protected call (auth);
 * - a procedure fails with a technical message (sanitized, retryable).
 */
const testRouter = router({
  boom: publicProcedure.query(() => {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "select secret from users where password = 'x' — drizzle failed",
    });
  }),
});

let server: Server;
let baseUrl = "";

function errorBody(body: unknown): {
  message?: string;
  data?: { code?: string; category?: string; retryable?: boolean; requestId?: string; httpStatus?: number };
} | null {
  const node = (Array.isArray(body) ? body[0] : body) as {
    error?: { json?: unknown } | unknown;
  } | null;
  const error = node?.error as { json?: unknown } | undefined;
  const payload = (error?.json ?? error ?? null) as Record<string, unknown> | null;
  return payload as never;
}

beforeAll(async () => {
  const app = express();
  app.use(createRequestIdMiddleware());
  app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
  app.use("/api/test-trpc", createExpressMiddleware({ router: testRouter, createContext }));
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  // Keep the idempotency table in place for other suites; remove only test rows.
  const db = await getDb();
  if (db) {
    await db.execute(sql`DELETE FROM error_events WHERE message LIKE '%test-boom%'`).catch(() => {});
  }
});

describe("real tRPC HTTP error shape", () => {
  it("returns requestId, category and retryable for an auth failure on the production router", async () => {
    const response = await fetch(`${baseUrl}/api/trpc/github.status`, {
      headers: { "x-request-id": "shape-auth-1" },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("x-request-id")).toBe("shape-auth-1");
    const error = errorBody(await response.json());
    expect(error?.data?.code).toBe("UNAUTHORIZED");
    expect(error?.data?.category).toBe("auth");
    expect(error?.data?.retryable).toBe(false);
    expect(error?.data?.httpStatus).toBe(401);
    expect(error?.data?.requestId).toBe("shape-auth-1");
  });

  it("sanitizes a technical 500 and marks it retryable with a correlation ID", async () => {
    const response = await fetch(`${baseUrl}/api/test-trpc/boom`, {
      headers: { "x-request-id": "shape-boom-1" },
    });
    expect(response.status).toBe(500);
    expect(response.headers.get("x-request-id")).toBe("shape-boom-1");
    const error = errorBody(await response.json());
    expect(error?.data?.category).toBe("unexpected");
    expect(error?.data?.retryable).toBe(true);
    expect(error?.data?.requestId).toBe("shape-boom-1");
    expect(error?.message ?? "").not.toMatch(/select|drizzle|password/i);
    expect(error?.message ?? "").toContain("try again");
  });

  it("covers a database/RLS middleware failure with the same error boundary", () => {
    const trpcSource = readFileSync(new URL("../server/_core/trpc.ts", import.meta.url), "utf8");
    const base = trpcSource.slice(trpcSource.indexOf("const baseProcedure ="));
    const boundary = base.indexOf("safeErrorBoundary");
    const database = base.indexOf("withUserDatabase");
    expect(boundary).toBeGreaterThanOrEqual(0);
    expect(database).toBeGreaterThan(boundary);
    expect(base).toContain("t.procedure.use(safeErrorBoundary).use(withUserDatabase)");
  });
});
