/**
 * Miko Permissions and Confirmation
 *
 * Implements the permission classes (A-E) and confirmation requirements.
 * Miko must never bypass these because a user asks.
 */

export type PermissionClass = "A" | "B" | "C" | "D" | "E";

export type PermissionContext = {
  userId: number | null;
  role: string;
  staffRole?: string | null;
  isAuthenticated: boolean;
  isOwner?: boolean;
  isMember?: boolean;
};

export type PermissionDecision = {
  allowed: boolean;
  requiresConfirmation: boolean;
  requiresAuth: boolean;
  adminRequired: boolean;
  reason?: string;
};

const CLASS_REQUIRES_AUTH: Record<PermissionClass, boolean> = {
  A: false,
  B: true,
  C: true,
  D: true,
  E: true,
};

const CLASS_REQUIRES_CONFIRMATION: Record<PermissionClass, boolean> = {
  A: false,
  B: false,
  C: true,
  D: true,
  E: true,
};

const CLASS_ADMIN_ONLY: Record<PermissionClass, boolean> = {
  A: false,
  B: false,
  C: false,
  D: false,
  E: true,
};

export function decidePermission(cls: PermissionClass, ctx: PermissionContext): PermissionDecision {
  const requiresAuth = CLASS_REQUIRES_AUTH[cls];
  const requiresConfirmation = CLASS_REQUIRES_CONFIRMATION[cls];
  const adminRequired = CLASS_ADMIN_ONLY[cls];

  if (requiresAuth && !ctx.isAuthenticated) {
    return { allowed: false, requiresConfirmation: false, requiresAuth: true, adminRequired, reason: "Authentication required." };
  }
  if (adminRequired && ctx.role !== "admin") {
    return { allowed: false, requiresConfirmation: false, requiresAuth, adminRequired: true, reason: "Admin access required." };
  }
  if (cls === "B" && !ctx.userId) {
    return { allowed: false, requiresConfirmation: false, requiresAuth: true, adminRequired: false, reason: "User identity required." };
  }
  return { allowed: true, requiresConfirmation, requiresAuth, adminRequired };
}

export function classForTool(toolId: string): PermissionClass {
  // Default mapping; tools declare their own class. This is a fallback.
  if (toolId.startsWith("reminder_create")) return "C";
  if (toolId.startsWith("reminder_cancel") || toolId.startsWith("reminder_edit")) return "D";
  if (toolId.includes("admin")) return "E";
  return "A";
}
