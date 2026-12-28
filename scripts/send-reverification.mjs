import "dotenv/config";
import pg from "pg";

/**
 * Phase 2 migration support: send a verification link to every account whose
 * address has never been proven.
 *
 * This script sends mail through the same Firebase Auth project as the app.
 * It does nothing without credentials and says so. Run it with:
 *
 *   DRY_RUN=1 node scripts/send-reverification.mjs
 *   DRY_RUN=0 FIREBASE_WEB_API_KEY=... node scripts/send-reverification.mjs
 */
const url = process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("No database URL. Set SUPABASE_DATABASE_URL or DATABASE_URL.");
  process.exit(1);
}

const apiKey = process.env.FIREBASE_WEB_API_KEY?.trim();
const dryRun = process.env.DRY_RUN !== "0";

const pool = new pg.Pool({ connectionString: url, max: 2 });
const client = await pool.connect();

try {
  const { rows } = await client.query(
    `SELECT id, email FROM users
     WHERE "emailVerified" = false AND email IS NOT NULL AND "deletedAt" IS NULL
     ORDER BY id`,
  );
  console.log(`unverified accounts: ${rows.length}`);

  if (dryRun) {
    console.log("dry run: no email sent. Set DRY_RUN=0 and FIREBASE_WEB_API_KEY to send.");
  } else if (!apiKey) {
    console.error("FIREBASE_WEB_API_KEY is not set; no email sent.");
    process.exitCode = 1;
  } else {
    let sent = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        const response = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ requestType: "VERIFY_EMAIL", email: row.email }),
          },
        );
        if (response.ok) sent += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    console.log(`sent: ${sent}, failed: ${failed}`);
    if (failed > 0) process.exitCode = 1;
  }
} finally {
  client.release();
  await pool.end();
}
