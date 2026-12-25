/**
 * Miko Application Tools: Registry and Executor
 */

import { recordAttempt } from "../../_core/rateLimit";
import { isToolAllowed } from "../../aiSecurity";
import {
  navigationTools,
} from "./navigationTools";
import { featureTools } from "./featureTools";
import { workflowTools } from "./workflowTools";
import { userContextTools } from "./userContextTools";
import { capabilityTools } from "./capabilityTools";
import { knowledgeTools } from "./knowledgeTools";
import { reminderTools } from "./reminderTools";
import type { ToolDefinition, ToolContext, ToolResult, ToolRegistry } from "./types";

// All registered tools
const ALL_TOOLS: ToolDefinition[] = [
  ...navigationTools,
  ...featureTools,
  ...workflowTools,
  ...userContextTools,
  ...capabilityTools,
  ...knowledgeTools,
  ...reminderTools,
];

// Build the registry
const registry: ToolRegistry = new Map();
for (const tool of ALL_TOOLS) {
  registry.set(tool.id, tool);
}

/**
 * Get a tool by ID.
 */
export function getTool(id: string): ToolDefinition | undefined {
  return registry.get(id);
}

/**
 * Get all registered tools.
 */
export function getAllTools(): ToolDefinition[] {
  return Array.from(registry.values());
}

/**
 * Get tools by permission class.
 */
export function getToolsByClass(cls: string): ToolDefinition[] {
  return ALL_TOOLS.filter((t) => t.permissionClass === cls);
}

/**
 * Execute a tool with auth, validation, and rate limiting.
 */
export async function executeTool(
  toolId: string,
  ctx: ToolContext,
  rawInput: unknown,
  options?: { confirmed?: boolean },
): Promise<ToolResult> {
  // Check tool allowlist
  if (!isToolAllowed(toolId)) {
    return { ok: false, error: `Tool "${toolId}" is not in the allowlist.` };
  }

  const tool = registry.get(toolId);
  if (!tool) {
    return { ok: false, error: `Tool "${toolId}" not found.` };
  }

  // Auth check
  if (tool.requiresAuth && !ctx.userId) {
    return { ok: false, error: "Authentication required." };
  }

  // Admin check
  if (tool.adminOnly && ctx.userRole !== "admin") {
    return { ok: false, error: "Admin access required." };
  }

  // Rate limit
  const rateLimitKey = `miko:${toolId}:${ctx.userId || "anon"}`;
  const rateResult = await recordAttempt(rateLimitKey, tool.rateLimit.max, tool.rateLimit.windowMs);
  if (!rateResult.ok) {
    return { ok: false, error: "Rate limit exceeded.", rateLimited: true };
  }

  // Validate input
  const parsed = tool.inputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, error: `Invalid input: ${parsed.error.message}` };
  }

  // Check confirmation requirement
  if (tool.requiresConfirmation && !options?.confirmed) {
    return { ok: true, data: { requiresConfirmation: true, toolId, input: parsed.data } };
  }

  // Execute
  try {
    const result = await tool.handler(ctx, parsed.data);
    return { ok: true, data: result };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}

/**
 * Check if a tool requires confirmation before execution.
 */
export function toolRequiresConfirmation(toolId: string): boolean {
  const tool = registry.get(toolId);
  return tool?.requiresConfirmation ?? false;
}

/**
 * Get tool count.
 */
export function toolCount(): number {
  return registry.size;
}
