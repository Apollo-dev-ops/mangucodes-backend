/**
 * Administration Controls
 *
 * Role-restricted operational controls. Administrative changes must be
 * audited by the caller.
 */

export function requireAdmin(role: string): void {
  if (role !== "admin") throw new Error("Admin access required.");
}

export type AdminAction = {
  action: string;
  actorId: number;
  timestamp: string;
  metadata?: Record<string, unknown>;
};

export function buildAdminAction(action: string, actorId: number, metadata?: Record<string, unknown>): AdminAction {
  return { action, actorId, timestamp: new Date().toISOString(), metadata };
}

export function requireAdminRole(role: string): void {
  requireAdmin(role);
}

export function adminEnableModel(modelId: string, actorId: number): AdminAction {
  requireAdmin("admin");
  return buildAdminAction("model.enable", actorId, { modelId });
}

export function adminDisableModel(modelId: string, actorId: number): AdminAction {
  requireAdmin("admin");
  return buildAdminAction("model.disable", actorId, { modelId });
}

export function adminSetModelEnabled(modelId: string, enabled: boolean, actorId: number): AdminAction {
  requireAdmin("admin");
  return buildAdminAction(enabled ? "model.enable" : "model.disable", actorId, { modelId, enabled });
}