/**
 * Miko Application Tools: User Context
 */

import { z } from "zod";
import type { ToolDefinition, ToolContext } from "./types";
import { getUserContext } from "../context/userContext";

export const userContextTools: ToolDefinition[] = [
  {
    id: "user_context",
    name: "User Context",
    description: "Get the current user's context (profile, permissions, learning progress, rank/XP, active contests, projects, preferences)",
    inputSchema: z.object({}),
    permissionClass: "B",
    requiresAuth: true,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (ctx: ToolContext) => {
      return await getUserContext(ctx.userId, ctx.userRole, ctx.staffRole);
    },
  },
  {
    id: "permission_check",
    name: "Permission Check",
    description: "Check if the current user can access a feature",
    inputSchema: z.object({ feature: z.string().min(1).max(100) }),
    permissionClass: "A",
    requiresAuth: true,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (ctx: ToolContext, input: { feature: string }) => {
      const { canAccessFeature } = await import("../knowledge/permissionRequirements");
      const canAccess = canAccessFeature(input.feature, { id: ctx.userId, role: ctx.userRole, staffRole: ctx.staffRole });
      return { feature: input.feature, canAccess };
    },
  },
];
