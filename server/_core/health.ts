import type { Request, Response } from "express";

/**
 * Phase 3: liveness and readiness are separate answers.
 *
 * `/api/health` answers "this process is running". It must stay cheap and must
 * not touch the database, because a restart of a broken process is worse than a
 * process that reports it cannot serve.
 *
 * `/api/ready` answers "this process can serve requests". It runs one trivial
 * query against the pool. A missing database, a closed pool or an exhausted
 * pool answers 503, so the platform stops sending traffic here.
 *
 * Neither answer names a host, a role, a URL or a driver message. The detail
 * goes to the server log; the body stays a fixed shape.
 */
export type ReadinessCheck = () => Promise<void>;

export type HealthBody = {
  ok: boolean;
  status: "live" | "ready" | "not_ready";
  commit?: string;
  checks?: { database: "up" | "down" };
  timestamp: number;
};

/**
 * The commit that this build came from, so a deploy can be checked without
 * opening the Railway dashboard. Railway sets `RAILWAY_GIT_COMMIT_SHA` for a
 * deployment that starts from GitHub; the other names cover other build tools
 * and a local run. A value that is not a hex SHA is ignored, so a stray or
 * secret-looking string is never echoed back.
 */
export function deployedCommit(env: Record<string, string | undefined> = process.env): string {
  for (const name of ["RAILWAY_GIT_COMMIT_SHA", "GIT_COMMIT_SHA", "SOURCE_COMMIT", "GIT_COMMIT"]) {
    const value = (env[name] ?? "").trim();
    if (/^[0-9a-f]{7,40}$/i.test(value)) return value;
  }
  return "unknown";
}

export function livenessBody(now: number = Date.now(), commit: string = deployedCommit()): HealthBody {
  return { ok: true, status: "live", commit, timestamp: now };
}

export function readinessBody(databaseUp: boolean, now: number = Date.now()): HealthBody {
  return {
    ok: databaseUp,
    status: databaseUp ? "ready" : "not_ready",
    checks: { database: databaseUp ? "up" : "down" },
    timestamp: now,
  };
}

export function livenessHandler(_req: Request, res: Response): void {
  res.status(200).json(livenessBody());
}

export function createReadinessHandler(check: ReadinessCheck, log: (message: string) => void = console.warn) {
  return async (_req: Request, res: Response): Promise<void> => {
    try {
      await check();
      res.status(200).json(readinessBody(true));
    } catch (error) {
      // The reason stays in the log. The response stays generic.
      log(`[health] readiness check failed: ${error instanceof Error ? error.message : String(error)}`);
      res.status(503).json(readinessBody(false));
    }
  };
}

/**
 * One `select 1` on the pool. `getDb()` returns null when no database URL is
 * configured, and a query on a saturated pool rejects on its own timeout.
 */
export function databaseReadinessCheck(getDb: () => Promise<unknown>): ReadinessCheck {
  return async () => {
    const db = (await getDb()) as { execute?: (query: unknown) => Promise<unknown> } | null;
    if (!db || typeof db.execute !== "function") throw new Error("database is not configured");
    const { sql } = await import("drizzle-orm");
    await db.execute(sql`select 1`);
  };
}
