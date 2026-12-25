/**
 * Miko Application Knowledge Layer
 *
 * Capability registry: what Miko can and cannot do.
 * Every capability maps to a tool, a permission class, and a backend endpoint.
 */

export type PermissionClass = "A" | "B" | "C" | "D" | "E";

export type Capability = {
  id: string;
  name: string;
  description: string;
  permissionClass: PermissionClass;
  tool: string;
  requiresAuth: boolean;
  requiresConfirmation: boolean;
  adminOnly: boolean;
};

export const CAPABILITY_REGISTRY: Capability[] = [
  // Class A: Immediate assistance (no confirmation needed)
  { id: "explain_feature", name: "Explain Feature", description: "Explain a ManguCodes feature", permissionClass: "A", tool: "feature_search", requiresAuth: false, requiresConfirmation: false, adminOnly: false },
  { id: "search_navigation", name: "Search Navigation", description: "Find where a feature is located", permissionClass: "A", tool: "navigation_lookup", requiresAuth: false, requiresConfirmation: false, adminOnly: false },
  { id: "open_route", name: "Open Route", description: "Open a verified application route", permissionClass: "A", tool: "route_opener", requiresAuth: true, requiresConfirmation: false, adminOnly: false },
  { id: "search_resources", name: "Search Resources", description: "Search learning resources", permissionClass: "A", tool: "resource_search", requiresAuth: false, requiresConfirmation: false, adminOnly: false },
  { id: "search_contests", name: "Search Contests", description: "Find contests", permissionClass: "A", tool: "contest_search", requiresAuth: false, requiresConfirmation: false, adminOnly: false },
  { id: "search_communities", name: "Search Communities", description: "Find communities", permissionClass: "A", tool: "community_search", requiresAuth: false, requiresConfirmation: false, adminOnly: false },
  { id: "get_documentation", name: "Get Documentation", description: "Retrieve feature documentation", permissionClass: "A", tool: "doc_retrieval", requiresAuth: false, requiresConfirmation: false, adminOnly: false },
  { id: "explain_workflow", name: "Explain Workflow", description: "Explain how to complete a task", permissionClass: "A", tool: "feature_search", requiresAuth: false, requiresConfirmation: false, adminOnly: false },

  // Class B: Authenticated personal information
  { id: "view_progress", name: "View Progress", description: "View learning progress and XP", permissionClass: "B", tool: "user_context", requiresAuth: true, requiresConfirmation: false, adminOnly: false },
  { id: "view_rank", name: "View Rank", description: "View rank and XP information", permissionClass: "B", tool: "user_context", requiresAuth: true, requiresConfirmation: false, adminOnly: false },
  { id: "view_profile", name: "View Profile", description: "View own profile", permissionClass: "B", tool: "user_context", requiresAuth: true, requiresConfirmation: false, adminOnly: false },
  { id: "view_notifications", name: "View Notifications", description: "View notifications", permissionClass: "B", tool: "user_context", requiresAuth: true, requiresConfirmation: false, adminOnly: false },

  // Class C: User-approved creation
  { id: "create_reminder", name: "Create Reminder", description: "Create a scheduled reminder", permissionClass: "C", tool: "reminder_create", requiresAuth: true, requiresConfirmation: true, adminOnly: false },
  { id: "edit_reminder", name: "Edit Reminder", description: "Edit an existing reminder", permissionClass: "C", tool: "reminder_edit", requiresAuth: true, requiresConfirmation: true, adminOnly: false },
  { id: "cancel_reminder", name: "Cancel Reminder", description: "Cancel a reminder", permissionClass: "C", tool: "reminder_cancel", requiresAuth: true, requiresConfirmation: true, adminOnly: false },
  { id: "create_project", name: "Create Project", description: "Create a new project", permissionClass: "C", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: false },

  // Class D: Consequential actions
  { id: "delete_content", name: "Delete Content", description: "Delete user content", permissionClass: "D", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: false },
  { id: "send_message", name: "Send Message", description: "Send a community message", permissionClass: "D", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: false },
  { id: "change_settings", name: "Change Settings", description: "Change application settings", permissionClass: "D", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: false },
  { id: "send_invitation", name: "Send Invitation", description: "Send an invitation", permissionClass: "D", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: false },

  // Class E: Administrative actions
  { id: "moderate_content", name: "Moderate Content", description: "Moderate community content", permissionClass: "E", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: true },
  { id: "manage_users", name: "Manage Users", description: "Manage user accounts", permissionClass: "E", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: true },
  { id: "manage_communities", name: "Manage Communities", description: "Manage community settings", permissionClass: "E", tool: "workflow_executor", requiresAuth: true, requiresConfirmation: true, adminOnly: true },
];

/**
 * Look up a capability by ID.
 */
export function findCapability(id: string): Capability | undefined {
  return CAPABILITY_REGISTRY.find((c) => c.id === id);
}

/**
 * Get capabilities by permission class.
 */
export function capabilitiesByClass(cls: PermissionClass): Capability[] {
  return CAPABILITY_REGISTRY.filter((c) => c.permissionClass === cls);
}

/**
 * Get capabilities available to a non-admin user.
 */
export function userCapabilities(): Capability[] {
  return CAPABILITY_REGISTRY.filter((c) => !c.adminOnly);
}

/**
 * Get capabilities available to an admin user.
 */
export function adminCapabilities(): Capability[] {
  return CAPABILITY_REGISTRY;
}