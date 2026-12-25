/**
 * Miko Application Tools: Capabilities
 */

import { z } from "zod";
import { findCapability, capabilitiesByClass, userCapabilities, adminCapabilities, CAPABILITY_REGISTRY } from "../knowledge/capabilityRegistry";
import type { ToolDefinition, ToolContext } from "./types";

export const capabilityTools: ToolDefinition[] = [
  {
    id: "capability_lookup",
    name: "Capability Lookup",
    description: "Look up a specific capability by ID",
    inputSchema: z.object({ id: z.string().min(1).max(100) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { id: string }) => {
      const cap = findCapability(input.id);
      if (!cap) return { error: "Capability not found." };
      return { id: cap.id, name: cap.name, description: cap.description, permissionClass: cap.permissionClass, tool: cap.tool, requiresAuth: cap.requiresAuth, requiresConfirmation: cap.requiresConfirmation, adminOnly: cap.adminOnly };
    },
  },
  {
    id: "capabilities_by_class",
    name: "Capabilities by Class",
    description: "List capabilities by permission class",
    inputSchema: z.object({ class: z.enum(["A", "B", "C", "D", "E"]) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { class: "A" | "B" | "C" | "D" | "E" }) => {
      const caps = capabilitiesByClass(input.class);
      return caps.map((c) => ({ id: c.id, name: c.name, permissionClass: c.permissionClass, adminOnly: c.adminOnly }));
    },
  },
  {
    id: "available_capabilities",
    name: "Available Capabilities",
    description: "List capabilities available to the current user",
    inputSchema: z.object({}),
    permissionClass: "A",
    requiresAuth: true,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 20, windowMs: 60000 },
    handler: async (ctx: ToolContext) => {
      const caps = ctx.userRole === "admin" ? adminCapabilities() : userCapabilities();
      return caps.map((c) => ({ id: c.id, name: c.name, permissionClass: c.permissionClass }));
    },
  },
  {
    id: "list_all_capabilities",
    name: "List All Capabilities",
    description: "List all capabilities in the registry",
    inputSchema: z.object({}),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 10, windowMs: 60000 },
    handler: async () => {
      return CAPABILITY_REGISTRY.map((c) => ({ id: c.id, name: c.name, permissionClass: c.permissionClass, adminOnly: c.adminOnly }));
    },
  },
];