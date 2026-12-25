/**
 * Miko Application Knowledge Layer
 *
 * Feature catalogue: verified list of ManguCodes features, their descriptions,
 * and the routes/tools associated with them. Miko must only reference features
 * from this catalogue and never invent feature names.
 */

export type FeatureCategory =
  | "learning"
  | "practice"
  | "community"
  | "contests"
  | "projects"
  | "events"
  | "account"
  | "admin"
  | "integrations"
  | "ai";

export type Feature = {
  id: string;
  name: string;
  category: FeatureCategory;
  description: string;
  route?: string;
  access: "public" | "authenticated" | "role_restricted";
  keywords: string[];
};

export const FEATURE_CATALOGUE: Feature[] = [
  // Learning
  { id: "learning_paths", name: "Learning Paths", category: "learning", description: "Structured learning paths with lessons, progress tracking, and enrollment", route: "/learn", access: "public", keywords: ["learn", "paths", "courses", "lessons"] },
  { id: "lesson_viewer", name: "Lesson Viewer", category: "learning", description: "Read lessons with code examples and embedded videos", route: "/learn/[path]/[lesson]", access: "public", keywords: ["lesson", "content", "reading", "video"] },
  { id: "course_builder", name: "Course Builder", category: "learning", description: "Create and manage courses (mentors only)", route: "/course-builder", access: "role_restricted", keywords: ["course", "builder", "create", "mentor"] },
  { id: "study_sessions", name: "Study Sessions", category: "learning", description: "Focused study sessions on specific topics", route: "/study", access: "authenticated", keywords: ["study", "session", "focus"] },
  { id: "enrollment", name: "Enrollment", category: "learning", description: "Enroll in learning paths and track progress", access: "authenticated", keywords: ["enroll", "progress", "tracking"] },
  { id: "lesson_completion", name: "Lesson Completion", category: "learning", description: "Mark lessons as complete and earn XP", access: "authenticated", keywords: ["complete", "lesson", "xp", "progress"] },

  // Practice
  { id: "practice_problems", name: "Practice Problems", category: "practice", description: "Browse and solve coding problems from multiple platforms", route: "/practice", access: "public", keywords: ["practice", "problems", "coding", "exercises"] },
  { id: "code_judge", name: "Code Judge", category: "practice", description: "Submit code and run against hidden test cases", route: "/problem/[slug]", access: "public", keywords: ["judge", "submit", "code", "test", "run"] },
  { id: "submissions", name: "Submissions", category: "practice", description: "View your practice submission history", route: "/submissions", access: "authenticated", keywords: ["submissions", "history", "results"] },
  { id: "multi_platform", name: "Multi-Platform Problems", category: "practice", description: "Problems from ManguCodes, Codeforces, and LeetCode", access: "public", keywords: ["codeforces", "leetcode", "platform", "external"] },

  // Community
  { id: "commons", name: "Commons", category: "community", description: "Community channels, discussions, and direct messaging", route: "/community", access: "authenticated", keywords: ["commons", "community", "channels", "chat"] },
  { id: "direct_messages", name: "Direct Messages", category: "community", description: "Private one-on-one conversations", route: "/messages", access: "authenticated", keywords: ["dm", "direct message", "private", "chat"] },
  { id: "group_messages", name: "Group Messages", category: "community", description: "Group conversations", route: "/messages", access: "authenticated", keywords: ["group", "chat", "conversation"] },
  { id: "channels", name: "Channels", category: "community", description: "Public and private community channels", route: "/channels", access: "authenticated", keywords: ["channels", "rooms", "chat"] },
  { id: "discussions", name: "Discussions", category: "community", description: "Structured discussion threads", route: "/discussions", access: "authenticated", keywords: ["discussions", "threads", "topics"] },
  { id: "member_directory", name: "Member Directory", category: "community", description: "Browse and search community members", route: "/members", access: "authenticated", keywords: ["members", "directory", "people", "search"] },
  { id: "member_profile", name: "Member Profile", category: "community", description: "View member profiles with skills and presence", route: "/commons-profile", access: "authenticated", keywords: ["profile", "member", "skills", "presence"] },
  { id: "discover", name: "Discover", category: "community", description: "Discover communities, channels, and members", route: "/discover", access: "authenticated", keywords: ["discover", "find", "explore"] },
  { id: "reactions", name: "Reactions", category: "community", description: "React to messages with emojis", access: "authenticated", keywords: ["reactions", "emoji", "like"] },
  { id: "threads", name: "Threads", category: "community", description: "Reply in threads to keep conversations organized", access: "authenticated", keywords: ["threads", "replies", "nested"] },
  { id: "moderation", name: "Moderation", category: "community", description: "Report content and moderate communities", route: "/moderation", access: "role_restricted", keywords: ["moderation", "report", "moderate", "admin"] },

  // Contests
  { id: "contests", name: "Contests", category: "contests", description: "Browse and participate in coding contests", route: "/contests", access: "public", keywords: ["contests", "competition", "events"] },
  { id: "contest_detail", name: "Contest Detail", category: "contests", description: "View contest details, problems, and leaderboard", route: "/contest/[slug]", access: "public", keywords: ["contest", "detail", "problems", "leaderboard"] },
  { id: "contest_registration", name: "Contest Registration", category: "contests", description: "Register for upcoming contests", access: "authenticated", keywords: ["register", "contest", "join"] },
  { id: "leaderboard", name: "Leaderboard", category: "contests", description: "View contest and platform rankings", route: "/leaderboard", access: "public", keywords: ["leaderboard", "rankings", "top", "scores"] },

  // Projects
  { id: "projects", name: "Projects", category: "projects", description: "Browse and manage coding projects", route: "/projects", access: "authenticated", keywords: ["projects", "portfolio", "code"] },
  { id: "project_detail", name: "Project Detail", category: "projects", description: "View project details and code", route: "/project/[slug]", access: "public", keywords: ["project", "detail", "code"] },
  { id: "project_create", name: "Create Project", category: "projects", description: "Create a new project", route: "/project/new", access: "authenticated", keywords: ["new project", "create", "start"] },
  { id: "github_integration", name: "GitHub Integration", category: "projects", description: "Connect GitHub repositories to projects", access: "authenticated", keywords: ["github", "repository", "integration", "connect"] },

  // Events
  { id: "events", name: "Events", category: "events", description: "Browse upcoming community events", route: "/events", access: "public", keywords: ["events", "calendar", "meetup", "workshop"] },
  { id: "event_detail", name: "Event Detail", category: "events", description: "View event details and register", route: "/event/[slug]", access: "public", keywords: ["event", "detail", "register"] },

  // Account
  { id: "profile", name: "Profile", category: "account", description: "View and edit your profile", route: "/me", access: "authenticated", keywords: ["profile", "account", "settings"] },
  { id: "settings", name: "Settings", category: "account", description: "Application settings and preferences", route: "/settings", access: "authenticated", keywords: ["settings", "preferences", "config"] },
  { id: "notifications", name: "Notifications", category: "account", description: "View and manage notifications", route: "/notifications", access: "authenticated", keywords: ["notifications", "alerts", "inbox"] },
  { id: "notification_settings", name: "Notification Settings", category: "account", description: "Configure notification preferences", route: "/notification-settings", access: "authenticated", keywords: ["notification settings", "preferences"] },
  { id: "reminders", name: "Reminders", category: "account", description: "Create and manage reminders", route: "/reminders", access: "authenticated", keywords: ["reminders", "schedule", "tasks", "alerts"] },
  { id: "saved_items", name: "Saved Items", category: "account", description: "Saved posts, problems, and resources", route: "/saved", access: "authenticated", keywords: ["saved", "bookmarks", "favorites"] },
  { id: "library", name: "Library", category: "account", description: "Personal content library", route: "/library", access: "authenticated", keywords: ["library", "content", "resources"] },
  { id: "connected_services", name: "Connected Services", category: "integrations", description: "Connect Slack, Discord, and GitHub", route: "/connected-services", access: "authenticated", keywords: ["connected services", "integrations", "slack", "discord", "github"] },
  { id: "followers", name: "Followers", category: "account", description: "View followers and following", route: "/followers", access: "authenticated", keywords: ["followers", "following", "social"] },

  // Admin
  { id: "moderation_centre", name: "Moderation Centre", category: "admin", description: "Review and resolve moderation reports", route: "/moderation", access: "role_restricted", keywords: ["moderation", "reports", "review", "admin"] },
  { id: "community_admin", name: "Community Admin", category: "admin", description: "Manage community settings and members", route: "/community-admin", access: "role_restricted", keywords: ["community admin", "manage", "admin"] },
  { id: "developer_tools", name: "Developer Tools", category: "admin", description: "Developer and debugging tools", route: "/developer", access: "role_restricted", keywords: ["developer", "dev", "debug", "tools"] },
  { id: "council_review", name: "Council Review", category: "admin", description: "AI council review interface", route: "/council-review", access: "role_restricted", keywords: ["council", "review", "ai"] },

  // Integrations
  { id: "slack_integration", name: "Slack Integration", category: "integrations", description: "Connect Slack workspace and manage bridges", route: "/connected-services", access: "authenticated", keywords: ["slack", "integration", "bridge", "bot"] },
  { id: "discord_integration", name: "Discord Integration", category: "integrations", description: "Connect Discord server and manage bridges", access: "authenticated", keywords: ["discord", "integration", "bridge", "bot"] },
  { id: "github_integration_feature", name: "GitHub Integration", category: "integrations", description: "Connect GitHub for project repositories", access: "authenticated", keywords: ["github", "integration", "repository"] },

  // AI
  { id: "ai_assistant", name: "AI Assistant (Miko)", category: "ai", description: "AI-powered application companion", route: "/ai-assistant", access: "authenticated", keywords: ["ai", "assistant", "miko", "chat", "help"] },
  { id: "code_help", name: "Code Help", category: "ai", description: "AI-assisted code explanations and debugging", access: "authenticated", keywords: ["code help", "explain", "debug", "ai"] },
  { id: "live_rooms", name: "Live Rooms", category: "ai", description: "Live collaboration rooms", route: "/live", access: "authenticated", keywords: ["live", "rooms", "collaboration", "stream"] },
  { id: "kahoot", name: "Kahoot Quizzes", category: "ai", description: "Interactive quiz games", route: "/kahoot", access: "authenticated", keywords: ["kahoot", "quiz", "game", "interactive"] },
];

/**
 * Look up a feature by ID.
 */
export function findFeature(id: string): Feature | undefined {
  return FEATURE_CATALOGUE.find((f) => f.id === id);
}

/**
 * Search features by keyword.
 */
export function searchFeatures(query: string): Feature[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  return FEATURE_CATALOGUE.filter(
    (f) =>
      f.name.toLowerCase().includes(q) ||
      f.description.toLowerCase().includes(q) ||
      f.keywords.some((k) => k.includes(q)),
  );
}

/**
 * Get features by category.
 */
export function featuresByCategory(category: FeatureCategory): Feature[] {
  return FEATURE_CATALOGUE.filter((f) => f.category === category);
}