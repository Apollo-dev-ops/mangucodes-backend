import { describe, expect, it } from "vitest";

import { decidePermission, classForTool } from "../server/miko/permissions";

describe("decidePermission", () => {
  it("requires auth for class B", () => {
    const decision = decidePermission("B", { userId: 1, role: "user", isAuthenticated: false });
    expect(decision.allowed).toBe(false);
    expect(decision.requiresAuth).toBe(true);
  });

  it("allows authenticated class B", () => {
    const decision = decidePermission("B", { userId: 1, role: "user", isAuthenticated: true });
    expect(decision.allowed).toBe(true);
    expect(decision.requiresConfirmation).toBe(false);
  });

  it("requires confirmation for class C", () => {
    const decision = decidePermission("C", { userId: 1, role: "user", isAuthenticated: true });
    expect(decision.allowed).toBe(true);
    expect(decision.requiresConfirmation).toBe(true);
  });

  it("requires admin for class E", () => {
    const userDecision = decidePermission("E", { userId: 1, role: "user", isAuthenticated: true });
    expect(userDecision.allowed).toBe(false);
    expect(userDecision.adminRequired).toBe(true);
    const adminDecision = decidePermission("E", { userId: 2, role: "admin", isAuthenticated: true });
    expect(adminDecision.allowed).toBe(true);
  });

  it("allows class A without auth", () => {
    const decision = decidePermission("A", { userId: null, role: "user", isAuthenticated: false });
    expect(decision.allowed).toBe(true);
    expect(decision.requiresAuth).toBe(false);
  });

  it("requires user identity for class B", () => {
    const decision = decidePermission("B", { userId: null, role: "user", isAuthenticated: true });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toContain("identity");
  });
});

describe("classForTool", () => {
  it("maps reminder tools to C or D", () => {
    expect(classForTool("reminder_create")).toBe("C");
    expect(classForTool("reminder_cancel")).toBe("D");
    expect(classForTool("reminder_edit")).toBe("D");
  });

  it("maps admin tools to E", () => {
    expect(classForTool("admin_delete")).toBe("E");
  });

  it("defaults to A", () => {
    expect(classForTool("navigation_lookup")).toBe("A");
  });
});