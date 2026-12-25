/**
 * Run one real council review through the admin route, as an admin user.
 *
 * The script reads an admin row from the database, builds the same request
 * context that the tRPC admin guard expects, and calls `council.review`. The
 * seats then answer with the live provider keys. It prints the seat model, the
 * time and the answer length for each seat, and the start of each answer.
 *
 * Safe by default: it refuses a database whose host is not loopback, because it
 * is meant for the local test database. Pass `--allow-remote` only when the
 * owner has approved a run against a shared database.
 *
 * Run: npx -y pnpm@9.12.0 tsx scripts/run-council-as-admin.ts \
 *        --env-file ../../mangucodes/.env "Should we shard the problems table?"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { eq } from "drizzle-orm";

/** Read `--env-file <path>`. Values already in the environment win. */
function loadEnvFile(): void {
  const index = process.argv.indexOf("--env-file");
  if (index === -1) return;
  const text = readFileSync(resolve(process.argv[index + 1] ?? ""), "utf8");
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (!match || line.trim().startsWith("#")) continue;
    if (!process.env[match[1]]) process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
}

function assertLocalDatabase(): void {
  if (process.argv.includes("--allow-remote")) return;
  const url = process.env.SUPABASE_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
  if (!local) {
    throw new Error(
      `Refusing to run against "${host || "an unknown host"}". Point SUPABASE_DATABASE_URL at a local database, or pass --allow-remote with the owner's approval.`,
    );
  }
}

async function main() {
  loadEnvFile();
  assertLocalDatabase();

  const { getDb, closeDb } = await import("../server/db");
  const { users } = await import("../drizzle/schema");
  const { appRouter } = await import("../server/routers");

  const db = await getDb();
  if (!db) throw new Error("No database connection.");
  const [admin] = await db.select().from(users).where(eq(users.role, "admin")).limit(1);
  if (!admin) throw new Error("No admin user in this database. Promote one first.");

  const question =
    process.argv
      .slice(2)
      .filter((arg, index, all) => !arg.startsWith("--") && all[index - 1] !== "--env-file")
      .join(" ")
      .trim() || "A member reports that the contest leaderboard shows a stale rank for 30 seconds. What is the first thing to check?";

  const caller = appRouter.createCaller({
    user: admin,
    bot: null,
    req: { protocol: "https", headers: {} },
    res: {},
  } as unknown as Parameters<typeof appRouter.createCaller>[0]);

  console.log(`admin: #${admin.id} ${admin.email ?? admin.openId} (role ${admin.role})`);
  const status = await caller.council.status();
  console.log(`seats configured: ${status.seats.length}, default seats: ${status.defaultSeats}`);
  console.log(`groq configured: ${status.groqConfigured}, nvidia configured: ${status.nvidiaConfigured}`);
  console.log(`question: ${question}`);

  const started = Date.now();
  const result = await caller.council.review({ question });
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);

  console.log(
    `answered ${result.answered} of ${result.requested} seats in ${elapsed}s (complete: ${result.complete}, fallback used: ${result.fallbackUsed})`,
  );
  for (const answer of result.seats) {
    if (!answer.ok) {
      console.log(`! seat ${answer.seat} ${answer.provider}/${answer.model} failed: ${answer.error}`);
      continue;
    }
    const head = answer.content.replace(/\s+/g, " ").slice(0, 110);
    console.log(
      `- seat ${answer.seat}: ${answer.provider}/${answer.model} in ${(answer.latencyMs / 1000).toFixed(1)}s` +
        `${answer.fallbackUsed ? ` (fallback: ${answer.answeredBy})` : ""} — ${answer.content.length} chars — ${head}`,
    );
  }

  await closeDb();
  process.exit(0);
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
