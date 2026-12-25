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
  checks?: { database: "up" | "down" };
  timestamp: number;
};

export function livenessBody(now: number = Date.now()): HealthBody {
  return { ok: true, status: "live", timestamp: now };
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
