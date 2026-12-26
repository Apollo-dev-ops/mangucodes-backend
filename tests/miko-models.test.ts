import { describe, expect, it } from "vitest";

import { listMikoModels, resolveMikoModel, defaultMikoModel } from "../server/miko/models";

describe("miko models", () => {
  it("lists at least one companion model", () => {
    const models = listMikoModels();
    expect(models.length).toBeGreaterThan(0);
    expect(models.every((m) => m.provider === "nvidia")).toBe(true);
  });

  it("marks exactly one model as default", () => {
    const models = listMikoModels();
    expect(models.filter((m) => m.default).length).toBe(1);
  });

  it("resolves a listed model by id", () => {
    const models = listMikoModels();
    expect(resolveMikoModel(models[0].id)?.id).toBe(models[0].id);
  });

  it("refuses an unknown model", () => {
    expect(resolveMikoModel("not-a-real-model")).toBeNull();
  });

  it("returns the default when no id is given", () => {
    const models = listMikoModels();
    const resolved = resolveMikoModel(undefined);
    expect(resolved?.id).toBe(models.find((m) => m.default)?.id);
  });

  it("defaultMikoModel returns a model", () => {
    expect(defaultMikoModel()).not.toBeNull();
  });
});