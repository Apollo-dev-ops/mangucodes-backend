import { isIP } from "node:net";

/**
 * H3: a test run must never write to a shared database.
 *
 * `server/db.ts` reads `SUPABASE_DATABASE_URL` from the environment, and a
 * developer machine often has the production value there. This guard runs
 * before any test file touches the database and refuses a host that is not
 * loopback. `ALLOW_REMOTE_TEST_DB=1` is the deliberate escape hatch.
 *
 * Error messages name the host only. Credentials are never printed.
 */
export class RemoteTestDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemoteTestDatabaseError";
  }
}

export function isLocalTestDatabaseHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  const family = isIP(host);
  if (family === 4) return host.startsWith("127.");
  if (family === 6) {
    if (host === "::1" || host === "0:0:0:0:0:0:0:1") return true;
    // IPv4-mapped loopback: ::ffff:127.x.x.x or ::ffff:7f00:1
    return /^::ffff:(127\.|7f[0-9a-f]{2}:)/i.test(host);
  }
  return false;
}

/** Host name of a database URL, or null when the value is not a URL. */
export function testDatabaseHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") return null;
    return parsed.hostname || null;
  } catch {
    return null;
  }
}

export function assertTestDatabaseIsLocal(url: string | undefined, env: NodeJS.ProcessEnv = process.env): void {
  if (env.ALLOW_REMOTE_TEST_DB === "1") return;
  if (!url || !url.trim()) return;
  const host = testDatabaseHost(url.trim());
  if (!host) {
    throw new RemoteTestDatabaseError(
      "The test database URL is not a valid PostgreSQL URL. Use a local one, for example postgresql://user:password@127.0.0.1:5432/test. The value is not shown here on purpose.",
    );
  }
  if (isLocalTestDatabaseHost(host)) return;
  throw new RemoteTestDatabaseError(
    `Refusing to run tests against the remote database host "${host}". Point SUPABASE_DATABASE_URL at a local PostgreSQL (see docs/security/LOCAL_TEST_DATABASE.md), or set ALLOW_REMOTE_TEST_DB=1 when you accept writes to a shared database.`,
  );
}

/** The URL the application would use, in the same order as `server/db.ts`. */
export function testDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.SUPABASE_DATABASE_URL || env.DATABASE_URL;
}
