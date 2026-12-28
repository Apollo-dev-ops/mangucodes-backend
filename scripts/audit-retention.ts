#!/usr/bin/env tsx
// CLI wrapper for the audit-log retention job (R-21, Phase 6).
// Owner-only: run as the table owner role, never as mangucodes_app.
//
// Usage:
//   npx tsx scripts/audit-retention.ts [--dry-run] [--apply]
//     [--class=auth|moderation|admin|other|all] [--days=N] [--archive-dir=DIR]
//     [--batch-size=N] [--cap=N]
//
// Defaults to a dry run. Pass --apply to delete. --dry-run is accepted for
// clarity and is the default.

import "dotenv/config";
import { runRetention } from "../server/_core/auditRetention";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const dryRun = !apply || args.includes("--dry-run");
const daysArg = args.find((a) => a.startsWith("--days="));
const days = daysArg ? Number(daysArg.split("=")[1]) : undefined;
const classArg = args.find((a) => a.startsWith("--class="));
const classValue = classArg ? classArg.split("=")[1] : "all";
const archiveArg = args.find((a) => a.startsWith("--archive-dir="));
const archiveDir = archiveArg ? archiveArg.split("=").slice(1).join("=") : undefined;
const batchArg = args.find((a) => a.startsWith("--batch-size="));
const batchSize = batchArg ? Number(batchArg.split("=")[1]) : undefined;
const capArg = args.find((a) => a.startsWith("--cap="));
const cap = capArg ? Number(capArg.split("=")[1]) : undefined;

const url =
  process.env.AUDIT_RETENTION_DATABASE_URL ||
  process.env.SUPABASE_DATABASE_URL ||
  process.env.DATABASE_URL;

if (!url) {
  console.error("[audit-retention] no database URL (AUDIT_RETENTION_DATABASE_URL / SUPABASE_DATABASE_URL / DATABASE_URL)");
  process.exit(1);
}

if (!process.env.AUDIT_RETENTION_DATABASE_URL) {
  console.warn(
    "[audit-retention] AUDIT_RETENTION_DATABASE_URL not set; falling back to SUPABASE_DATABASE_URL/DATABASE_URL. " +
      "The design prefers a dedicated owner connection. Do not use the Railway service URL in production.",
  );
}

const classes =
  classValue === "all"
    ? undefined
    : (classValue.split(",").map((c) => c.trim()) as any);

const daysOverride = days
  ? { auth: days, moderation: days, admin: days, other: days }
  : undefined;

runRetention({
  databaseUrl: url,
  apply,
  dryRun,
  classes,
  daysOverride,
  batchSize,
  cap,
  archiveDir,
})
  .then((summary) => {
    console.log(JSON.stringify(summary, null, 2));
    process.exit(0);
  })
  .catch((e) => {
    console.error("[audit-retention] failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  });
