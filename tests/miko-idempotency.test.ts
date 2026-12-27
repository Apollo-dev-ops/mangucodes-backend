import { describe, expect, it } from "vitest";

import { mikoStreamSchema } from "../server/_core/mikoStream";

describe("dropped stream retry", () => {
  it("accepts a retry request with the same conversation and idempotency key", () => {
    const result = mikoStreamSchema.safeParse({
      mode: "chat",
      conversationId: 42,
      message: "Say hi",
      idempotencyKey: "retry-key-1",
    });
    expect(result.success).toBe(true);
  });
});
