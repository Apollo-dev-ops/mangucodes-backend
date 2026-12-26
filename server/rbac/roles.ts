import { PERMISSIONS } from "./permissions";

export type ScopeType = "platform" | "department" | "community" | "workspace" | "group" | "contest" | "event" | "support";

export interface BuiltInRole {
  key: string;
  scopeType: ScopeType;
  name: string;
  description: string;
  permissions: string[];
}

const P = (keys: string[]) => keys;

export const BUILTIN_ROLES: BuiltInRole[] = [
  // Platform
  { key: "platform.owner", scopeType: "platform", name: "Platform Owner", description: "Ultimate governance authority.", permissions: PERMISSIONS.map((p) => p.key) },
  { key: "platform.admin", scopeType: "platform", name: "Platform Administrator", description: "Broad platform administration.", permissions: ["platform.view", "users.view", "users.manage", "communities.view", "communities.manage_settings", "communities.manage_members", "communities.assign_roles", "communities.manage_channels", "moderation.review_reports", "moderation.remove_content", "moderation.view_history", "security.view_audit"] },
  { key: "platform.security_admin", scopeType: "platform", name: "Security Administrator", description: "Security and audit.", permissions: ["platform.view", "platform.manage_security", "platform.view_audit", "security.view_audit", "security.manage_policies", "security.manage_services", "users.view"] },
  { key: "platform.operations_manager", scopeType: "platform", name: "Operations Manager", description: "Operations oversight.", permissions: ["platform.view", "communities.view", "events.manage", "support.view_tickets", "support.assign", "support.resolve"] },
  { key: "platform.community_ops", scopeType: "platform", name: "Community Operations Manager", description: "Community operations.", permissions: ["platform.view", "communities.view", "communities.manage_settings", "communities.manage_members", "communities.assign_roles", "communities.manage_channels"] },
  { key: "platform.head_moderator", scopeType: "platform", name: "Head Moderator", description: "Head of moderation.", permissions: ["platform.view", "moderation.review_reports", "moderation.remove_content", "moderation.restrict", "moderation.suspend_member", "moderation.view_history", "messages.moderate"] },
  { key: "platform.moderator", scopeType: "platform", name: "Moderator", description: "Moderation.", permissions: ["moderation.review_reports", "moderation.remove_content", "moderation.view_history", "messages.moderate"] },
  { key: "platform.support_specialist", scopeType: "platform", name: "Support Specialist", description: "Support tickets.", permissions: ["support.view_tickets", "support.assign", "support.resolve"] },
  { key: "platform.learning_manager", scopeType: "platform", name: "Learning Manager", description: "Learning operations.", permissions: ["learning.manage_resources", "learning.manage_mentors", "learning.manage_programmes", "learning.review_submissions"] },
  { key: "platform.mentor", scopeType: "platform", name: "Mentor", description: "Mentor role.", permissions: ["learning.review_submissions"] },
  { key: "platform.content_editor", scopeType: "platform", name: "Content Editor", description: "Content editing.", permissions: ["learning.manage_resources"] },
  { key: "platform.contest_manager", scopeType: "platform", name: "Contest Manager", description: "Contest management.", permissions: ["competitions.manage", "competitions.assign_judges", "competitions.review_submissions"] },
  { key: "platform.event_coordinator", scopeType: "platform", name: "Event Coordinator", description: "Event coordination.", permissions: ["events.create", "events.manage", "events.assign_staff"] },
  { key: "platform.technical_operator", scopeType: "platform", name: "Technical Operator", description: "Technical operations.", permissions: ["platform.view", "storage.manage", "ai.view_metrics", "ai.manage_config"] },
  { key: "platform.billing_manager", scopeType: "platform", name: "Billing Manager", description: "Billing management.", permissions: ["platform.view", "platform.manage_billing"] },
  // Community (mirror existing enum)
  { key: "community.owner", scopeType: "community", name: "Community Owner", description: "Community owner.", permissions: ["communities.view", "communities.manage_settings", "communities.manage_members", "communities.assign_roles", "communities.manage_channels", "communities.manage_guidelines", "messages.send", "messages.moderate", "moderation.review_reports", "moderation.remove_content", "moderation.restrict", "moderation.suspend_member", "moderation.view_history"] },
  { key: "community.admin", scopeType: "community", name: "Community Administrator", description: "Community admin.", permissions: ["communities.view", "communities.manage_settings", "communities.manage_members", "communities.assign_roles", "communities.manage_channels", "communities.manage_guidelines", "messages.send", "messages.moderate", "moderation.review_reports", "moderation.remove_content", "moderation.restrict", "moderation.view_history"] },
  { key: "community.moderator", scopeType: "community", name: "Community Moderator", description: "Community moderator.", permissions: ["communities.view", "messages.send", "messages.moderate", "moderation.review_reports", "moderation.remove_content", "moderation.restrict", "moderation.view_history"] },
  { key: "community.mentor", scopeType: "community", name: "Community Mentor", description: "Community mentor.", permissions: ["communities.view", "messages.send", "learning.manage_resources"] },
  { key: "community.contributor", scopeType: "community", name: "Contributor", description: "Contributor.", permissions: ["communities.view", "messages.send"] },
  { key: "community.member", scopeType: "community", name: "Member", description: "Member.", permissions: ["communities.view", "messages.send"] },
  { key: "community.guest", scopeType: "community", name: "Guest", description: "Guest.", permissions: ["communities.view"] },
  // Group
  { key: "group.owner", scopeType: "group", name: "Group Owner", description: "Group owner.", permissions: ["messages.send", "messages.manage_groups"] },
  { key: "group.admin", scopeType: "group", name: "Group Administrator", description: "Group admin.", permissions: ["messages.send", "messages.manage_groups"] },
  { key: "group.member", scopeType: "group", name: "Group Member", description: "Group member.", permissions: ["messages.send"] },
  // Workspace
  { key: "workspace.owner", scopeType: "workspace", name: "Workspace Owner", description: "Workspace owner.", permissions: ["workspaces.manage_settings", "workspaces.manage_members", "workspaces.assign_roles"] },
  { key: "workspace.manager", scopeType: "workspace", name: "Workspace Manager", description: "Workspace manager.", permissions: ["workspaces.manage_members", "workspaces.assign_roles"] },
  { key: "workspace.contributor", scopeType: "workspace", name: "Contributor", description: "Contributor.", permissions: [] },
  { key: "workspace.viewer", scopeType: "workspace", name: "Viewer", description: "Viewer.", permissions: [] },
];

export function builtinRoleByKey(key: string): BuiltInRole | undefined {
  return BUILTIN_ROLES.find((r) => r.key === key);
}

export function builtinRolesForScope(scopeType: ScopeType): BuiltInRole[] {
  return BUILTIN_ROLES.filter((r) => r.scopeType === scopeType);
}