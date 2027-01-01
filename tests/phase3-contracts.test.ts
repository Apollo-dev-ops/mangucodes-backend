import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

describe("Phase 3 navigation and contracts", () => {
  it("ships a reachable 404 page", () => {
    expect(existsSync(new URL("../app/+not-found.tsx", import.meta.url))).toBe(true);
    const source = readFileSync(new URL("../app/+not-found.tsx", import.meta.url), "utf8");
    expect(source).toContain("export default function NotFoundScreen");
    expect(source).toContain("Go to club home");
  });

  it("drives the tab nav from one shared config array", () => {
    const source = readFileSync(new URL("../app/(tabs)/_layout.tsx", import.meta.url), "utf8");
    expect(source).toContain("const TABS:");
    // Every tab item is rendered through the shared map, not hand-written.
    expect(source).toContain("TABS.map((tab,");
  });

  it("keeps the resend-verification contract as { message }", () => {
    const source = readFileSync(new URL("../server/_core/firebaseAuth.ts", import.meta.url), "utf8");
    const start = source.indexOf('app.post("/api/auth/resend-verification"');
    const end = source.indexOf('app.post("/api/push/register"');
    const block = source.slice(start, end);
    expect(block).toContain('res.json({ message: "If an account needs verification, a new link has been sent." })');
  });
});