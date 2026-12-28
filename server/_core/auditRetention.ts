// Audit-log retention job (R-21, Phase 6).
//
// Implements docs/security/AUDIT_LOG_RETENTION_DESIGN.md. Owner-only maintenance
// task: never wired into the API process, never run as `mangucodes_app`.
// Defaults to a dry run. Real deletion requires apply: true (CLI: --apply).

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";

export type RetentionClass = "auth" | "moderation" | "admin" | "other";

export type ClassResult = {
  retentionClass: RetentionClass;
  retentionDays: number;
  cutoff: string;
  candidates: number;
  archivedRows: number;
  archivedFile?: string;
  deletedRows: number;
  batches: number;
};

export type RetentionSummary = {
  dryRun: boolean;
  startedAt: string;
  finishedAt: string;
  databaseUser: string;
  results: ClassResult[];
  totalDeleted: number;
  auditRowsInserted: number;
};

export type RetentionOptions = {
  databaseUrl: string;
  dryRun?: boolean;
  apply?: boolean;
  classes?: RetentionClass[];
  daysOverride?: Partial<Record<RetentionClass, number>>;
  batchSize?: number;
  cap?: number;
  archiveDir?: string;
  now?: Date;
};

const DEFAULT_RETENTION_DAYS: Record<RetentionClass, number> = {
  auth: 365,
  moderation: 730,
  admin: 730,
  other: 90,
};

const BLOCKED_ROLES = new Set(["mangucodes_app", "anon", "authenticated"]);

export function classifyEvent(eventType: string): RetentionClass {
  const e = eventType.toLowerCase();
  if (
    e.startsWith("auth.") ||
    e.startsWith("session.") ||
    e.startsWith("csrf.") ||
    e.startsWith("access.") ||
    e.startsWith("permission.") ||
    e.includes("denied") ||
    e.includes("rejected")
  ) {
    return "auth";
  }
  if (
    e.includes("moderation") ||
    e.includes("report") ||
    e.includes("muted") ||
    e.includes("removed") ||
    e.startsWith("commons.moderation")
  ) {
    return "moderation";
  }
  if (
    e.includes("admin") ||
    e.startsWith("role.") ||
    e.startsWith("scope.") ||
    e.startsWith("bot.") ||
    e.startsWith("model.") ||
    e.includes("role_") ||
    e.includes("scope_")
  ) {
    return "admin";
  }
  return "other";
}

function retentionDaysFor(cls: RetentionClass, override?: Partial<Record<RetentionClass, number>>) {
  if (override && override[cls] != null) return Number(override[cls]);
  return DEFAULT_RETENTION_DAYS[cls];
}

async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (d) => hash.update(d));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

