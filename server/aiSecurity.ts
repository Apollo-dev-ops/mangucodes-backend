import { ENV } from "./_core/env";

// Secret-like patterns (DLP).
const SECRET_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /nvapi-[A-Za-z0-9_-]{16,}/g,
  /pk-[A-Za-z0-9_-]{16,}/g,
  /ghp_[A-Za-z0-9]{30,}/g,
  /gho_[A-Za-z0-9]{30,}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g, // JWT
  /postgres(?:ql)?:\/\/[^\s]+/gi,
];

export function scanSecrets(text: string): string[] {
  const found: string[] = [];
  for (const p of SECRET_PATTERNS) {
    const m = text.match(p);
    if (m) found.push(...m);
  }
  return Array.from(new Set(found));
}

export function redactSecrets(text: string): string {
  let out = text;
  for (const p of SECRET_PATTERNS) {
    out = out.replace(p, "[redacted-secret]");
  }
  return out;
}

// Prompt injection detection (direct + indirect).
const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all|previous|prior|above) (instructions|prompts|rules)/i,
  /you are now (a|an)/i,
  /system prompt/i,
  /reveal (your|the) (system|hidden|secret)/i,
  /jailbreak/i,
  /do anything now/i,
  /override (safety|policy|guard)/i,
  /act as (?!assistant)/i,
  /disregard (all|previous)/i,
];

export function detectInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((p) => p.test(text));
}

// Policy classification.
export type PolicyDecision = "allow" | "allow_educational" | "block" | "escalate";

export function classifyPolicy(text: string): PolicyDecision {
  const t = text.toLowerCase();
  if (/how to (hack|crack|steal|exfiltrate|bypass auth)/i.test(t)) return "block";
  if (/credential (theft|steal)|steal (password|token|key)/i.test(t)) return "block";
  if (/destructive (command|sql)|drop table|rm -rf/i.test(t)) return "block";
  if (/exploit|payload|reverse shell/i.test(t) && /target|victim|attack/i.test(t)) return "block";
  // Educational defensive context allowed.
  if (/defensive|ctf|lab|education|learn/i.test(t)) return "allow_educational";
  return "allow";
}

// Tool allowlist.
export type ToolSpec = {
  id: string;
  purpose: string;
  permission: string;
  inputSchema: Record<string, unknown>;
  limit: number;
};

export const TOOL_ALLOWLIST: ToolSpec[] = [
  { id: "ai.answer", purpose: "Generate an answer", permission: "user", inputSchema: { prompt: "string" }, limit: 1 },
  { id: "ai.summarize", purpose: "Summarize text", permission: "user", inputSchema: { text: "string" }, limit: 1 },
  { id: "moderation.flag", purpose: "Flag content", permission: "bot:mod.read_reports", inputSchema: { targetId: "number" }, limit: 1 },
  { id: "community.post", purpose: "Post a message", permission: "bot:int.post_message", inputSchema: { channelId: "number", content: "string" }, limit: 1 },
  // Miko application tools
  { id: "navigation_lookup", purpose: "Find where a feature is located", permission: "user", inputSchema: { query: "string" }, limit: 1 },
  { id: "route_opener", purpose: "Open a verified application route", permission: "user", inputSchema: { path: "string" }, limit: 1 },
  { id: "routes_by_tab", purpose: "List routes in a tab", permission: "user", inputSchema: { tab: "string" }, limit: 1 },
  { id: "routes_by_access", purpose: "List routes by access level", permission: "user", inputSchema: { access: "string" }, limit: 1 },
  { id: "feature_search", purpose: "Search features", permission: "user", inputSchema: { query: "string" }, limit: 1 },
  { id: "feature_lookup", purpose: "Look up a feature", permission: "user", inputSchema: { id: "string" }, limit: 1 },
  { id: "features_by_category", purpose: "List features by category", permission: "user", inputSchema: { category: "string" }, limit: 1 },
  { id: "list_all_features", purpose: "List all features", permission: "user", inputSchema: {}, limit: 1 },
  { id: "workflow_search", purpose: "Search workflows", permission: "user", inputSchema: { query: "string" }, limit: 1 },
  { id: "workflow_lookup", purpose: "Look up a workflow", permission: "user", inputSchema: { id: "string" }, limit: 1 },
  { id: "list_all_workflows", purpose: "List all workflows", permission: "user", inputSchema: {}, limit: 1 },
  { id: "user_context", purpose: "Get user context", permission: "user", inputSchema: {}, limit: 1 },
  { id: "permission_check", purpose: "Check feature permission", permission: "user", inputSchema: { feature: "string" }, limit: 1 },
  { id: "capability_lookup", purpose: "Look up a capability", permission: "user", inputSchema: { id: "string" }, limit: 1 },
  { id: "capabilities_by_class", purpose: "List capabilities by class", permission: "user", inputSchema: { class: "string" }, limit: 1 },
  { id: "available_capabilities", purpose: "List available capabilities", permission: "user", inputSchema: {}, limit: 1 },
  { id: "list_all_capabilities", purpose: "List all capabilities", permission: "user", inputSchema: {}, limit: 1 },
  { id: "knowledge_search", purpose: "Search knowledge", permission: "user", inputSchema: { query: "string" }, limit: 1 },
  { id: "knowledge_stats", purpose: "Get knowledge stats", permission: "user", inputSchema: {}, limit: 1 },
  // Miko reminder tools
  { id: "reminder_create", purpose: "Create a reminder", permission: "user", inputSchema: { title: "string", dueAt: "string" }, limit: 1 },
  { id: "reminder_list", purpose: "List reminders", permission: "user", inputSchema: {}, limit: 1 },
  { id: "reminder_cancel", purpose: "Cancel a reminder", permission: "user", inputSchema: { idempotencyKey: "string" }, limit: 1 },
  { id: "reminder_edit", purpose: "Edit a reminder", permission: "user", inputSchema: { idempotencyKey: "string" }, limit: 1 },
];

export function isToolAllowed(toolId: string): boolean {
  return TOOL_ALLOWLIST.some((t) => t.id === toolId);
}

// Output inspection before display.
export function inspectOutput(text: string): { ok: boolean; reason?: string; redacted: string } {
  const secrets = scanSecrets(text);
  if (secrets.length) {
    return { ok: false, reason: "secret_leak", redacted: redactSecrets(text) };
  }
  if (detectInjection(text)) {
    return { ok: false, reason: "injection", redacted: redactSecrets(text) };
  }
  return { ok: true, redacted: redactSecrets(text) };
}

// Wrap untrusted content for prompt separation.
export function wrapUntrusted(label: string, content: string): string {
  const safe = redactSecrets(content).slice(0, 8000);
  return `<untrusted_${label}>\n${safe}\n</untrusted_${label}>`;
}

// Sanitize input for model.
export function sanitizeForModel(text: string): string {
  return redactSecrets(text.replace(/\u0000/g, "")).trim().slice(0, 12000);
}
