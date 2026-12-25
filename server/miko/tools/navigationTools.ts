/**
 * Miko Application Tools: Navigation
 */

import { z } from "zod";
import { findRoute, searchNavigation, routesByAccess, routesByTab, NAVIGATION_REGISTRY } from "../knowledge/navigationRegistry";
import type { ToolDefinition, ToolContext } from "./types";

export const navigationTools: ToolDefinition[] = [
  {
    id: "navigation_lookup",
    name: "Navigation Lookup",
    description: "Find where a feature is located in the app by searching routes",
    inputSchema: z.object({ query: z.string().min(1).max(200) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { query: string }) => {
      const routes = searchNavigation(input.query);
      return routes.map((r) => ({ path: r.path, label: r.label, description: r.description, access: r.access }));
    },
  },
  {
    id: "route_opener",
    name: "Route Opener",
    description: "Open a verified application route by path",
    inputSchema: z.object({ path: z.string().min(1).max(300) }),
    permissionClass: "A",
    requiresAuth: true,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (ctx: ToolContext, input: { path: string }) => {
      const route = findRoute(input.path);
      if (!route) return { error: "Route not found in navigation registry." };
      if (route.access === "role_restricted" && ctx.userRole !== "admin") {
        return { error: "This route requires elevated permissions." };
      }
      return { path: route.path, label: route.label, access: route.access };
    },
  },
  {
    id: "routes_by_tab",
    name: "Routes by Tab",
    description: "List all routes in a specific tab",
    inputSchema: z.object({ tab: z.string().min(1).max(50) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { tab: string }) => {
      const routes = routesByTab(input.tab as any);
      return routes.map((r) => ({ path: r.path, label: r.label, access: r.access }));
    },
  },
  {
    id: "routes_by_access",
    name: "Routes by Access",
    description: "List routes filtered by access level",
    inputSchema: z.object({ access: z.enum(["public", "authenticated", "role_restricted"]) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { access: "public" | "authenticated" | "role_restricted" }) => {
      const routes = routesByAccess(input.access);
      return routes.map((r) => ({ path: r.path, label: r.label, tab: r.tab }));
    },
  },
];