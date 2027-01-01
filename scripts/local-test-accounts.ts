/**
 * Create local test accounts with an active session each.
 *
 * Development only. The script refuses a remote database, because it writes
 * users and sessions directly. Use it to sign in to the web build without
 * Firebase.
 *
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55433/postgres \
 *     npx tsx scripts/local-test-accounts.ts
 *
 * It prints the cookie values. Set them in the browser, then open the app.
 */

import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";

const SESSION_COOKIE = "mangucodes_local_session_028299261649559";
const CSRF_COOKIE = "mangucodes_csrf_token";
const SESSION_DAYS = 7;

const ACCOUNTS = [
  { openId: "local-admin", name: "Local Admin", email: "admin@local.test", role: "admin" as const, username: "localadmin" },
  { openId: "local-member", name: "Local Member", email: "member@local.test", role: "user" as const, username: "localmember" },
];

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function main() {
  const url = process.env.SUPABASE_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
  if (!url) throw new Error("DATABASE_URL is required.");
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(`Refusing to seed a non-local database (${host}).`);
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    for (const account of ACCOUNTS) {
      const [user] = (
        await client.query(
          `insert into users ("openId", name, email, "loginMethod", role, "emailVerified")
           values ($1, $2, $3, 'local', $4, true)
           on conflict ("openId") do update set role = excluded.role, "emailVerified" = true
           returning id`,
          [account.openId, account.name, account.email, account.role],
        )
      ).rows;

      await client.query(
        `insert into profiles ("userId", "displayName", username)
         values ($1, $2, $3)
         on conflict do nothing`,
        [user.id, account.name, account.username],
      );

      // Retire earlier test sessions so only the newest token works.
      await client.query(`update auth_sessions set "revokedAt" = now() where "userId" = $1 and "revokedAt" is null`, [user.id]);

      const token = randomBytes(32).toString("hex");
      const csrf = randomBytes(24).toString("hex");
      await client.query(
        `insert into auth_sessions ("userId", "tokenHash", "csrfTokenHash", "expiresAt", "deviceLabel")
         values ($1, $2, $3, now() + ($4 || ' days')::interval, 'local test account')`,
        [user.id, sha256(token), sha256(csrf), String(SESSION_DAYS)],
      );

      console.log(`\n${account.role.toUpperCase()} ${account.email} (user ${user.id})`);
      console.log(`  ${SESSION_COOKIE}=${token}`);
      console.log(`  ${CSRF_COOKIE}=${csrf}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
