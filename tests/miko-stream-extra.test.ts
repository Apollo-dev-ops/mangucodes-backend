import { describe, expect, it } from "vitest";

import { mikoStreamSchema } from "../server/_core/mikoStream";
import { resolveMikoModel } from "../server/miko/models";

describe("miko stream schema: modes", () => {
  it("accepts chat mode with a message", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi" }).success).toBe(true);
  });

  it("accepts edit mode with message and editMessageId", () => {
    expect(mikoStreamSchema.safeParse({ mode: "edit", message: "new text", editMessageId: 5 }).success).toBe(true);
  });

  it("accepts regenerate mode", () => {
    expect(mikoStreamSchema.safeParse({ mode: "regenerate" }).success).toBe(true);
  });

  it("rejects an unknown mode", () => {
    expect(mikoStreamSchema.safeParse({ mode: "retry" }).success).toBe(false);
  });

  it("caps message length", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "a".repeat(4001) }).success).toBe(false);
  });
});

describe("miko stream schema: attachments", () => {
  it("allows up to 5 attachments", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", attachmentIds: [1, 2, 3, 4, 5] }).success).toBe(true);
  });

  it("rejects more than 5 attachments", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", attachmentIds: [1, 2, 3, 4, 5, 6] }).success).toBe(false);
  });

  it("requires positive integer attachment ids", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", attachmentIds: [0] }).success).toBe(false);
  });
});

describe("miko stream schema: model selection", () => {
  it("accepts a model string", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", model: "some-model" }).success).toBe(true);
  });

  it("rejects a model string over 120 chars", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", model: "x".repeat(121) }).success).toBe(false);
  });

  it("resolves only listed models", () => {
    const models = resolveMikoModel(undefined);
    expect(models).not.toBeNull();
    expect(resolveMikoModel("definitely-not-a-model")).toBeNull();
  });
});

describe("miko stream schema: currentRoute", () => {
  it("accepts a route string", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", currentRoute: "/practice" }).success).toBe(true);
  });

  it("rejects an over-long route", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", currentRoute: "x".repeat(201) }).success).toBe(false);
  });
});
describe("miko stream schema: idempotency", () => {
  it("accepts an idempotency key", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", idempotencyKey: "abc-123" }).success).toBe(true);
  });

  it("rejects an over-long idempotency key", () => {
    expect(mikoStreamSchema.safeParse({ mode: "chat", message: "hi", idempotencyKey: "x".repeat(129) }).success).toBe(false);
  });
});