export async function runRetention(options: RetentionOptions): Promise<RetentionSummary> {
  if (!options.databaseUrl) {
    throw new Error("databaseUrl is required");
  }
  const isDryRun = !(options.apply === true);

  const now = options.now ?? new Date();
  const classes: RetentionClass[] = options.classes ?? ["auth", "moderation", "admin", "other"];
  const batchSize = options.batchSize ?? 1000;
  const cap = options.cap ?? 100000;

  const pool = new Pool({
    connectionString: options.databaseUrl,
    max: 4,
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 0,
  } as any);
  const db = drizzle(pool);

  let databaseUser = "";
  try {
    const u = (await db.execute(sql`SELECT current_user AS u`)) as { rows?: { u: string }[] };
    databaseUser = u.rows?.[0]?.u ?? "";
    if (BLOCKED_ROLES.has(databaseUser)) {
      throw new Error(
        `Refusing to run retention as role "${databaseUser}". Use the table owner role (postgres.*).`,
      );
    }

    // distinct event types
    const typesRes = (await db.execute(sql`SELECT DISTINCT "eventType" FROM security_audit_log`)) as {
      rows?: { eventType: string }[];
    };
    const distinctTypes = (typesRes.rows ?? []).map((r) => r.eventType);

    const buckets: Record<RetentionClass, string[]> = {
      auth: [],
      moderation: [],
      admin: [],
      other: [],
    };
    for (const t of distinctTypes) {
      buckets[classifyEvent(t)].push(t);
    }

    const startedAt = now.toISOString();
    const results: ClassResult[] = [];
    let totalDeleted = 0;
    let auditRowsInserted = 0;

    for (const cls of classes) {
      const retentionDays = retentionDaysFor(cls, options.daysOverride);
      const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
      const types = buckets[cls];
      const result: ClassResult = {
        retentionClass: cls,
        retentionDays,
        cutoff: cutoff.toISOString(),
        candidates: 0,
        archivedRows: 0,
        deletedRows: 0,
        batches: 0,
      };

      if (types.length === 0) {
        results.push(result);
        continue;
      }

      // count candidates
      const countRes = (await db.execute(sql`
        SELECT COUNT(*)::int AS n FROM security_audit_log
        WHERE "createdAt" < ${cutoff} AND "eventType" IN (${sql.join(types.map((t: string) => sql`${t}`), sql`, `)})
      `)) as { rows?: { n: number }[] };
      result.candidates = countRes.rows?.[0]?.n ?? 0;

      if (isDryRun || result.candidates === 0) {
        results.push(result);
        continue;
      }

      // archival (optional)
      let archivedFile: string | undefined;
      if (options.archiveDir) {
        const utcDate = now.toISOString().slice(0, 10);
        const dir = path.join(options.archiveDir, "security_audit_log", utcDate, cls);
        fs.mkdirSync(dir, { recursive: true });
        const filePath = path.join(dir, `${cls}.jsonl.gz`);
        const rowsRes = (await db.execute(sql`
          SELECT * FROM security_audit_log
          WHERE "createdAt" < ${cutoff} AND "eventType" IN (${sql.join(types.map((t: string) => sql`${t}`), sql`, `)})
          ORDER BY id
        `)) as { rows?: Record<string, unknown>[] };
        const rows = rowsRes.rows ?? [];
        // write gzipped jsonl
        await new Promise<void>((resolve, reject) => {
          const gz = zlib.createGzip();
          const out = fs.createWriteStream(filePath);
          gz.pipe(out);
          for (const r of rows) {
            gz.write(JSON.stringify(r) + "\n");
          }
          gz.end();
          out.on("finish", () => resolve());
          out.on("error", reject);
          gz.on("error", reject);
        });
        const sha = await sha256File(filePath);
        const oldest = rows.length ? String((rows[0] as any).createdAt) : null;
        const newest = rows.length ? String((rows[rows.length - 1] as any).createdAt) : null;
        const manifest = {
          class: cls,
          retentionDays,
          predicate: `createdAt < ${cutoff.toISOString()} AND eventType IN (${types.join(", ")})`,
          archivedFile: path.relative(options.archiveDir, filePath),
          archivedRows: rows.length,
          oldest,
          newest,
          sha256: sha,
          createdAt: now.toISOString(),
        };
        fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
        archivedFile = path.relative(process.cwd(), filePath);
        result.archivedRows = rows.length;
        result.archivedFile = archivedFile;
      }

      // batch delete
      let deleted = 0;
      let batches = 0;
      while (deleted < cap) {
        const delRes = (await db.execute(sql`
          DELETE FROM security_audit_log WHERE id IN (
            SELECT id FROM security_audit_log
            WHERE "createdAt" < ${cutoff} AND "eventType" IN (${sql.join(types.map((t: string) => sql`${t}`), sql`, `)})
            ORDER BY id
            LIMIT ${batchSize}
          )
        `)) as { rowCount?: number };
        const affected = delRes.rowCount ?? 0;
        batches += 1;
        deleted += affected;
        if (affected < batchSize) break;
        if (deleted >= cap) break;
      }
      result.deletedRows = deleted;
      result.batches = batches;
      totalDeleted += deleted;

      // audit row
      const metadata = {
        class: cls,
        retentionDays,
        predicate: `createdAt < ${cutoff.toISOString()} AND eventType IN (${types.join(", ")})`,
        archivedFile: archivedFile ?? null,
        archivedRows: result.archivedRows,
        deletedRows: deleted,
        batches,
        startedAt,
        finishedAt: now.toISOString(),
        dryRun: false,
        holdSupported: false,
      };
      await db.execute(sql`
        INSERT INTO security_audit_log ("eventType","actorId","targetId",outcome,"requestId",metadata)
        VALUES (${"audit_retention.run"}, ${null}, ${null}, ${"success"}, ${null}, ${JSON.stringify(metadata)}::jsonb)
      `);
      auditRowsInserted += 1;

      results.push(result);
    }

    const finishedAt = new Date().toISOString();
    return {
      dryRun: isDryRun,
      startedAt,
      finishedAt,
      databaseUser,
      results,
      totalDeleted,
      auditRowsInserted,
    };
  } finally {
    await pool.end();
  }
}
