import { defineConfig } from "drizzle-kit";

const connectionString =
  process.env.SUPABASE_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("SUPABASE_DATABASE_URL (or DATABASE_URL) is required to run drizzle commands");
}

/**
 * Incident guard (2026-12-23): `drizzle-kit push --force` is destructive. It
 * dropped the audit table and every RLS policy when SUPABASE_DATABASE_URL in
 * the shell happened to point at production. Schema changes in production are
 * applied as reviewed SQL migrations, never by push. A remote host therefore
 * needs the explicit `ALLOW_REMOTE_DRIZZLE=1` override.
 */
function assertLocalOrExplicit(): void {
  if (process.env.ALLOW_REMOTE_DRIZZLE === "1") return;
  let host = "";
  try {
    host = new URL(connectionString as string).hostname.trim().toLowerCase();
  } catch {
    throw new Error("The database URL is not a valid PostgreSQL URL");
  }
  const local =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.startsWith("127.") ||
    host === "::1" ||
    host === "[::1]";
  if (!local) {
    throw new Error(
      `Refusing to run drizzle-kit against the remote host "${host}". ` +
        "Production schema changes are applied as reviewed SQL migrations. " +
        "Set ALLOW_REMOTE_DRIZZLE=1 only for a deliberate, reviewed operation.",
    );
  }
}

assertLocalOrExplicit();

export default defineConfig({
  schema: "./drizzle/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: connectionString,
  },
});
