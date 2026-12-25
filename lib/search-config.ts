import type { Href } from "expo-router";

import { CONTENT_TYPES, isContentType, type ContentType } from "@/shared/search/taxonomy";

/** Content types used by search screens. One list shared with the server taxonomy. */
export type SearchContentType = ContentType;
export { CONTENT_TYPES };

export function isSearchContentType(value: string): value is SearchContentType {
  return isContentType(value);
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
