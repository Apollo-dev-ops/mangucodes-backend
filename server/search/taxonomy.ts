/**
 * Search 2.0 taxonomy and tag matching rules.
 *
 * Tags are grouped into four categories. Each tag carries the keywords that
 * match it against real content fields (topics, tags, tech stacks, subjects,
 * categories). Content type and difficulty tags match structured columns.
 *
 * Every tag count and result is computed from the database; nothing here
 * contains sample results or invented popularity data.
 */

export type ContentType = "lesson" | "problem" | "project" | "post" | "member" | "event" | "resource";
export type Difficulty = "beginner" | "intermediate" | "advanced";
export type TagCategoryKey = "topics" | "technologies" | "difficulty" | "contentTypes";

export const CONTENT_TYPES: { type: ContentType; label: string; plural: string; icon: string }[] = [
  { type: "lesson", label: "Lesson", plural: "Lessons", icon: "book-open" },
  { type: "problem", label: "Problem", plural: "Problems", icon: "code" },
  { type: "project", label: "Project", plural: "Projects", icon: "folder" },
  { type: "post", label: "Post", plural: "Posts", icon: "message-circle" },
  { type: "member", label: "Member", plural: "Members", icon: "user" },
  { type: "event", label: "Event", plural: "Events", icon: "calendar" },
  { type: "resource", label: "Resource", plural: "Resources", icon: "book" },
];

export const CONTENT_TYPE_ORDER: ContentType[] = CONTENT_TYPES.map((entry) => entry.type);

export const CATEGORY_CHIPS: { value: "all" | ContentType; label: string }[] = [
  { value: "all", label: "All" },
  ...CONTENT_TYPES.map((entry) => ({ value: entry.type as "all" | ContentType, label: entry.plural })),
];

export function contentTypeLabel(type: ContentType, plural = false): string {
  const entry = CONTENT_TYPES.find((item) => item.type === type);
  if (!entry) return type;
  return plural ? entry.plural : entry.label;
}

export function contentTypeIcon(type: ContentType): string {
  return CONTENT_TYPES.find((item) => item.type === type)?.icon ?? "file-text";
}

export const TAG_CATEGORIES: { key: TagCategoryKey; label: string }[] = [
  { key: "topics", label: "Topics" },
  { key: "technologies", label: "Technologies" },
  { key: "difficulty", label: "Difficulty" },
  { key: "contentTypes", label: "Content type" },
];

export type TagDefinition = {
  key: string;
  label: string;
  category: TagCategoryKey;
  /** Present only for content type tags. */
  type?: ContentType;
  /** Present only for difficulty tags. */
  difficulty?: Difficulty;
  /** Lower-case keywords matched on token boundaries. Empty for structured tags. */
  keywords: string[];
};

function textTag(category: TagCategoryKey, id: string, label: string, keywords: string[]): TagDefinition {
  return { key: `${category}:${id}`, label, category, keywords: keywords.map((word) => word.toLowerCase()) };
}

const TOPIC_TAGS: TagDefinition[] = [
  textTag("topics", "algorithms", "Algorithms", [
    "algorithm",
    "algorithms",
    "greedy",
    "sorting",
    "sort",
    "binary search",
    "constructive",
    "constructive algorithms",
    "implementation",
    "combinatorics",
    "brute force",
    "two pointers",
    "recursion",
    "backtracking",
    "graph",
    "graphs",
    "dynamic programming",
    "dp",
    "bitmask",
    "bitmasks",
    "number theory",
    "math",
    "dfs",
    "bfs",
  ]),
  textTag("topics", "data-structures", "Data structures", [
    "data structures",
    "data structure",
    "array",
    "arrays",
    "string",
    "strings",
    "tree",
    "trees",
    "hash",
    "hashing",
    "stack",
    "queue",
    "heap",
    "linked list",
    "matrix",
    "segment tree",
  ]),
  textTag("topics", "web-development", "Web development", [
    "web",
    "html",
    "css",
    "javascript",
    "typescript",
    "react",
    "react native",
    "node",
    "frontend",
    "front-end",
    "backend",
    "back-end",
    "threejs",
    "glsl",
    "nextjs",
  ]),
  textTag("topics", "artificial-intelligence", "Artificial intelligence", [
    "ai",
    "artificial intelligence",
    "machine learning",
    "ml",
    "deep learning",
    "neural",
    "llm",
    "nlp",
    "data science",
  ]),
  textTag("topics", "cybersecurity", "Cybersecurity", [
    "security",
    "cybersecurity",
    "hacking",
    "ethical hacking",
    "pentest",
    "penetration testing",
    "reverse engineering",
    "privilege escalation",
    "cryptography",
    "crypto",
    "network",
    "networking",
    "linux",
  ]),
  textTag("topics", "game-development", "Game development", ["game", "games", "game development", "unity", "godot", "opencv"]),
  textTag("topics", "databases", "Databases", ["database", "databases", "sql", "postgres", "postgresql", "supabase", "mysql", "mongodb", "dbms"]),
  textTag("topics", "robotics", "Robotics", ["robotics", "robot", "robots", "arduino", "embedded", "hardware", "iot"]),
  textTag("topics", "systems", "Systems", ["systems", "system", "assembly", "kernel", "operating systems", "concurrency", "compiler", "os"]),
  textTag("topics", "mobile", "Mobile", ["mobile", "android", "ios", "react native", "expo", "flutter"]),
];

