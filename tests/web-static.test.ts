import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveWebFile } from "../server/_core/index";

let root = "";
let outside = "";

beforeAll(() => {
  const base = mkdtempSync(path.join(tmpdir(), "mangucodes-web-"));
  root = path.join(base, "web-build");
  outside = path.join(base, "outside.html");
  mkdirSync(path.join(root, "learn", "[path]"), { recursive: true });
  mkdirSync(path.join(root, "course"), { recursive: true });
  writeFileSync(path.join(root, "index.html"), "root");
  writeFileSync(path.join(root, "about.html"), "about");
  writeFileSync(path.join(root, "[slug].html"), "dynamic slug");
  writeFileSync(path.join(root, "course", "[slug].html"), "course slug");
  writeFileSync(path.join(root, "learn", "[path]", "[lesson].html"), "lesson");
  writeFileSync(outside, "secret");
});

afterAll(() => {
  if (root) rmSync(path.dirname(root), { recursive: true, force: true });
});

describe("resolveWebFile", () => {
  it("serves static and dynamic Expo Router pages", () => {
    expect(resolveWebFile(root, ["about"])).toBe(path.join(root, "about.html"));
    expect(resolveWebFile(root, ["anything"])).toBe(path.join(root, "[slug].html"));
    expect(resolveWebFile(root, ["course", "python"])).toBe(path.join(root, "course", "[slug].html"));
    expect(resolveWebFile(root, ["learn", "python", "intro"])).toBe(
      path.join(root, "learn", "[path]", "[lesson].html"),
    );
  });

  it("returns null for unknown paths so the caller can fall back", () => {
    expect(resolveWebFile(root, ["learn", "missing"])).toBeNull();
  });

  it("never resolves files outside the web build directory", () => {
    expect(resolveWebFile(root, ["..", "outside"])).toBeNull();
    expect(resolveWebFile(root, ["..", "outside.html"])).toBeNull();
    expect(resolveWebFile(root, [".", "about"])).toBeNull();
    expect(resolveWebFile(root, ["..\\outside"])).toBeNull();
  });
});
