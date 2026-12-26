/**
 * Central permission registry for ManguCodes.
 *
 * Permissions are stable, namespaced keys. Every privileged operation checks
 * one of these keys server-side. The frontend only displays what the backend
 * authorises; it never invents permission strings.
 */

export type PermissionKey = string;

export interface PermissionDefinition {
  key: string;
  label: string;
  description: string;
  category: string;
}

export const PERMISSION_CATEGORIES = [
  "platform",
  "users",
  "communities",
  "messaging",
  "moderation",
  "learning",
  "competitions",
  "events",
  "workspaces",
  "support",
  "storage_ai",
  "security",
  "billing",
] as const;

export const PERMISSIONS: PermissionDefinition[] = [
  // Platform
  { key: "platform.view", label: "View platform dashboard", description: "View platform-level information.", category: "platform" },
  { key: "platform.manage_staff", label: "Manage platform staff", description: "Assign and revoke platform roles.", category: "platform" },
  { key: "platform.manage_roles", label: "Manage role definitions", description: "Create, edit and deactivate roles.", category: "platform" },
  { key: "platform.view_audit", label: "View audit history", description: "Read role and permission audit events.", category: "platform" },
  { key: "platform.manage_security", label: "Manage security policies", description: "Change security and access policies.", category: "platform" },
  { key: "platform.manage_billing", label: "Manage billing", description: "Manage billing settings.", category: "platform" },
  // Users
  { key: "users.view", label: "View users", description: "View user accounts.", category: "users" },
  { key: "users.manage", label: "Manage user accounts", description: "Edit and suspend accounts.", category: "users" },
  { key: "users.suspend", label: "Suspend accounts", description: "Suspend or restore accounts.", category: "users" },
  // Communities
  { key: "communities.view", label: "View communities", description: "View community details.", category: "communities" },
  { key: "communities.manage_settings", label: "Manage community settings", description: "Edit community settings and rules.", category: "communities" },
  { key: "communities.manage_members", label: "Manage community membership", description: "Approve, reject and remove members.", category: "communities" },
  { key: "communities.assign_roles", label: "Assign community roles", description: "Appoint and revoke community officials.", category: "communities" },
  { key: "communities.manage_channels", label: "Manage channels", description: "Create and manage channels.", category: "communities" },
  { key: "communities.manage_guidelines", label: "Manage guidelines", description: "Edit community guidelines.", category: "communities" },
  // Messaging
  { key: "messages.send", label: "Send messages", description: "Send messages in conversations.", category: "messaging" },
  { key: "messages.moderate", label: "Moderate messages", description: "Remove or restrict messages.", category: "messaging" },
  { key: "messages.manage_groups", label: "Manage group conversations", description: "Manage group membership and settings.", category: "messaging" },
  // Moderation
  { key: "moderation.review_reports", label: "Review reports", description: "Review moderation reports.", category: "moderation" },
  { key: "moderation.remove_content", label: "Remove content", description: "Remove content.", category: "moderation" },
  { key: "moderation.restrict", label: "Restrict messaging", description: "Restrict a member's messaging.", category: "moderation" },
  { key: "moderation.suspend_member", label: "Suspend community membership", description: "Suspend a member from a community.", category: "moderation" },
  { key: "moderation.view_history", label: "View moderation history", description: "View moderation actions.", category: "moderation" },
  // Learning
  { key: "learning.manage_resources", label: "Manage learning resources", description: "Create and edit learning content.", category: "learning" },
  { key: "learning.manage_mentors", label: "Manage mentors", description: "Assign mentor roles.", category: "learning" },
  { key: "learning.manage_programmes", label: "Manage programmes", description: "Manage courses and paths.", category: "learning" },
  { key: "learning.review_submissions", label: "Review submissions", description: "Review educational submissions.", category: "learning" },
  // Competitions
  { key: "competitions.manage", label: "Manage contests", description: "Create and manage contests.", category: "competitions" },
  { key: "competitions.assign_judges", label: "Assign judges", description: "Assign contest judges.", category: "competitions" },
  { key: "competitions.review_submissions", label: "Review competition submissions", description: "Review competition submissions.", category: "competitions" },
  // Events
  { key: "events.create", label: "Create events", description: "Create events.", category: "events" },
  { key: "events.manage", label: "Manage events", description: "Manage events.", category: "events" },
  { key: "events.assign_staff", label: "Assign event staff", description: "Assign event staff.", category: "events" },
  // Workspaces
  { key: "workspaces.manage_settings", label: "Manage workspace settings", description: "Manage workspace settings.", category: "workspaces" },
  { key: "workspaces.manage_members", label: "Manage workspace members", description: "Manage workspace membership.", category: "workspaces" },
  { key: "workspaces.assign_roles", label: "Assign workspace roles", description: "Assign workspace roles.", category: "workspaces" },
  // Support
  { key: "support.view_tickets", label: "View support tickets", description: "View support tickets.", category: "support" },
  { key: "support.assign", label: "Assign tickets", description: "Assign support tickets.", category: "support" },
  { key: "support.resolve", label: "Resolve tickets", description: "Resolve support tickets.", category: "support" },
  // Storage & AI
  { key: "storage.manage", label: "Manage storage operations", description: "Manage approved storage operations.", category: "storage_ai" },
  { key: "ai.view_metrics", label: "View AI usage metrics", description: "View AI usage metrics.", category: "storage_ai" },
  { key: "ai.manage_config", label: "Manage AI configuration", description: "Manage AI service configuration.", category: "storage_ai" },
  // Security
  { key: "security.view_audit", label: "View security audit", description: "View security audit events.", category: "security" },
  { key: "security.manage_policies", label: "Manage security policies", description: "Manage security policies.", category: "security" },
  { key: "security.manage_services", label: "Manage service identities", description: "Manage service identities.", category: "security" },
];

export const PERMISSION_KEYS = new Set(PERMISSIONS.map((p) => p.key));

export function isValidPermission(key: string): boolean {
  return PERMISSION_KEYS.has(key);
}

export function validatePermissions(keys: string[]): { ok: boolean; invalid: string[] } {
  const invalid = keys.filter((k) => !PERMISSION_KEYS.has(k));
  return { ok: invalid.length === 0, invalid };
}

export function permissionsByCategory(): Record<string, PermissionDefinition[]> {
  const out: Record<string, PermissionDefinition[]> = {};
  for (const p of PERMISSIONS) {
    (out[p.category] ??= []).push(p);
  }
  return out;
}