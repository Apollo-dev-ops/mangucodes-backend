import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { appRouter } from "../server/routers";
import { resolveWebFile } from "../server/_core/index";
import type { TrpcContext } from "../server/_core/context";

function makeCtx(role: "user" | "admin" | null): TrpcContext {
  const user = role
    ? ({
        id: role === "admin" ? 999 : 1,
        openId: "u",
        email: "u@example.com",
        name: "U",
        loginMethod: "email/password",
        role,
        isBot: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      } as TrpcContext["user"])
    : null;
  return {
    user,
    bot: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("moderation authorization", () => {
  it("rejects anonymous access to the report queue", async () => {
    const caller = appRouter.createCaller(makeCtx(null));
    await expect(caller.commons.moderation.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("blocks non-admin users from listing reports", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(caller.commons.moderation.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("blocks non-admin users from resolving reports", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(
      caller.commons.moderation.resolve({
        reportId: 1,
        action: "warn",
        scope: "message",
        reason: "test resolution",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("production web build resolver", () => {
  it("falls back to the exported index page for unknown routes", () => {
    expect(resolveWebFile("/tmp/definitely-not-a-build", ["unknown"])).toBeNull();
  });

  it("resolves a nested page when the file exists", () => {
    const root = mkdtempSync(path.join(tmpdir(), "mangucodes-routes-"));
    mkdirSync(path.join(root, "learn", "[path]"), { recursive: true });
    writeFileSync(path.join(root, "learn", "[path]", "[lesson].html"), "lesson");
    expect(resolveWebFile(root, ["learn", "python", "intro"])).toBe(path.join(root, "learn", "[path]", "[lesson].html"));
    rmSync(root, { recursive: true, force: true });
  });
});
