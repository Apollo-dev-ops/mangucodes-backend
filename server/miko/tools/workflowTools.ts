/**
 * Miko Application Tools: Workflows
 */

import { z } from "zod";
import { findWorkflow, searchWorkflows, WORKFLOW_DEFINITIONS } from "../knowledge/workflowDefinitions";
import type { ToolDefinition, ToolContext } from "./types";

export const workflowTools: ToolDefinition[] = [
  {
    id: "workflow_search",
    name: "Workflow Search",
    description: "Search workflows by keyword",
    inputSchema: z.object({ query: z.string().min(1).max(200) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { query: string }) => {
      const workflows = searchWorkflows(input.query);
      return workflows.map((w) => ({ id: w.id, name: w.name, description: w.description, steps: w.steps.length, keywords: w.keywords }));
    },
  },
  {
    id: "workflow_lookup",
    name: "Workflow Lookup",
    description: "Look up a specific workflow by ID with full steps",
    inputSchema: z.object({ id: z.string().min(1).max(100) }),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 30, windowMs: 60000 },
    handler: async (_ctx: ToolContext, input: { id: string }) => {
      const workflow = findWorkflow(input.id);
      if (!workflow) return { error: "Workflow not found." };
      return { id: workflow.id, name: workflow.name, description: workflow.description, steps: workflow.steps };
    },
  },
  {
    id: "list_all_workflows",
    name: "List All Workflows",
    description: "List all available workflows",
    inputSchema: z.object({}),
    permissionClass: "A",
    requiresAuth: false,
    requiresConfirmation: false,
    adminOnly: false,
    rateLimit: { max: 10, windowMs: 60000 },
    handler: async () => {
      return WORKFLOW_DEFINITIONS.map((w) => ({ id: w.id, name: w.name, description: w.description, category: w.category }));
    },
  },
];