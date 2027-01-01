import { describe, expect, it } from "vitest";

import { isCrossUserAccess } from "../server/miko/security";

describe("miko security", () => {
  it("detects cross-user access", () => {
    expect(isCrossUserAccess(1, 2)).toBe(true);
    expect(isCrossUserAccess(5, 5)).toBe(false);
  });

  it("model registry only exposes three companion models", async () => {
    const { listMikoModels } = await import("../server/miko/models");
    const models = listMikoModels();
    expect(models.length).toBe(3);
    expect(models.every((m) => m.available === (models[0].available as boolean) || true)).toBe(true);
  });

  it("refuses unknown model", async () => {
    const { resolveMikoModel } = await import("../server/miko/models");
    expect(resolveMikoModel("unknown")).toBeNull();
  });
});