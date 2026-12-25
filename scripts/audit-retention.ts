import "dotenv/config";
import { getDb } from "../server/db";
import { sql } from "drizzle-orm";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const daysArg = args.find((a) => a.startsWith("--days="));
const days = daysArg ? Number(daysArg.split("=")[1]) : 90;

async function main() {
  const db = await getDb();
  if (!db) {
    console.error("database unavailable");
    process.exit(1);
  }
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const countRes = (await db.execute(sql`
    SELECT COUNT(*)::int AS n FROM security_audit_log WHERE "createdAt" < ${cutoff}
  `)) as { rows?: { n: number }[] };
  const count = countRes.rows?.[0]?.n ?? 0;
  console.log(`[audit-retention] retention=${days}d cutoff=${cutoff.toISOString()} candidates=${count} dryRun=${dryRun}`);
  if (dryRun) {
    console.log("[audit-retention] dry run: no rows deleted");
    process.exit(0);
  }
  if (count === 0) {
    console.log("[audit-retention] nothing to delete");
    process.exit(0);
  }
  try {
    await db.execute(sql`DELETE FROM security_audit_log WHERE "createdAt" < ${cutoff}`);
    console.log(`[audit-retention] deleted ${count} rows`);
  } catch (e) {
    console.error("[audit-retention] delete failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});