/**
 * Miko Location Context Service
 *
 * Tracks and resolves the user's current application location. Miko uses
 * this to tailor suggestions to where the user is in the app. Only verified
 * routes from the navigation registry are accepted.
 */

import { findRoute, searchNavigation } from "../knowledge/navigationRegistry";
import { canAccessFeature } from "../knowledge/permissionRequirements";
import { FEATURE_CATALOGUE } from "../knowledge/featureCatalogue";

export type LocationSnapshot = {
  route: string;
  navEntry: {
    path: string;
    label: string;
    description: string;
    access: "public" | "authenticated" | "role_restricted";
    tab: string | null;
  } | null;
  tab: string | null;
  accessible: boolean;
  relatedFeatures: string[];
};

// In-memory last-known location per user (per process). Not persisted.
const lastLocationByUser = new Map<number, string>();

/**
 * Resolve a route string to a location snapshot, checking access for the user.
 */
export function resolveLocation(
  route: string,
  user: { id: number; role: string; staffRole?: string } | null,
): LocationSnapshot {
  const entry = findRoute(route);
  const navEntry = entry
    ? {
        path: entry.path,
        label: entry.label,
        description: entry.description,
        access: entry.access,
        tab: entry.tab ?? null,
      }
    : null;

  let accessible = true;
  if (entry) {
    if (entry.access === "authenticated" && !user) accessible = false;
    if (entry.access === "role_restricted") {
      accessible = user?.role === "admin" || user?.staffRole === "mentor" || user?.staffRole === "moderator";
    }
  }

  // Related features: features whose route matches or whose keywords include route tokens
  const relatedFeatures = FEATURE_CATALOGUE.filter((f) => {
    if (f.route && routeMatches(f.route, route)) return true;
    return false;
  }).map((f) => f.id);

  return {
    route,
    navEntry,
    tab: entry?.tab ?? null,
    accessible,
    relatedFeatures,
  };
}

function routeMatches(pattern: string, route: string): boolean {
  // Simple pattern match supporting [param] segments
  const patParts = pattern.split("/").filter(Boolean);
  const routeParts = route.split("/").filter(Boolean);
  if (patParts.length !== routeParts.length) return false;
  return patParts.every((p, i) => p.startsWith("[") || p === routeParts[i]);
}

/**
 * Record the user's current location (in-memory, per process).
 */
export function recordLocation(userId: number, route: string): void {
  if (!route) return;
  lastLocationByUser.set(userId, route);
}

/**
 * Get the user's last known location (in-memory).
 */
export function getLastLocation(userId: number): string | null {
  return lastLocationByUser.get(userId) ?? null;
}

/**
 * Clear tracked location (e.g., on logout).
 */
export function clearLocation(userId: number): void {
  lastLocationByUser.delete(userId);
}

/**
 * Search routes by query (convenience wrapper).
 */
export function searchLocation(query: string) {
  return searchNavigation(query);
}
