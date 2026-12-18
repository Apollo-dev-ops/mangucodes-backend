import type { Href } from "expo-router";

/** Client-safe content type list used by search screens. Mirrors the server taxonomy. */
export type SearchContentType = "lesson" | "problem" | "project" | "post" | "member" | "event" | "resource";

export const CONTENT_TYPES: { type: SearchContentType; label: string; plural: string; icon: string }[] = [
  { type: "lesson", label: "Lesson", plural: "Lessons", icon: "book-open" },
  { type: "problem", label: "Problem", plural: "Problems", icon: "code" },
  { type: "project", label: "Project", plural: "Projects", icon: "folder" },
  { type: "post", label: "Post", plural: "Posts", icon: "message-circle" },
  { type: "member", label: "Member", plural: "Members", icon: "user" },
  { type: "event", label: "Event", plural: "Events", icon: "calendar" },
  { type: "resource", label: "Resource", plural: "Resources", icon: "book" },
];

export function contentLabel(type: SearchContentType): string {
  return CONTENT_TYPES.find((entry) => entry.type === type)?.label ?? "Result";
}

export function isSearchContentType(value: string): value is SearchContentType {
  return CONTENT_TYPES.some((entry) => entry.type === value);
}

export const SEARCH_LANDING: Href = "/search" as Href;
export const SEARCH_PAGE: Href = "/search/query" as Href;
export const SEARCH_TAGS: Href = "/search/tags" as Href;

/** Build the Search Results route with optional query and tag filters. */
export function buildResultsHref(params: { q?: string; include?: string[]; exclude?: string[]; type?: string }): Href {
  const pairs: string[] = [];
  if (params.q && params.q.trim()) pairs.push(`q=${encodeURIComponent(params.q.trim())}`);
  if (params.include && params.include.length) pairs.push(`include=${encodeURIComponent(params.include.join(","))}`);
  if (params.exclude && params.exclude.length) pairs.push(`exclude=${encodeURIComponent(params.exclude.join(","))}`);
  if (params.type && params.type !== "all") pairs.push(`type=${encodeURIComponent(params.type)}`);
  return (`/search/results${pairs.length ? `?${pairs.join("&")}` : ""}`) as Href;
}

/** Build the Tag Filter route, optionally with existing selections. */
export function buildTagsHref(params?: { include?: string[]; exclude?: string[]; q?: string }): Href {
  const pairs: string[] = [];
  if (params?.q && params.q.trim()) pairs.push(`q=${encodeURIComponent(params.q.trim())}`);
  if (params?.include?.length) pairs.push(`include=${encodeURIComponent(params.include.join(","))}`);
  if (params?.exclude?.length) pairs.push(`exclude=${encodeURIComponent(params.exclude.join(","))}`);
  return (`/search/tags${pairs.length ? `?${pairs.join("&")}` : ""}`) as Href;
}
