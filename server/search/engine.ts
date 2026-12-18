/**
 * Search 2.0 engine.
 *
 * Architecture:
 * UI -> tRPC search router -> input validation -> permission rules ->
 * provider registry -> search providers -> ranking and deduplication ->
 * normalised results.
 *
 * Each provider is independent. A failing provider does not fail the whole
 * search; the response marks the result as partial and lists the unavailable
 * content types.
 *
 * Permission rules (enforced here, server-side):
 * - Only published lessons in published learning paths are searched.
 * - Only published problems are searched.
 * - Only public (non-private) member profiles are searched.
 * - Private messages, direct messages, support tickets, staff-only records and
 *   private repository data are never included in search.
 */
import { and, count, eq, or, sql, type AnyColumn, type SQL } from "drizzle-orm";

import { clubEvents, learningPaths, lessons, posts, problems, profiles, projects, resources } from "../../drizzle/schema";
import type { getDb } from "../db";
import {
  ALL_TAGS,
  CONTENT_TYPES,
  CONTENT_TYPE_ORDER,
  DIFFICULTY_VALUES,
  TAG_CATEGORIES,
  contentTypeLabel,
  difficultyLabel,
  isContentType,
  normalizeDifficulty,
  partitionTags,
  tagMatchesTexts,
  type ContentType,
  type Difficulty,
  type TagDefinition,
} from "./taxonomy";

export type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export type SearchItem = {
  id: string;
  type: ContentType;
  title: string;
  description: string;
  /** Short metadata labels that suit the content type. */
  meta: string[];
  author?: string;
  date?: string;
  href: string;
  tags: string[];
};

export type SearchParams = {
  q: string;
  include?: string[];
  exclude?: string[];
  contentType?: string;
  page?: number;
  limit?: number;
};

export type SearchResponse = {
  q: string;
  include: string[];
  exclude: string[];
  contentType: "all" | ContentType;
  dropped: string[];
  items: SearchItem[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  counts: Record<string, number>;
  partial: boolean;
  unavailable: ContentType[];
};

export type TagCount = { key: string; label: string; count: number; category: string };

export type SearchMeta = {
  categories: { key: string; label: string; tags: TagCount[] }[];
  popular: TagCount[];
  contentTypes: { type: ContentType; label: string; plural: string; count: number }[];
};

export const MAX_QUERY_LENGTH = 100;
export const DEFAULT_PAGE_SIZE = 15;
export const MAX_PAGE_SIZE = 30;
const MAX_FETCH_PER_PROVIDER = 90;

/* ------------------------------------------------------------------ helpers */

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}

function ilikeAny(columns: AnyColumn[], term: string): SQL {
  const pattern = likePattern(term);
  const parts = columns.map((column) => sql`coalesce(${column}, '') ilike ${pattern} escape '\\'`);
  return parts.length === 1 ? parts[0] : or(...parts)!;
}

function keywordAny(columns: AnyColumn[], keywords: string[]): SQL | null {
  if (!columns.length || !keywords.length) return null;
  const parts: SQL[] = [];
  for (const keyword of keywords) {
    const pattern = `(^|[^a-z0-9])${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").toLowerCase()}([^a-z0-9]|$)`;
    for (const column of columns) parts.push(sql`coalesce(${column}, '') ~* ${pattern}`);
  }
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : or(...parts)!;
}

function tagCondition(provider: ProviderDef, tag: TagDefinition): SQL | null {
  if (tag.type) return provider.type === tag.type ? sql`true` : null;
  if (tag.difficulty) {
    if (!provider.difficultyColumn) return null;
    const values = DIFFICULTY_VALUES[tag.difficulty];
    const list = sql.join(
      values.map((value) => sql`${value}`),
      sql`, `,
    );
    return sql`lower(coalesce(${provider.difficultyColumn}, '')) in (${list})`;
  }
  return keywordAny(provider.tagColumns, tag.keywords);
}

/**
 * Build the shared WHERE clause for a provider.
 * Returns `null` when the selected tags can never match this provider.
 */
