/**
 * Miko Application Knowledge Layer
 *
 * Navigation registry derived from the actual ManguCodes application routes.
 * Every route here is verified against the file system in work/backend/app/.
 * Miko must only use routes from this registry and never invent URLs.
 */

export type AccessLevel = "public" | "authenticated" | "role_restricted";

export type NavEntry = {
  path: string;
  label: string;
  description: string;
  access: AccessLevel;
  tab?: "home" | "learn" | "practice" | "community" | "profile";
  keywords: string[];
};

export const NAVIGATION_REGISTRY: NavEntry[] = [
  // Tabs
  { path: "/", label: "Home", description: "Main dashboard with trending posts, contests, and announcements", access: "authenticated", tab: "home", keywords: ["home", "dashboard", "main"] },
  { path: "/learn", label: "Learn", description: "Browse and enroll in learning paths", access: "public", tab: "learn", keywords: ["learn", "courses", "paths", "lessons"] },
  { path: "/practice", label: "Practice", description: "Practice problems from various platforms", access: "public", tab: "practice", keywords: ["practice", "problems", "coding", "exercises"] },
  { path: "/community", label: "Commons", description: "Community channels, discussions, and messaging", access: "authenticated", tab: "community", keywords: ["community", "commons", "chat", "messages", "channels"] },
  { path: "/me", label: "Profile", description: "Your profile, XP, rank, and progress", access: "authenticated", tab: "profile", keywords: ["profile", "me", "account", "xp", "rank", "progress"] },

  // Learning
  { path: "/learn/[path]", label: "Learning Path", description: "View lessons in a learning path", access: "public", keywords: ["path", "course", "lessons"] },
  { path: "/learn/[path]/[lesson]", label: "Lesson", description: "Read a lesson", access: "public", keywords: ["lesson", "content", "reading"] },
  { path: "/courses", label: "Courses", description: "Browse available courses", access: "public", keywords: ["courses", "enroll"] },
  { path: "/course/[slug]", label: "Course Detail", description: "View course details", access: "public", keywords: ["course", "detail"] },
  { path: "/study/[id]", label: "Study Session", description: "Study a topic", access: "authenticated", keywords: ["study", "session"] },
  { path: "/study", label: "Study", description: "Study hub", access: "authenticated", keywords: ["study"] },

  // Practice
  { path: "/problem/[slug]", label: "Problem", description: "View and solve a practice problem", access: "public", keywords: ["problem", "solve", "code"] },
  { path: "/problems", label: "Problems List", description: "Browse practice problems", access: "public", keywords: ["problems", "list"] },
  { path: "/submissions", label: "My Submissions", description: "View your practice submissions", access: "authenticated", keywords: ["submissions", "my submissions", "history"] },

  // Contests
  { path: "/contest/[slug]", label: "Contest", description: "View contest details and participate", access: "public", keywords: ["contest", "competition"] },
  { path: "/contests", label: "Contests", description: "Browse contests", access: "public", keywords: ["contests", "list", "upcoming"] },
  { path: "/leaderboard", label: "Leaderboard", description: "View rankings and scores", access: "public", keywords: ["leaderboard", "rankings", "scores", "top"] },

  // Projects
  { path: "/projects", label: "Projects", description: "Browse and manage projects", access: "authenticated", keywords: ["projects", "portfolio"] },
  { path: "/project/[slug]", label: "Project Detail", description: "View project details", access: "public", keywords: ["project", "detail"] },
  { path: "/project/new", label: "New Project", description: "Create a new project", access: "authenticated", keywords: ["new project", "create project"] },

  // Communities
  { path: "/community-home", label: "Community Home", description: "Community overview and entry point", access: "authenticated", keywords: ["community", "home", "commons"] },
  { path: "/channels", label: "Channels", description: "Browse community channels", access: "authenticated", keywords: ["channels", "chat"] },
  { path: "/channel", label: "Channel", description: "View a specific channel", access: "authenticated", keywords: ["channel", "messages"] },
  { path: "/messages", label: "Messages", description: "Direct and group messages", access: "authenticated", keywords: ["messages", "dm", "direct message", "inbox"] },
  { path: "/members", label: "Members", description: "Member directory", access: "authenticated", keywords: ["members", "directory", "people"] },
  { path: "/commons-profile", label: "Commons Profile", description: "Your Commons profile", access: "authenticated", keywords: ["commons profile", "profile"] },
  { path: "/discover", label: "Discover", description: "Discover communities, channels, and members", access: "authenticated", keywords: ["discover", "find", "search"] },
  { path: "/discussions", label: "Discussions", description: "Structured discussions", access: "authenticated", keywords: ["discussions", "topics", "threads"] },

  // Events
  { path: "/events", label: "Events", description: "Browse upcoming events", access: "public", keywords: ["events", "calendar", "meetup"] },
  { path: "/event/[slug]", label: "Event Detail", description: "View event details", access: "public", keywords: ["event", "detail"] },

  // Courses
  { path: "/course-builder", label: "Course Builder", description: "Build a new course", access: "role_restricted", keywords: ["course builder", "create course", "mentor"] },

  // Content
  { path: "/library", label: "Library", description: "Personal content library", access: "authenticated", keywords: ["library", "saved", "bookmarks"] },
  { path: "/saved", label: "Saved", description: "Saved items and collections", access: "authenticated", keywords: ["saved", "bookmarks", "collections"] },
  { path: "/document", label: "Document", description: "View a document", access: "authenticated", keywords: ["document", "file"] },
  { path: "/post", label: "Post", description: "View a post", access: "public", keywords: ["post", "feed"] },
  { path: "/search", label: "Search", description: "Search across ManguCodes", access: "public", keywords: ["search", "find", "query"] },
  { path: "/search/query", label: "Search Query", description: "Search results", access: "public", keywords: ["search", "results"] },
  { path: "/search/results", label: "Search Results", description: "Detailed search results", access: "public", keywords: ["search", "results"] },
  { path: "/search/tags", label: "Search by Tags", description: "Browse by tags", access: "public", keywords: ["tags", "browse"] },

  // Account
  { path: "/settings", label: "Settings", description: "Application settings", access: "authenticated", keywords: ["settings", "preferences", "config"] },
  { path: "/notification-settings", label: "Notification Settings", description: "Configure notifications", access: "authenticated", keywords: ["notifications", "settings", "alerts"] },
  { path: "/notifications", label: "Notifications", description: "View notifications", access: "authenticated", keywords: ["notifications", "alerts", "inbox"] },
  { path: "/reminders", label: "Reminders", description: "Manage your reminders", access: "authenticated", keywords: ["reminders", "schedule", "tasks"] },
  { path: "/profile", label: "Profile", description: "View your profile", access: "authenticated", keywords: ["profile", "account"] },
  { path: "/followers", label: "Followers", description: "View followers", access: "authenticated", keywords: ["followers", "following"] },

  // Admin
  { path: "/moderation", label: "Moderation", description: "Moderation centre", access: "role_restricted", keywords: ["moderation", "moderate", "reports"] },
  { path: "/community-admin", label: "Community Admin", description: "Community administration", access: "role_restricted", keywords: ["community admin", "manage"] },
  { path: "/developer", label: "Developer", description: "Developer tools", access: "role_restricted", keywords: ["developer", "dev", "tools"] },
  { path: "/dev", label: "Dev", description: "Development area", access: "role_restricted", keywords: ["dev", "development"] },
  { path: "/council-review", label: "Council Review", description: "Council review interface", access: "role_restricted", keywords: ["council", "review"] },

  // Auth
  { path: "/onboarding", label: "Onboarding", description: "New user onboarding", access: "authenticated", keywords: ["onboarding", "setup", "welcome"] },
  { path: "/welcome", label: "Welcome", description: "Welcome screen", access: "public", keywords: ["welcome", "intro"] },
  { path: "/forgot-password", label: "Forgot Password", description: "Password recovery", access: "public", keywords: ["forgot password", "reset", "recovery"] },
  { path: "/verify-email", label: "Verify Email", description: "Email verification", access: "public", keywords: ["verify", "email", "verification"] },
  { path: "/legal", label: "Legal", description: "Legal terms and policies", access: "public", keywords: ["legal", "terms", "privacy", "policy"] },
  { path: "/about", label: "About", description: "About ManguCodes", access: "public", keywords: ["about", "info"] },
  { path: "/support", label: "Support", description: "Get support", access: "public", keywords: ["support", "help", "contact"] },

  // AI
  { path: "/ai-assistant", label: "AI Assistant", description: "AI assistant interface", access: "authenticated", keywords: ["ai", "assistant", "miko", "chat"] },
  { path: "/connected-services", label: "Connected Services", description: "Manage connected services (Slack, Discord, GitHub)", access: "authenticated", keywords: ["connected services", "integrations", "slack", "discord", "github"] },
  { path: "/live", label: "Live", description: "Live rooms and streaming", access: "authenticated", keywords: ["live", "stream", "rooms"] },
  { path: "/kahoot", label: "Kahoot", description: "Kahoot quizzes", access: "authenticated", keywords: ["kahoot", "quiz", "game"] },
];

/**
 * Look up a navigation entry by path.
 */
export function findRoute(path: string): NavEntry | undefined {
  return NAVIGATION_REGISTRY.find((e) => e.path === path);
}

/**
 * Search navigation entries by keyword.
 */
export function searchNavigation(query: string): NavEntry[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  return NAVIGATION_REGISTRY.filter(
    (e) =>
      e.label.toLowerCase().includes(q) ||
      e.description.toLowerCase().includes(q) ||
      e.keywords.some((k) => k.includes(q)),
  );
}

/**
 * Get all routes accessible by a given access level.
 */
export function routesByAccess(access: AccessLevel): NavEntry[] {
  return NAVIGATION_REGISTRY.filter((e) => e.access === access);
}

/**
 * Get routes for a specific tab.
 */
export function routesByTab(tab: NavEntry["tab"]): NavEntry[] {
  return NAVIGATION_REGISTRY.filter((e) => e.tab === tab);
}