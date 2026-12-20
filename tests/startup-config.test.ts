import { describe, expect, it } from "vitest";
import { shouldSeed } from "../server/_core/startupConfig";

describe("production seed gate (M7)", () => {
  it.each([
    ["true", {}, true],
    ["true", { NODE_ENV: "production" }, true],
    ["false", {}, false],
    ["false", { NODE_ENV: "production" }, false],
    ["1", { NODE_ENV: "production" }, false],
    ["yes", { NODE_ENV: "production" }, false],
    ["TRUE", { NODE_ENV: "production" }, false],
    [" true ", { NODE_ENV: "production" }, false],
    ["", { NODE_ENV: "production" }, false],
    [undefined, { NODE_ENV: "production" }, false],
    [undefined, {}, true],
    [undefined, { NODE_ENV: "development" }, true],
    ["1", {}, true],
    ["yes", {}, true],
    [undefined, { NODE_ENV: "test" }, true],
  ] as const)("SEED_ON_START=%s with %o seeds=%s", (value, extraEnv, expected) => {
    const env = { ...extraEnv, ...(value === undefined ? {} : { SEED_ON_START: value }) } as NodeJS.ProcessEnv;
    expect(shouldSeed(env)).toBe(expected);
  });

  it("never seeds production for an ambiguous value", () => {
    for (const value of ["Y", "y", "on", "0", "2", "yes please"]) {
      expect(shouldSeed({ NODE_ENV: "production", SEED_ON_START: value })).toBe(false);
    }
  });
});