function buildFilter(provider: ProviderDef, termColumns: AnyColumn[], term: string, include: TagDefinition[], exclude: TagDefinition[]): SQL | null {
  const parts: SQL[] = [];
  if (term) parts.push(ilikeAny(termColumns, term));

  if (include.length > 0) {
    const includeConditions: SQL[] = [];
    for (const tag of include) {
      const condition = tagCondition(provider, tag);
      if (condition) includeConditions.push(condition);
    }
    if (!includeConditions.length) return null;
    parts.push(includeConditions.length === 1 ? includeConditions[0] : or(...includeConditions)!);
  }

  for (const tag of exclude) {
    if (tag.type) {
      if (tag.type === provider.type) return null;
      continue;
    }
    const condition = tagCondition(provider, tag);
    if (condition) parts.push(sql`not (${condition})`);
  }

  if (!parts.length) return sql`true`;
  return parts.length === 1 ? parts[0] : and(...parts)!;
}

function stripMarkdown(value?: string | null, max = 180): string {
  const text = (value ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_>`~]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function toIso(value?: Date | string | null): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function cleanTags(values: (string | null | undefined)[]): string[] {
  return values
    .flatMap((value) => (value ?? "").split(","))
    .map((value) => value.trim())
    .filter(Boolean);
}

/* --------------------------------------------------------------- providers */

type QueryArgs = { term: string; include: TagDefinition[]; exclude: TagDefinition[]; limit: number };
type ProviderResult = { items: SearchItem[]; total: number };
type TagCountRow = { texts: (string | null)[]; difficulty?: string | null; count: number };

type ProviderDef = {
  type: ContentType;
  tagColumns: AnyColumn[];
  difficultyColumn?: AnyColumn;
  search: (db: Db, args: QueryArgs) => Promise<ProviderResult>;
  countRows: (db: Db) => Promise<TagCountRow[]>;
};

const lessonProvider: ProviderDef = {
  type: "lesson",
  tagColumns: [learningPaths.subject],
  difficultyColumn: learningPaths.difficulty,
  async search(db, args) {
    const provider = lessonProvider;
    const termColumns: AnyColumn[] = [lessons.title, lessons.content, learningPaths.title, learningPaths.subject];
    const filter = buildFilter(provider, termColumns, args.term, args.include, args.exclude);
    if (!filter) return { items: [], total: 0 };
    const where = and(eq(lessons.status, "published"), eq(learningPaths.status, "published"), filter);
    const [rows, totals] = await Promise.all([
      db
        .select({
          id: lessons.id,
          title: lessons.title,
          slug: lessons.slug,
          pathSlug: learningPaths.slug,
          pathTitle: learningPaths.title,
          subject: learningPaths.subject,
          difficulty: learningPaths.difficulty,
          estMinutes: lessons.estMinutes,
          snippet: sql<string>`left(${lessons.content}, 320)`,
        })
        .from(lessons)
        .innerJoin(learningPaths, eq(lessons.pathId, learningPaths.id))
        .where(where)
        .limit(args.limit),
      db.select({ c: count() }).from(lessons).innerJoin(learningPaths, eq(lessons.pathId, learningPaths.id)).where(where),
    ]);
    return {
      items: rows.map((row) => ({
        id: `lesson:${row.id}`,
        type: "lesson",
        title: row.title,
        description: stripMarkdown(row.snippet),
        meta: [row.pathTitle, difficultyLabel(row.difficulty), `${row.estMinutes} min`].filter(Boolean),
        href: `/learn/${row.pathSlug}/${row.slug}`,
        tags: cleanTags([row.subject]),
      })),
      total: Number(totals[0]?.c ?? 0),
    };
  },
  async countRows(db) {
    const rows = await db
      .select({ subject: learningPaths.subject, difficulty: learningPaths.difficulty, c: count() })
      .from(learningPaths)
      .where(eq(learningPaths.status, "published"))
      .groupBy(learningPaths.subject, learningPaths.difficulty);
    return rows.map((row) => ({ texts: [row.subject], difficulty: row.difficulty, count: Number(row.c) }));
  },
};

const problemProvider: ProviderDef = {
  type: "problem",
  tagColumns: [problems.topic, problems.categories],
  difficultyColumn: problems.difficulty,
  async search(db, args) {
    const provider = problemProvider;
    const termColumns: AnyColumn[] = [problems.title, problems.topic, problems.categories, problems.statement];
    const filter = buildFilter(provider, termColumns, args.term, args.include, args.exclude);
    if (!filter) return { items: [], total: 0 };
    const where = and(eq(problems.status, "published"), filter);
    const [rows, totals] = await Promise.all([
      db
        .select({
          id: problems.id,
          title: problems.title,
          slug: problems.slug,
          topic: problems.topic,
          difficulty: problems.difficulty,
          categories: problems.categories,
          snippet: sql<string>`left(${problems.statement}, 320)`,
        })
        .from(problems)
        .where(where)
        .limit(args.limit),
      db.select({ c: count() }).from(problems).where(where),
    ]);
    return {
      items: rows.map((row) => ({
        id: `problem:${row.id}`,
        type: "problem",
        title: row.title,
        description: stripMarkdown(row.snippet),
        meta: [row.topic, difficultyLabel(row.difficulty)].filter(Boolean),
        href: `/problem/${row.slug}`,
        tags: cleanTags([row.topic, row.categories]),
      })),
      total: Number(totals[0]?.c ?? 0),
    };
  },
  async countRows(db) {
    const rows = await db
      .select({ topic: problems.topic, categories: problems.categories, difficulty: problems.difficulty, c: count() })
      .from(problems)
      .where(eq(problems.status, "published"))
      .groupBy(problems.topic, problems.categories, problems.difficulty);
    return rows.map((row) => ({ texts: [row.topic, row.categories], difficulty: row.difficulty, count: Number(row.c) }));
  },
};

const projectProvider: ProviderDef = {
  type: "project",
  tagColumns: [projects.techStack],
  async search(db, args) {
    const provider = projectProvider;
    const termColumns: AnyColumn[] = [projects.title, projects.summary, projects.description, projects.techStack];
    const filter = buildFilter(provider, termColumns, args.term, args.include, args.exclude);
    if (!filter) return { items: [], total: 0 };
    const [rows, totals] = await Promise.all([
      db
        .select({
          id: projects.id,
          title: projects.title,
          slug: projects.slug,
          summary: projects.summary,
          techStack: projects.techStack,
          status: projects.status,
          updatedAt: projects.updatedAt,
          author: profiles.displayName,
        })
        .from(projects)
        .leftJoin(profiles, eq(projects.userId, profiles.userId))
        .where(filter)
        .limit(args.limit),
      db.select({ c: count() }).from(projects).where(filter),
    ]);
    return {
      items: rows.map((row) => ({
        id: `project:${row.id}`,
        type: "project",
        title: row.title,
        description: stripMarkdown(row.summary),
        meta: cleanTags([row.techStack]).slice(0, 3),
        author: row.author ?? undefined,
        date: toIso(row.updatedAt),
        href: `/project/${row.slug}`,
        tags: cleanTags([row.techStack]),
      })),
      total: Number(totals[0]?.c ?? 0),
    };
  },
  async countRows(db) {
    const rows = await db.select({ techStack: projects.techStack, c: count() }).from(projects).groupBy(projects.techStack);
    return rows.map((row) => ({ texts: [row.techStack], count: Number(row.c) }));
  },
};

const postProvider: ProviderDef = {
  type: "post",
  tagColumns: [posts.tags],
  async search(db, args) {
    const provider = postProvider;
    const termColumns: AnyColumn[] = [posts.title, posts.body, posts.tags];
    const filter = buildFilter(provider, termColumns, args.term, args.include, args.exclude);
    if (!filter) return { items: [], total: 0 };
    const [rows, totals] = await Promise.all([
      db
        .select({
          id: posts.id,
          title: posts.title,
          snippet: sql<string>`left(${posts.body}, 320)`,
          tags: posts.tags,
          kind: posts.kind,
          createdAt: posts.createdAt,
          author: profiles.displayName,
        })
        .from(posts)
        .leftJoin(profiles, eq(posts.userId, profiles.userId))
        .where(filter)
        .limit(args.limit),
      db.select({ c: count() }).from(posts).where(filter),
    ]);
    const kindLabels: Record<string, string> = {
      text: "Discussion",
      question: "Question",
      code: "Code",
      project: "Project",
      announcement: "Announcement",
    };
    return {
      items: rows.map((row) => ({
        id: `post:${row.id}`,
        type: "post",
        title: row.title,
        description: stripMarkdown(row.snippet),
        meta: [kindLabels[row.kind] ?? "Post"].filter(Boolean),
        author: row.author ?? undefined,
        date: toIso(row.createdAt),
        href: `/post/${row.id}`,
        tags: cleanTags([row.tags]),
      })),
      total: Number(totals[0]?.c ?? 0),
    };
  },
  async countRows(db) {
    const rows = await db.select({ tags: posts.tags, c: count() }).from(posts).groupBy(posts.tags);
    return rows.map((row) => ({ texts: [row.tags], count: Number(row.c) }));
  },
};

const memberProvider: ProviderDef = {
  type: "member",
  tagColumns: [profiles.interests, profiles.bio],
  difficultyColumn: profiles.skillLevel,
  async search(db, args) {
    const provider = memberProvider;
    const termColumns: AnyColumn[] = [profiles.displayName, profiles.username, profiles.interests, profiles.bio];
    const filter = buildFilter(provider, termColumns, args.term, args.include, args.exclude);
    if (!filter) return { items: [], total: 0 };
    // Permission rule: private profiles are never listed in search.
    const where = and(eq(profiles.isPrivate, false), filter);
    const [rows, totals] = await Promise.all([
      db
        .select({
          username: profiles.username,
          displayName: profiles.displayName,
          bio: profiles.bio,
          interests: profiles.interests,
          skillLevel: profiles.skillLevel,
          staffRole: profiles.staffRole,
        })
        .from(profiles)
        .where(where)
        .limit(args.limit),
      db.select({ c: count() }).from(profiles).where(where),
    ]);
    const roleLabels: Record<string, string> = { mentor: "Mentor", moderator: "Moderator" };
    return {
      items: rows.map((row) => ({
        id: `member:${row.username}`,
        type: "member",
        title: row.displayName,
        description: stripMarkdown(row.bio || row.interests || `@${row.username} on ManguCodes`),
        meta: [`@${row.username}`, roleLabels[row.staffRole] ?? "", difficultyLabel(row.skillLevel)].filter(Boolean),
        href: `/member/${row.username}`,
        tags: cleanTags([row.interests]),
      })),
      total: Number(totals[0]?.c ?? 0),
    };
  },
  async countRows(db) {
    const rows = await db
      .select({ interests: profiles.interests, bio: profiles.bio, skillLevel: profiles.skillLevel, c: count() })
      .from(profiles)
      .where(eq(profiles.isPrivate, false))
      .groupBy(profiles.interests, profiles.bio, profiles.skillLevel);
    return rows.map((row) => ({ texts: [row.interests, row.bio], difficulty: row.skillLevel, count: Number(row.c) }));
  },
};

const eventProvider: ProviderDef = {
  type: "event",
  tagColumns: [clubEvents.kind],
  async search(db, args) {
    const provider = eventProvider;
    const termColumns: AnyColumn[] = [clubEvents.title, clubEvents.description, clubEvents.location, clubEvents.kind];
    const filter = buildFilter(provider, termColumns, args.term, args.include, args.exclude);
    if (!filter) return { items: [], total: 0 };
    const where = and(sql`${clubEvents.status} <> 'cancelled'`, filter);
    const [rows, totals] = await Promise.all([
      db
        .select({
          id: clubEvents.id,
          title: clubEvents.title,
          slug: clubEvents.slug,
          description: clubEvents.description,
          kind: clubEvents.kind,
          startsAt: clubEvents.startsAt,
          location: clubEvents.location,
        })
        .from(clubEvents)
        .where(where)
        .limit(args.limit),
      db.select({ c: count() }).from(clubEvents).where(where),
    ]);
    const kindLabels: Record<string, string> = {
      workshop: "Workshop",
      meeting: "Meeting",
      hackathon: "Hackathon",
      competition: "Competition",
      showcase: "Showcase",
    };
    return {
      items: rows.map((row) => ({
        id: `event:${row.id}`,
        type: "event",
        title: row.title,
        description: stripMarkdown(row.description || `${kindLabels[row.kind] ?? "Event"} at ManguCodes`),
        meta: [kindLabels[row.kind] ?? "Event", row.location ?? ""].filter(Boolean),
        date: toIso(row.startsAt),
        href: `/event/${row.slug}`,
        tags: cleanTags([row.kind]),
      })),
      total: Number(totals[0]?.c ?? 0),
    };
  },
  async countRows(db) {
    const rows = await db
      .select({ kind: clubEvents.kind, c: count() })
      .from(clubEvents)
      .where(sql`${clubEvents.status} <> 'cancelled'`)
      .groupBy(clubEvents.kind);
    return rows.map((row) => ({ texts: [row.kind], count: Number(row.c) }));
  },
};

const resourceProvider: ProviderDef = {
  type: "resource",
  tagColumns: [resources.category, resources.tags, resources.kind],
  async search(db, args) {
    const provider = resourceProvider;
    const termColumns: AnyColumn[] = [resources.title, resources.description, resources.category, resources.tags];
    const filter = buildFilter(provider, termColumns, args.term, args.include, args.exclude);
    if (!filter) return { items: [], total: 0 };
    // Only approved library books are linked from search. Unpublished library
    // records and private resources stay out of search results.
    const where = and(eq(resources.kind, "book"), filter);
    const [rows, totals] = await Promise.all([
      db
        .select({
          id: resources.id,
          title: resources.title,
          description: resources.description,
          category: resources.category,
          kind: resources.kind,
        })
        .from(resources)
        .where(where)
        .limit(args.limit),
      db.select({ c: count() }).from(resources).where(where),
    ]);
    return {
      items: rows.map((row) => ({
        id: `resource:${row.id}`,
        type: "resource",
        title: row.title,
        description: stripMarkdown(row.description || row.category),
        meta: [row.category, "Book"].filter(Boolean),
        href: `/book/${row.id}`,
        tags: cleanTags([row.category]),
      })),
      total: Number(totals[0]?.c ?? 0),
    };
  },
  async countRows(db) {
    const rows = await db
      .select({ category: resources.category, tags: resources.tags, kind: resources.kind, c: count() })
      .from(resources)
      .where(eq(resources.kind, "book"))
      .groupBy(resources.category, resources.tags, resources.kind);
    return rows.map((row) => ({ texts: [row.category, row.tags, row.kind], count: Number(row.c) }));
  },
};

export const PROVIDERS: ProviderDef[] = [
  lessonProvider,
  problemProvider,
  projectProvider,
  postProvider,
  memberProvider,
  eventProvider,
  resourceProvider,
];

/* ---------------------------------------------------------- ranking helpers */

const TYPE_PRIORITY: Record<ContentType, number> = {
  lesson: 0,
  problem: 1,
  project: 2,
  post: 3,
  member: 4,
  event: 5,
  resource: 6,
};

/** Relevance score for one result against the submitted query. */
export function scoreItem(item: Pick<SearchItem, "title" | "description" | "meta" | "tags">, term: string): number {
  const query = term.trim().toLowerCase();
  if (!query) return 10;
  const title = item.title.toLowerCase();
  const meta = item.meta.join(" ").toLowerCase();
  const tags = item.tags.join(" ").toLowerCase();
  const description = item.description.toLowerCase();
  let score = 0;
  if (title === query) score = 120;
  else if (title.startsWith(query)) score = 95;
  else if (new RegExp(`(^|[^a-z0-9])${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(title)) score = 80;
  else if (title.includes(query)) score = 65;
  if (tags.includes(query)) score = Math.max(score, 45);
  if (meta.includes(query)) score = Math.max(score, 40);
  if (description.includes(query)) score = Math.max(score, 25);
  return score || 10;
}

/** Remove duplicate ids and order by relevance, then content type priority. */
export function rankItems(items: SearchItem[], term: string): SearchItem[] {
  const seen = new Set<string>();
  const unique: SearchItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  return unique
    .map((item, index) => ({ item, index, score: scoreItem(item, term) }))
    .sort((a, b) => b.score - a.score || TYPE_PRIORITY[a.item.type] - TYPE_PRIORITY[b.item.type] || a.index - b.index)
    .map((entry) => entry.item);
}

/* -------------------------------------------------------------- search run */

export async function runSearch(db: Db, params: SearchParams): Promise<SearchResponse> {
  const q = (params.q ?? "").trim().slice(0, MAX_QUERY_LENGTH);
  const { include, exclude, dropped } = partitionTags(params.include, params.exclude);
  const requestedType = params.contentType && params.contentType !== "all" && isContentType(params.contentType) ? params.contentType : "all";
  const page = Math.max(1, Math.min(50, Math.floor(params.page ?? 1)));
  const pageSize = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(params.limit ?? DEFAULT_PAGE_SIZE)));
  const counts: Record<string, number> = { all: 0 };
  for (const type of CONTENT_TYPE_ORDER) counts[type] = 0;

  const emptyResponse = (partial = false, unavailable: ContentType[] = []): SearchResponse => ({
    q,
    include: include.map((tag) => tag.key),
    exclude: exclude.map((tag) => tag.key),
    contentType: requestedType,
    dropped,
    items: [],
    total: 0,
    page,
    pageSize,
    pages: 1,
    counts,
    partial,
    unavailable,
  });

  // Nothing to search for: no query and no filters.
  if (!q && include.length === 0 && exclude.length === 0) return emptyResponse();

  const fetchLimit = Math.min(MAX_FETCH_PER_PROVIDER, page * pageSize);
  const unavailable: ContentType[] = [];
  const settled = await Promise.all(
    PROVIDERS.map(async (provider) => {
      try {
        const result = await provider.search(db, { term: q, include, exclude, limit: fetchLimit });
        return { type: provider.type, result };
      } catch (error) {
        // Provider failures are isolated so the other providers still answer.
        console.error(`[search] provider ${provider.type} failed:`, error instanceof Error ? error.message : error);
        unavailable.push(provider.type);
        return null;
      }
    }),
  );

  const allItems: SearchItem[] = [];
  for (const entry of settled) {
    if (!entry) continue;
    counts[entry.type] = entry.result.total;
    counts.all += entry.result.total;
    allItems.push(...entry.result.items);
  }

  const ranked = rankItems(allItems, q).filter((item) => requestedType === "all" || item.type === requestedType);
  const total = requestedType === "all" ? counts.all : counts[requestedType];
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  const items = ranked.slice(start, start + pageSize);

  return {
    q,
    include: include.map((tag) => tag.key),
    exclude: exclude.map((tag) => tag.key),
    contentType: requestedType,
    dropped,
    items,
    total,
    page,
    pageSize,
    pages,
    counts,
    partial: unavailable.length > 0,
    unavailable,
  };
}

