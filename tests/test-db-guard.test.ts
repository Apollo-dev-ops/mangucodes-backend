import { describe, expect, it } from "vitest";
import {
  assertTestDatabaseIsLocal,
  isLocalTestDatabaseHost,
  RemoteTestDatabaseError,
  testDatabaseHost,
  testDatabaseUrl,
} from "../server/_core/testDatabaseGuard";

const local = "postgresql://mangu:mangu@127.0.0.1:55432/mangucodes_test";

/** A test environment object; the guard only reads a few keys. */
const env = (values: Record<string, string> = {}): NodeJS.ProcessEnv => values as NodeJS.ProcessEnv;

describe("test database guard (H3)", () => {
  it("allows loopback hosts", () => {
    for (const host of ["127.0.0.1", "127.0.0.42", "localhost", "app.localhost", "::1", "[::1]", "::ffff:127.0.0.1"]) {
      expect(isLocalTestDatabaseHost(host)).toBe(true);
    }
    expect(() => assertTestDatabaseIsLocal(local, env())).not.toThrow();
    expect(() => assertTestDatabaseIsLocal("postgres://user:pw@localhost:5432/test", env())).not.toThrow();
  });

  it("rejects a remote host without exposing credentials", () => {
    const remote = "postgresql://mangu:supersecret@aws-1-eu-west-1.pooler.supabase.com:5432/postgres";
    expect(isLocalTestDatabaseHost("aws-1-eu-west-1.pooler.supabase.com")).toBe(false);
    let message = "";
    try {
      assertTestDatabaseIsLocal(remote, env());
    } catch (error) {
      expect(error).toBeInstanceOf(RemoteTestDatabaseError);
      message = (error as Error).message;
    }
    expect(message).toContain("aws-1-eu-west-1.pooler.supabase.com");
    expect(message).not.toContain("supersecret");
    expect(message).not.toContain("mangu:");
  });

  it("rejects a remote host that only looks local", () => {
    for (const url of [
      "postgresql://u:p@localhost.example.com:5432/db",
      "postgresql://u:p@notlocalhost:5432/db",
      "postgresql://u:p@10.0.0.5:5432/db",
    ]) {
      expect(() => assertTestDatabaseIsLocal(url, env())).toThrow(RemoteTestDatabaseError);
    }
  });

  it("rejects a malformed URL without printing it", () => {
    let message = "";
    try {
      assertTestDatabaseIsLocal("postgresql://mangu:secret@[::bad/db", env());
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("not a valid PostgreSQL URL");
    expect(message).not.toContain("secret");
    expect(testDatabaseHost("not a url")).toBeNull();
    expect(testDatabaseHost("mysql://u:p@127.0.0.1/db")).toBeNull();
  });

  it("allows a missing URL, because no database is configured", () => {
    expect(() => assertTestDatabaseIsLocal(undefined, env())).not.toThrow();
    expect(() => assertTestDatabaseIsLocal("", env())).not.toThrow();
    expect(() => assertTestDatabaseIsLocal("   ", env())).not.toThrow();
  });

  it("allows a remote host only with the explicit override", () => {
    const remote = "postgresql://u:p@db.example.com:5432/db";
    expect(() => assertTestDatabaseIsLocal(remote, env({ ALLOW_REMOTE_TEST_DB: "1" }))).not.toThrow();
    expect(() => assertTestDatabaseIsLocal(remote, env({ ALLOW_REMOTE_TEST_DB: "true" }))).toThrow(RemoteTestDatabaseError);
    expect(() => assertTestDatabaseIsLocal(remote, env({ ALLOW_REMOTE_TEST_DB: "0" }))).toThrow(RemoteTestDatabaseError);
  });

  it("reads the URL in the same order as server/db.ts", () => {
    expect(testDatabaseUrl(env({ SUPABASE_DATABASE_URL: local, DATABASE_URL: "postgres://a:b@remote/db" }))).toBe(local);
    expect(testDatabaseUrl(env({ DATABASE_URL: local }))).toBe(local);
    expect(testDatabaseUrl(env())).toBeUndefined();
  });
});
