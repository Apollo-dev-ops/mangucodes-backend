import { describe, expect, it } from "vitest";
import { appRouter } from "../server/routers";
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

describe("new routers auth", () => {
  it("integration.requestAi requires auth", async () => {
    const caller = appRouter.createCaller(makeCtx(null));
    await expect(
      caller.integration.requestAi({ kind: "answer", payload: {}, idempotencyKey: "12345678" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("integration.listPending requires admin", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(caller.integration.listPending()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("aiFeedback.submit requires auth", async () => {
    const caller = appRouter.createCaller(makeCtx(null));
    await expect(
      caller.aiFeedback.submit({ rating: "helpful" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("knowledge.add non-admin cannot mark verified", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(
      caller.knowledge.add({ title: "title", content: "c".repeat(20), verified: true }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("aiSecurity.listIncidents requires admin", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(caller.aiSecurity.listIncidents()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("council.review requires admin", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(caller.council.review({ question: "Is this design sound?" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("council.review requires auth", async () => {
    const caller = appRouter.createCaller(makeCtx(null));
    await expect(caller.council.review({ question: "Is this design sound?" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("modelVersions.register requires admin", async () => {
    const caller = appRouter.createCaller(makeCtx("user"));
    await expect(
      caller.modelVersions.register({ name: "m", provider: "p", config: {} }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
