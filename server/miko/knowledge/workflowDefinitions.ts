/**
 * Miko Application Knowledge Layer
 *
 * Workflow definitions for common multi-step tasks in ManguCodes.
 * Miko uses these to guide users through supported processes.
 */

export type WorkflowStep = {
  step: number;
  title: string;
  description: string;
  action?: string; // route or tool to invoke
  requiresConfirmation?: boolean;
};

export type Workflow = {
  id: string;
  name: string;
  description: string;
  category: string;
  steps: WorkflowStep[];
  keywords: string[];
};

export const WORKFLOW_DEFINITIONS: Workflow[] = [
  {
    id: "find_learning_path",
    name: "Find a Learning Path",
    description: "Browse and enroll in a learning path",
    category: "learning",
    steps: [
      { step: 1, title: "Browse paths", description: "Go to the Learn tab to see all available learning paths", action: "/learn" },
      { step: 2, title: "Select a path", description: "Click on a path to see its lessons and details" },
      { step: 3, title: "Enroll", description: "Click Enroll to start tracking your progress" },
      { step: 4, title: "Start learning", description: "Open the first lesson and begin" },
    ],
    keywords: ["learn", "path", "enroll", "course", "start learning"],
  },
  {
    id: "solve_practice_problem",
    name: "Solve a Practice Problem",
    description: "Find and solve a coding problem",
    category: "practice",
    steps: [
      { step: 1, title: "Browse problems", description: "Go to the Practice tab to see available problems", action: "/practice" },
      { step: 2, title: "Filter", description: "Filter by platform, topic, or difficulty" },
      { step: 3, title: "Open problem", description: "Click on a problem to read the description" },
      { step: 4, title: "Write code", description: "Write your solution in the code editor" },
      { step: 5, title: "Submit", description: "Submit your code to run against test cases" },
      { step: 6, title: "Review results", description: "Check which test cases passed or failed" },
    ],
    keywords: ["practice", "problem", "solve", "code", "submit", "test"],
  },
  {
    id: "join_contest",
    name: "Join a Contest",
    description: "Register for and participate in a coding contest",
    category: "contests",
    steps: [
      { step: 1, title: "Browse contests", description: "Go to Contests to see upcoming events", action: "/contests" },
      { step: 2, title: "Select contest", description: "Click on a contest to see details and problems" },
      { step: 3, title: "Register", description: "Click Register to join the contest" },
      { step: 4, title: "Prepare", description: "Review relevant learning paths and practice problems" },
      { step: 5, title: "Participate", description: "When the contest starts, solve problems and submit" },
    ],
    keywords: ["contest", "join", "register", "competition", "participate"],
  },
  {
    id: "contest_preparation",
    name: "Prepare for a Contest",
    description: "Multi-step preparation for a robotics or coding contest",
    category: "contests",
    steps: [
      { step: 1, title: "Find the contest", description: "Locate the contest in the Contests section", action: "/contests" },
      { step: 2, title: "Verify eligibility", description: "Check contest rules, schedule, and eligibility requirements" },
      { step: 3, title: "Locate learning resources", description: "Find relevant learning paths and lessons" },
      { step: 4, title: "Practice", description: "Solve related practice problems" },
      { step: 5, title: "Organise project", description: "Set up your project workspace if needed" },
      { step: 6, title: "Set reminder", description: "Create a reminder for the contest start time", requiresConfirmation: true },
    ],
    keywords: ["prepare", "contest", "robotics", "practice", "study"],
  },
  {
    id: "create_reminder",
    name: "Create a Reminder",
    description: "Set a reminder for a task or event",
    category: "account",
    steps: [
      { step: 1, title: "Open reminders", description: "Go to the Reminders page", action: "/reminders" },
      { step: 2, title: "Create", description: "Click to create a new reminder" },
      { step: 3, title: "Set details", description: "Enter title, date, time, and timezone" },
      { step: 4, title: "Confirm", description: "Review and confirm the reminder", requiresConfirmation: true },
    ],
    keywords: ["reminder", "schedule", "task", "alert", "notification"],
  },
  {
    id: "send_message",
    name: "Send a Message",
    description: "Send a direct or group message",
    category: "community",
    steps: [
      { step: 1, title: "Open messages", description: "Go to Messages", action: "/messages" },
      { step: 2, title: "Select conversation", description: "Choose an existing conversation or start a new one" },
      { step: 3, title: "Compose", description: "Write your message in the composer" },
      { step: 4, title: "Send", description: "Press send to deliver your message" },
    ],
    keywords: ["message", "send", "chat", "dm", "direct message"],
  },
  {
    id: "create_project",
    name: "Create a Project",
    description: "Start a new coding project",
    category: "projects",
    steps: [
      { step: 1, title: "Open projects", description: "Go to Projects", action: "/projects" },
      { step: 2, title: "New project", description: "Click to create a new project", action: "/project/new" },
      { step: 3, title: "Fill details", description: "Enter title, description, and settings" },
      { step: 4, title: "Save", description: "Save the project to start working" },
    ],
    keywords: ["project", "create", "new", "start", "portfolio"],
  },
  {
    id: "connect_github",
    name: "Connect GitHub",
    description: "Link your GitHub account to ManguCodes",
    category: "integrations",
    steps: [
      { step: 1, title: "Open connected services", description: "Go to Connected Services", action: "/connected-services" },
      { step: 2, title: "Connect GitHub", description: "Click Connect for GitHub" },
      { step: 3, title: "Authorize", description: "Authorize ManguCodes on GitHub" },
      { step: 4, title: "Select repositories", description: "Choose which repositories to link" },
    ],
    keywords: ["github", "connect", "integration", "repository", "link"],
  },
  {
    id: "connect_slack",
    name: "Connect Slack",
    description: "Link your Slack workspace to ManguCodes",
    category: "integrations",
    steps: [
      { step: 1, title: "Open connected services", description: "Go to Connected Services", action: "/connected-services" },
      { step: 2, title: "Connect Slack", description: "Click Connect for Slack" },
      { step: 3, title: "Authorize", description: "Authorize ManguCodes on Slack" },
      { step: 4, title: "Configure bridges", description: "Set up channel bridges if needed" },
    ],
    keywords: ["slack", "connect", "integration", "workspace", "bridge"],
  },
  {
    id: "report_abuse",
    name: "Report Abuse",
    description: "Report inappropriate behavior to a moderator",
    category: "community",
    steps: [
      { step: 1, title: "Use /report command", description: "Type /report in any channel or DM" },
      { step: 2, title: "Fill form", description: "Select the user, describe what happened, add evidence" },
      { step: 3, title: "Submit", description: "Submit the report privately" },
      { step: 4, title: "Confirmation", description: "You will receive a private confirmation message" },
    ],
    keywords: ["report", "abuse", "moderation", "inappropriate", "harassment"],
  },
  {
    id: "find_community",
    name: "Find a Community",
    description: "Discover and join communities",
    category: "community",
    steps: [
      { step: 1, title: "Discover", description: "Go to Discover to browse communities", action: "/discover" },
      { step: 2, title: "Search", description: "Search by name, topic, or keyword" },
      { step: 3, title: "View details", description: "Click on a community to see details" },
      { step: 4, title: "Join", description: "Click Join to become a member" },
    ],
    keywords: ["community", "find", "discover", "join", "group"],
  },
  {
    id: "complete_lesson",
    name: "Complete a Lesson",
    description: "Read and complete a lesson to earn XP",
    category: "learning",
    steps: [
      { step: 1, title: "Open path", description: "Navigate to a learning path", action: "/learn" },
      { step: 2, title: "Open lesson", description: "Click on a lesson to read it" },
      { step: 3, title: "Read content", description: "Read the lesson content and examples" },
      { step: 4, title: "Complete", description: "Click Complete to mark as done and earn XP" },
    ],
    keywords: ["lesson", "complete", "read", "xp", "progress"],
  },
  {
    id: "update_profile",
    name: "Update Profile",
    description: "Edit your profile information",
    category: "account",
    steps: [
      { step: 1, title: "Open profile", description: "Go to your profile", action: "/me" },
      { step: 2, title: "Edit", description: "Click edit to modify your information" },
      { step: 3, title: "Save", description: "Save your changes" },
    ],
    keywords: ["profile", "update", "edit", "bio", "skills"],
  },
];

/**
 * Look up a workflow by ID.
 */
export function findWorkflow(id: string): Workflow | undefined {
  return WORKFLOW_DEFINITIONS.find((w) => w.id === id);
}

/**
 * Search workflows by keyword.
 */
export function searchWorkflows(query: string): Workflow[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  return WORKFLOW_DEFINITIONS.filter(
    (w) =>
      w.name.toLowerCase().includes(q) ||
      w.description.toLowerCase().includes(q) ||
      w.keywords.some((k) => k.includes(q)),
  );
}