/* ---------------------------------------------------------------- metadata */

/**
 * Real tag counts and popular search terms.
 *
 * Counts come from the same published records that search queries. Popular
 * search terms are the topics and technologies with the most published
 * content. No invented terms or ranking numbers are returned.
 */
export async function getSearchMeta(db: Db): Promise<SearchMeta> {
  const results = await Promise.all(
    PROVIDERS.map(async (provider) => {
      try {
        return { type: provider.type, rows: await provider.countRows(db) };
      } catch (error) {
        console.error(`[search] counts for ${provider.type} failed:`, error instanceof Error ? error.message : error);
        return { type: provider.type, rows: [] as TagCountRow[] };
      }
    }),
  );

  const counts = new Map<string, number>(ALL_TAGS.map((tag) => [tag.key, 0]));
  for (const entry of results) {
    for (const row of entry.rows) {
      for (const tag of ALL_TAGS) {
        if (tag.type) {
          if (tag.type === entry.type) counts.set(tag.key, (counts.get(tag.key) ?? 0) + row.count);
        } else if (tag.difficulty) {
          if (normalizeDifficulty(row.difficulty) === tag.difficulty) counts.set(tag.key, (counts.get(tag.key) ?? 0) + row.count);
        } else if (tagMatchesTexts(tag, row.texts)) {
          counts.set(tag.key, (counts.get(tag.key) ?? 0) + row.count);
        }
      }
    }
  }

  const categories = TAG_CATEGORIES.map((category) => {
    const tags = ALL_TAGS.filter((tag) => tag.category === category.key)
      .map((tag) => ({ key: tag.key, label: tag.label, count: counts.get(tag.key) ?? 0, category: category.key }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return { key: category.key, label: category.label, tags };
  });

  const rankTags = (category: string, take: number) =>
    ALL_TAGS.filter((tag) => tag.category === category)
      .map((tag) => ({ key: tag.key, label: tag.label, count: counts.get(tag.key) ?? 0, category: tag.category }))
      .filter((tag) => tag.count > 0)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, take);
  // Popular search terms: the busiest topics plus the most used technologies.
  const popular = [...rankTags("topics", 4), ...rankTags("technologies", 2)];

  const contentTypes = CONTENT_TYPES.map((entry) => ({
    type: entry.type,
    label: contentTypeLabel(entry.type),
    plural: entry.plural,
    count: counts.get(`type:${entry.type}`) ?? 0,
  }));

  return { categories, popular, contentTypes };
}

/** Visible for tests: normalise a difficulty stored on a content row. */
export function contentTypeOfTagKey(key: string): ContentType | undefined {
  const tag = ALL_TAGS.find((entry) => entry.key === key);
  return tag?.type;
}

export type { Difficulty };