const TECHNOLOGY_TAGS: TagDefinition[] = [
  textTag("technologies", "python", "Python", ["python"]),
  textTag("technologies", "javascript", "JavaScript", ["javascript", "js"]),
  textTag("technologies", "typescript", "TypeScript", ["typescript", "ts"]),
  textTag("technologies", "react", "React", ["react", "reactjs"]),
  textTag("technologies", "react-native", "React Native", ["react native"]),
  textTag("technologies", "cpp", "C++", ["c++", "cpp"]),
  textTag("technologies", "java", "Java", ["java"]),
  textTag("technologies", "supabase", "Supabase", ["supabase"]),
  textTag("technologies", "git", "Git", ["git", "github"]),
  textTag("technologies", "sql", "SQL", ["sql"]),
];

const DIFFICULTY_TAGS: TagDefinition[] = [
  { key: "difficulty:beginner", label: "Beginner", category: "difficulty", difficulty: "beginner", keywords: [] },
  { key: "difficulty:intermediate", label: "Intermediate", category: "difficulty", difficulty: "intermediate", keywords: [] },
  { key: "difficulty:advanced", label: "Advanced", category: "difficulty", difficulty: "advanced", keywords: [] },
];

const CONTENT_TYPE_TAGS: TagDefinition[] = CONTENT_TYPES.map((entry) => ({
  key: `type:${entry.type}`,
  label: entry.plural,
  category: "contentTypes" as const,
  type: entry.type,
  keywords: [],
}));

export const ALL_TAGS: TagDefinition[] = [...TOPIC_TAGS, ...TECHNOLOGY_TAGS, ...DIFFICULTY_TAGS, ...CONTENT_TYPE_TAGS];

export const TAG_BY_KEY: Record<string, TagDefinition> = Object.fromEntries(ALL_TAGS.map((tag) => [tag.key, tag]));

export const DIFFICULTY_VALUES: Record<Difficulty, string[]> = {
  beginner: ["beginner", "easy", "developing"],
  intermediate: ["intermediate", "medium"],
  advanced: ["advanced", "hard", "expert"],
};

export function normalizeDifficulty(value?: string | null): Difficulty | undefined {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) return undefined;
  for (const difficulty of Object.keys(DIFFICULTY_VALUES) as Difficulty[]) {
    if (DIFFICULTY_VALUES[difficulty].includes(raw)) return difficulty;
  }
  return undefined;
}

export function difficultyLabel(value?: string | null): string {
  const normalized = normalizeDifficulty(value);
  if (!normalized) return "";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function normalizeText(value?: string | null): string {
  return (value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function keywordRegex(keyword: string): RegExp {
  return new RegExp(`(^|[^a-z0-9])${escapeRegex(keyword.toLowerCase())}($|[^a-z0-9])`);
}

/** Pattern for Postgres `~*` (case-insensitive regular expression match). */
export function keywordSqlRegex(keyword: string): string {
  return `(^|[^a-z0-9])${escapeRegex(keyword.toLowerCase())}([^a-z0-9]|$)`;
}

export function textMatchesKeywords(text: string | null | undefined, keywords: string[]): boolean {
  const normalized = normalizeText(text);
  if (!normalized) return false;
  return keywords.some((keyword) => keywordRegex(keyword).test(normalized));
}

export function tagMatchesTexts(tag: TagDefinition, texts: (string | null | undefined)[]): boolean {
  if (tag.type || tag.difficulty) return false;
  const joined = texts.filter(Boolean).join(" ");
  return textMatchesKeywords(joined, tag.keywords);
}

/**
 * Sanitise incoming tag keys.
 * - Unknown keys are dropped.
 * - A tag can never be in both sets: exclusion wins for duplicates.
 * - Both lists are deduplicated and capped.
 */
export function partitionTags(
  includeInput: string[] | undefined,
  excludeInput: string[] | undefined,
  maxPerSet = 24,
): { include: TagDefinition[]; exclude: TagDefinition[]; dropped: string[] } {
  const dropped: string[] = [];
  const toTags = (input: string[] | undefined, seen: Set<string>): TagDefinition[] => {
    const result: TagDefinition[] = [];
    for (const raw of input ?? []) {
      const key = String(raw ?? "").trim().toLowerCase();
      if (!key) continue;
      const tag = TAG_BY_KEY[key];
      if (!tag) {
        dropped.push(key);
        continue;
      }
      if (seen.has(tag.key)) continue;
      seen.add(tag.key);
      result.push(tag);
    }
    return result;
  };
  const excludeSeen = new Set<string>();
  const exclude = toTags(excludeInput, excludeSeen);
  const includeSeen = new Set<string>();
  const include = toTags(includeInput, includeSeen).filter((tag) => !excludeSeen.has(tag.key));
  return { include: include.slice(0, maxPerSet), exclude: exclude.slice(0, maxPerSet), dropped };
}

export function sortTags<T extends { label: string; count: number }>(tags: T[], mode: "popular" | "az"): T[] {
  const copy = [...tags];
  if (mode === "az") {
    copy.sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }));
  } else {
    copy.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "en", { sensitivity: "base" }));
  }
  return copy;
}

export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

export function isContentType(value: string): value is ContentType {
  return (CONTENT_TYPE_ORDER as string[]).includes(value);
}
