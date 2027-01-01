/**
 * Miko Application Tools: Registry and Executor
 */

import { createHash } from "node:crypto";
import { recordAttempt } from "../../_core/rateLimit";
import { isToolAllowed } from "../../aiSecurity";
import { getDb } from "../../db";
import { toolAuditLog } from "../../../drizzle/schema";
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
 * Write one audit row for a tool call. The input is hashed, never stored.
 * A failed audit write never blocks the tool.
 */
async function auditToolCall(
  toolId: string,
  ctx: ToolContext,
  rawInput: unknown,
  result: "ok" | "denied" | "error",
  detail: string,
): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    const inputHash = createHash("sha256").update(JSON.stringify(rawInput ?? null)).digest("hex");
    await db.insert(toolAuditLog).values({
      toolId: toolId.slice(0, 80),
      actorId: ctx.userId ?? null,
      inputHash,
      result,
      detail: detail.slice(0, 500),
    });
  } catch (error) {
    console.warn("[tools] audit row not stored", error instanceof Error ? error.message : error);
  }
}

/**
 * Execute a tool with auth, validation, and rate limiting.
 * Every call writes one row to tool_audit_log.
 */
export async function executeTool(
  toolId: string,
  ctx: ToolContext,
  rawInput: unknown,
  options?: { confirmed?: boolean },
): Promise<ToolResult> {
  // Check tool allowlist
  if (!isToolAllowed(toolId)) {
    await auditToolCall(toolId, ctx, rawInput, "denied", "Tool is not in the allowlist.");
    return { ok: false, error: `Tool "${toolId}" is not in the allowlist.` };
  }

  const tool = registry.get(toolId);
  if (!tool) {
    await auditToolCall(toolId, ctx, rawInput, "denied", "Tool is not registered.");
    return { ok: false, error: `Tool "${toolId}" not found.` };
  }

  // Auth check
  if (tool.requiresAuth && !ctx.userId) {
    await auditToolCall(toolId, ctx, rawInput, "denied", "Authentication required.");
    return { ok: false, error: "Authentication required." };
  }

  // Admin check
  if (tool.adminOnly && ctx.userRole !== "admin") {
    await auditToolCall(toolId, ctx, rawInput, "denied", "Admin access required.");
    return { ok: false, error: "Admin access required." };
  }

  // Rate limit
  const rateLimitKey = `miko:${toolId}:${ctx.userId || "anon"}`;
  const rateResult = await recordAttempt(rateLimitKey, tool.rateLimit.max, tool.rateLimit.windowMs);
  if (!rateResult.ok) {
    await auditToolCall(toolId, ctx, rawInput, "denied", "Rate limit exceeded.");
    return { ok: false, error: "Rate limit exceeded.", rateLimited: true };
  }

  // Validate input
  const parsed = tool.inputSchema.safeParse(rawInput);
  if (!parsed.success) {
    await auditToolCall(toolId, ctx, rawInput, "denied", "Input failed validation.");
    return { ok: false, error: `Invalid input: ${parsed.error.message}` };
  }

  // Check confirmation requirement
  if (tool.requiresConfirmation && !options?.confirmed) {
    await auditToolCall(toolId, ctx, parsed.data, "ok", "Waiting for user confirmation. Not executed.");
    return { ok: true, data: { requiresConfirmation: true, toolId, input: parsed.data } };
  }

  // Execute
  try {
    const result = await tool.handler(ctx, parsed.data);
    await auditToolCall(toolId, ctx, parsed.data, "ok", "Executed.");
    return { ok: true, data: result };
  } catch (error) {
    await auditToolCall(toolId, ctx, parsed.data, "error", error instanceof Error ? error.message : "Unknown error");
    return { ok: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}

/**
 * Normalise a tool name the model may have prefixed (for example `tool_feature_search`
 * -> `feature_search`). Returns the name unchanged when no registered tool matches.
 */
export function normalizeToolName(name: string): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return trimmed;
  if (registry.has(trimmed)) return trimmed;
  const prefixMatch = trimmed.match(/^tool[:\s_-]+(.*)$/i);
  if (prefixMatch) {
    const stripped = prefixMatch[1].trim();
    if (registry.has(stripped)) return stripped;
  }
  const prefixes = ["tool_", "tool-", "tool ", "tool:"];
  for (const prefix of prefixes) {
    if (trimmed.toLowerCase().startsWith(prefix)) {
      const stripped = trimmed.slice(prefix.length).trim();
      if (registry.has(stripped)) return stripped;
    }
  }
  // Case-insensitive fallback.
  const lower = trimmed.toLowerCase();
  for (const id of registry.keys()) {
    if (id.toLowerCase() === lower) return id;
  }
  for (const id of registry.keys()) {
    if (lower.endsWith(id.toLowerCase()) && lower !== id.toLowerCase()) {
      // Handle prefixed names like `miko_feature_search` only if the suffix is a tool.
      if (lower.endsWith("_" + id.toLowerCase()) || lower.endsWith("-" + id.toLowerCase())) {
        return id;
      }
    }
  }
  return trimmed;
}

/**
 * Describe a Zod schema as a compact argument shape string, so the model
 * sees the real parameter names and types instead of guessing.
 */
function describeZod(schema: any, depth = 0): string {
  if (!schema) return "unknown";
  const type = schema.type ?? schema._def?.type ?? schema.def?.type;
  if (type === "optional" || type === "nullable") {
    const inner = schema.def?.innerType ?? schema._def?.innerType;
    return `${describeZod(inner, depth)} (optional)`;
  }
  if (type === "string") return "string";
  if (type === "number") return "number";
  if (type === "boolean") return "boolean";
  if (type === "enum") {
    const entries = schema.def?.entries ?? schema._def?.entries ?? {};
    const values = Object.keys(entries);
    return values.length > 0 ? "enum(" + values.join("|") + ")" : "enum";
  }
  if (type === "array") {
    const element = schema.def?.element ?? schema._def?.element;
    return `array<${describeZod(element, depth + 1)}>`;
  }
  if (type === "object") {
    const shape =
      typeof schema.shape === "function" ? schema.shape() : schema.shape ?? schema._def?.shape?.();
    const fields = Object.entries(shape ?? {}).map(
      ([key, value]) => `${key}: ${describeZod(value, depth + 1)}`,
    );
    return fields.length > 0 ? `{ ${fields.join(", ")} }` : "{}";
  }
  return type ?? "unknown";
}

/**
 * A compact catalogue of every registered Miko tool, with its real argument
 * shape. Injected into the system prompt so the model cannot invent tools.
 */
export function toolCatalog(): string {
  return getAllTools()
    .map((tool) => `- ${tool.id}(${describeZod(tool.inputSchema)}) — ${tool.description}`)
    .join("\n");
}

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
