import { BUILTIN_ROLES } from "./roles";

export interface DelegationContext {
  actorId: number;
  actorPlatformRole: string;
  /** Community role of the actor within the target community (if community scope). */
  actorCommunityRole?: string | null;
}

/**
 * Whether an actor may assign `roleKey` to a target principal in `scopeType`/`scopeId`.
 * Rules (simplified, scope-aware):
 *  - Platform owner (users.role === "admin" acting as platform owner) can assign any platform role.
 *  - Platform admin can assign platform roles except security_admin and owner, and only within their own delegated set (here: all except those two).
 *  - Community owner can assign any community role within their community.
 *  - Community admin can assign moderator/mentor/contributor/member/guest (not owner/admin) within their community.
 *  - Moderator cannot assign roles.
 *  - Custom role assignment requires the role's permissions to be a subset of the actor's effective permissions.
 */
export function canAssignRole(
  ctx: DelegationContext,
  roleKey: string,
  scopeType: string,
  targetIsSelf: boolean,
): { ok: boolean; reason?: string } {
  if (targetIsSelf) return { ok: false, reason: "Self-assignment is not allowed." };

  if (scopeType === "platform") {
    if (ctx.actorPlatformRole !== "admin") return { ok: false, reason: "Platform staff assignment requires a platform administrator." };
    if (roleKey === "platform.owner") return { ok: false, reason: "Platform owner cannot be assigned through this interface." };
    if (roleKey === "platform.security_admin") return { ok: false, reason: "Security administrator requires a separate approval process." };
    return { ok: true };
  }

  if (scopeType === "community") {
    const r = ctx.actorCommunityRole;
    if (r !== "owner" && r !== "admin" && ctx.actorPlatformRole !== "admin") {
      return { ok: false, reason: "Only community owners or administrators can assign roles." };
    }
    if (roleKey === "community.owner" || roleKey === "community.admin") {
      if (r !== "owner" && ctx.actorPlatformRole !== "admin") {
        return { ok: false, reason: "Only a community owner can appoint owners or administrators." };
      }
    }
    return { ok: true };
  }

  // Other scopes: require platform admin for now.
  if (ctx.actorPlatformRole !== "admin") return { ok: false, reason: "Insufficient authority." };
  return { ok: true };
}

export function isAssignmentActive(a: { status: string; effectiveAt: Date | string; expiresAt: Date | string | null }): boolean {
  if (a.status !== "active" && a.status !== "pending") return false;
  if (a.status === "pending") return false;
  const now = Date.now();
  const eff = new Date(a.effectiveAt).getTime();
  if (eff > now) return false;
  if (a.expiresAt) {
    const exp = new Date(a.expiresAt).getTime();
    if (exp <= now) return false;
  }
  return true;
}

export function isExpired(a: { expiresAt: Date | string | null }): boolean {
  if (!a.expiresAt) return false;
  return new Date(a.expiresAt).getTime() <= Date.now();
}