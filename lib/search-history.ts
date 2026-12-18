import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Private per-device search history for Search 2.0.
 * Stored with the app's existing AsyncStorage convention
 * (same store as the theme preference).
 */
export const SEARCH_HISTORY_KEY = "mangucodes.search.history.v1";
export const MAX_SEARCH_HISTORY = 10;
export const VISIBLE_SEARCH_HISTORY = 6;

export type SearchHistoryEntry = { q: string; at: number };

export function normalizeQuery(value: string): string {
  return value.trim().replace(/\s+/g, " ").slice(0, 100);
}

/** Add a query to the front of the list. Matching is case-insensitive. */
export function addHistoryEntry(entries: SearchHistoryEntry[], rawQuery: string, now = Date.now(), max = MAX_SEARCH_HISTORY): SearchHistoryEntry[] {
  const query = normalizeQuery(rawQuery);
  if (!query) return entries;
  const lower = query.toLowerCase();
  const rest = entries.filter((entry) => entry.q.toLowerCase() !== lower);
  return [{ q: query, at: now }, ...rest].slice(0, max);
}

export function removeHistoryEntry(entries: SearchHistoryEntry[], query: string): SearchHistoryEntry[] {
  const lower = normalizeQuery(query).toLowerCase();
  return entries.filter((entry) => entry.q.toLowerCase() !== lower);
}

/** Parse stored JSON safely; bad or old data becomes an empty list. */
export function parseHistory(raw: string | null): SearchHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: SearchHistoryEntry[] = [];
    for (const item of parsed) {
      if (item && typeof item === "object" && typeof item.q === "string") {
        const query = normalizeQuery(item.q);
        if (query) entries.push({ q: query, at: typeof item.at === "number" ? item.at : 0 });
      } else if (typeof item === "string") {
        const query = normalizeQuery(item);
        if (query) entries.push({ q: query, at: 0 });
      }
    }
    return entries.slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

export async function loadSearchHistory(): Promise<SearchHistoryEntry[]> {
  try {
    return parseHistory(await AsyncStorage.getItem(SEARCH_HISTORY_KEY));
  } catch {
    return [];
  }
}

export async function writeSearchHistory(entries: SearchHistoryEntry[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(entries.slice(0, MAX_SEARCH_HISTORY)));
  } catch {
    // History is a convenience. A storage failure must not break search.
  }
}

export async function recordSearch(rawQuery: string): Promise<SearchHistoryEntry[]> {
  const current = await loadSearchHistory();
  const next = addHistoryEntry(current, rawQuery);
  if (next.length !== current.length || next[0]?.q !== current[0]?.q) await writeSearchHistory(next);
  return next;
}

export async function clearSearchHistory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SEARCH_HISTORY_KEY);
  } catch {
    // Ignore storage failures.
  }
}

/** Parse a comma-separated route parameter into a clean list. */
export function parseListParam(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const raw = Array.isArray(value) ? value.join(",") : value;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const key = part.trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}

export function firstParam(value: string | string[] | undefined): string {
  if (!value) return "";
  return Array.isArray(value) ? (value[0] ?? "") : value;
}
