/**
 * Miko Application Knowledge Layer
 *
 * Permission requirements for ManguCodes features and actions.
 * Miko must check these before suggesting or executing any action.
 */

export type PermissionRequirement = {
  feature: string;
  requiresAuth: boolean;
  requiresRole?: "admin" | "mentor" | "moderator" | "member";
  requiresOwnership?: boolean;
  requiresMembership?: boolean;
  description: string;
};

export const PERMISSION_REQUIREMENTS: PermissionRequirement[] = [
  // Public features (no auth needed)
  { feature: "view_learning_paths", requiresAuth: false, description: "Anyone can browse learning paths" },
  { feature: "view_lessons", requiresAuth: false, description: "Anyone can read lessons" },
  { feature: "view_practice_problems", requiresAuth: false, description: "Anyone can browse practice problems" },
  { feature: "view_contests", requiresAuth: false, description: "Anyone can view contests" },
  { feature: "view_leaderboard", requiresAuth: false, description: "Anyone can view leaderboards" },
  { feature: "view_events", requiresAuth: false, description: "Anyone can view events" },
  { feature: "view_project_detail", requiresAuth: false, description: "Anyone can view public projects" },
  { feature: "search", requiresAuth: false, description: "Anyone can search" },
  { feature: "view_legal", requiresAuth: false, description: "Anyone can view legal terms" },
  { feature: "view_about", requiresAuth: false, description: "Anyone can view about page" },
  { feature: "view_support", requiresAuth: false, description: "Anyone can view support" },
  { feature: "view_welcome", requiresAuth: false, description: "Anyone can view welcome" },

  // Authenticated features
  { feature: "view_profile", requiresAuth: true, description: "Must be logged in to view own profile" },
  { feature: "view_notifications", requiresAuth: true, description: "Must be logged in to view notifications" },
  { feature: "view_reminders", requiresAuth: true, description: "Must be logged in to view reminders" },
  { feature: "view_saved_items", requiresAuth: true, description: "Must be logged in to view saved items" },
  { feature: "view_library", requiresAuth: true, description: "Must be logged in to view library" },
  { feature: "view_messages", requiresAuth: true, description: "Must be logged in to view messages" },
  { feature: "view_projects", requiresAuth: true, description: "Must be logged in to view own projects" },
  { feature: "view_followers", requiresAuth: true, description: "Must be logged in to view followers" },
  { feature: "view_commons_profile", requiresAuth: true, description: "Must be logged in to view Commons profile" },
  { feature: "view_channels", requiresAuth: true, description: "Must be logged in to view channels" },
  { feature: "view_discover", requiresAuth: true, description: "Must be logged in to discover" },
  { feature: "view_discussions", requiresAuth: true, description: "Must be logged in to view discussions" },
  { feature: "view_connected_services", requiresAuth: true, description: "Must be logged in to manage connected services" },
  { feature: "view_live", requiresAuth: true, description: "Must be logged in to access live rooms" },
  { feature: "view_kahoot", requiresAuth: true, description: "Must be logged in to play Kahoot" },
  { feature: "view_ai_assistant", requiresAuth: true, description: "Must be logged in to use AI assistant" },

  // Role-restricted features
  { feature: "moderation_centre", requiresAuth: true, requiresRole: "moderator", description: "Moderators and admins can access moderation centre" },
  { feature: "community_admin", requiresAuth: true, requiresRole: "admin", description: "Admins can manage communities" },
  { feature: "developer_tools", requiresAuth: true, requiresRole: "admin", description: "Admins can access developer tools" },
  { feature: "council_review", requiresAuth: true, requiresRole: "admin", description: "Admins can access council review" },
  { feature: "course_builder", requiresAuth: true, requiresRole: "mentor", description: "Mentors and admins can build courses" },
  { feature: "set_lesson_video", requiresAuth: true, requiresRole: "mentor", description: "Mentors and admins can set lesson videos" },

  // Ownership-required features
  { feature: "edit_own_profile", requiresAuth: true, requiresOwnership: true, description: "Can only edit own profile" },
  { feature: "edit_own_post", requiresAuth: true, requiresOwnership: true, description: "Can only edit own posts" },
  { feature: "edit_own_project", requiresAuth: true, requiresOwnership: true, description: "Can only edit own projects" },
  { feature: "edit_own_comment", requiresAuth: true, requiresOwnership: true, description: "Can only edit own comments" },
  { feature: "delete_own_content", requiresAuth: true, requiresOwnership: true, description: "Can only delete own content" },
  { feature: "attach_file_to_own_content", requiresAuth: true, requiresOwnership: true, description: "Can only attach files to own content" },

  // Membership-required features
  { feature: "send_channel_message", requiresAuth: true, requiresMembership: true, description: "Must be a channel member to send messages" },
  { feature: "view_private_channel", requiresAuth: true, requiresMembership: true, description: "Must be a member to view private channels" },
  { feature: "view_private_community", requiresAuth: true, requiresMembership: true, description: "Must be a member to view private communities" },
];

/**
 * Check if a user can access a feature.
 */
export function canAccessFeature(
  feature: string,
  user: { id: number; role: string; staffRole?: string } | null,
  context?: { isOwner?: boolean; isMember?: boolean },
): boolean {
  const req = PERMISSION_REQUIREMENTS.find((r) => r.feature === feature);
  if (!req) return false;

  if (!req.requiresAuth) return true;
  if (!user) return false;

  if (req.requiresRole) {
    const role = user.role === "admin" ? "admin" : user.staffRole || "member";
    const roleHierarchy: Record<string, number> = { guest: 0, member: 1, contributor: 2, mentor: 3, moderator: 4, admin: 5 };
    const userLevel = roleHierarchy[role] ?? 0;
    const requiredLevel = roleHierarchy[req.requiresRole] ?? 0;
    if (userLevel < requiredLevel) return false;
  }

  if (req.requiresOwnership && !context?.isOwner) return false;
  if (req.requiresMembership && !context?.isMember) return false;

  return true;
}

/**
 * Get all features accessible by a user.
 */
export function accessibleFeatures(user: { id: number; role: string; staffRole?: string } | null): PermissionRequirement[] {
  return PERMISSION_REQUIREMENTS.filter((r) => canAccessFeature(r.feature, user));
}