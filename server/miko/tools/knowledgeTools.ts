/**
 * Miko Application Tools: Knowledge Search
 */

import { z } from "zod";
import { searchKnowledge, knowledgeStats } from "../knowledge";
import type { ToolDefinition, ToolContext } from "./types";

export const knowledgeTools: ToolDefinition[] = [
  {
    id: "knowledge_search",
    name: "Knowledge Search",
    description: "Search across all knowledge types (routes, features, workflows)",
    inputSchema: z.object({ query: z.string().min(1).max(200) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { query: string }) => {
      const results = searchKnowledge(input.query);
      return {
        routes: results.routes.map((r) => ({ path: r.path, label: r.label })),
        features: results.features.map((f) => ({ id: f.id, name: f.name, description: f.description })),
        workflows: results.workflows.map((w) => ({ id: w.id, name: w.name, description: w.description })),
      };
    },
  },
  {
    id: "knowledge_stats",
    name: "Knowledge Stats",
    description: "Get statistics about the knowledge layer",
    inputSchema: z.object({}),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 10, windowMs: 60000 },
    handler: async () => {
      return knowledgeStats();
    },
  },
];