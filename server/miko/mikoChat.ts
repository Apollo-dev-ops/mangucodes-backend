/**
 * Miko Chat Service
 *
 * Main entry point for a Miko chat turn. Builds context, runs the model,
 * streams deltas, tracks real activity, and returns a user-friendly result.
 *
 * Request routing: a short, direct question does not need the slow private
 * reasoning pass. A measured simple question took about 5.7 s to its first
 * token with reasoning on, and about 0.2 s with it off. Long, analytical or
 * file-based questions keep reasoning, so answer quality is not traded away.
 */

import { runAssistant, type AssistantOutcome, AI_FALLBACK_MESSAGE } from "../_core/aiClient";
import { AiFailure } from "../_core/aiClient";
import { executeTool, normalizeToolName } from "./tools";
import { recordTokenUsage } from "../_core/aiGuard";
import { recordSecurityIncident } from "../ai/incidents";
import { MikoActivity, type MikoActivityEvent } from "./activity";
import { buildMikoContext, type MikoTurnInput } from "./mikoContext";
import { defaultMikoModel, resolveMikoModel } from "./models";
import { routeModelWithFallback } from "../ai/providerManager";

export type MikoChatInput = MikoTurnInput & {
  onDelta?: (delta: string, cumulative: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
  /** A registered model id, already checked by the router. */
  model?: string;
};

export type MikoTimings = {
  contextMs: number;
  /** Milliseconds from the start of the turn to the first answer token. */
  firstTokenMs: number | null;
  providerMs: number;
  totalMs: number;
};

export type MikoChatResult = {
  content: string;
  model: string;
  fallback: boolean;
  truncated: boolean;
  activity: string[];
  activityEvents: MikoActivityEvent[];
  usage: AssistantOutcome["usage"];
  timings: MikoTimings;
  error?: string;
  /** Path the assistant opened during this turn, if any. */
  navigatedTo?: string | null;
};

const FRIENDLY_ERRORS: Record<string, string> = {
  not_configured: "Miko is not configured yet. Ask an administrator to set up the AI provider.",
  rate_limited: "You are sending messages too quickly. Please wait a moment and try again.",
  blocked: "That request was blocked by the safety filter.",
  unavailable: "Miko could not reach the AI service right now. Please try again in a moment.",
  empty_response: "Miko could not produce an answer. Please try rephrasing.",
  truncated: "Miko's answer was cut short. You can ask it to continue.",
};

/** A question that needs the reasoning model, or one that only needs a reply. */
export function needsDeepReasoning(message: string, hasFiles = false): boolean {
  if (hasFiles) return true;
  const text = message.trim();
  if (text.length > 320) return true;
  if (text.split(/\s+/).length > 40) return true;
  return /```|function |class |error|traceback|why|compare|analys|design|debug|prove|step by step|explain in detail|algorithm|complexity|optimi[sz]e|architect|refactor|calculate|derive|mismatch|bug/i.test(
    text,
  );
}

/** Strip tool-call markup so it never reaches the user. */
function stripToolCallMarkup(text: string): string {
  let out = text ?? "";
  // Paired tags and their inner content.
  out = out.replace(/<\s*(?:tool[_\-\s]?call|toolcall)\b[^>]*>[\s\S]*?<\s*\/\s*(?:tool[_\-\s]?call|toolcall)\s*>/gi, "");
  // Unclosed tool-call tags: only drop the tag and a following tool-call
  // expression. Never delete trailing prose that may be a real answer.
  out = out.replace(/<\s*(?:tool[_\-\s]?call|toolcall)\b[^>]*>\s*[a-zA-Z0-9_]+\s*\([\s\S]*$/gi, "");
  out = out.replace(/<\s*(?:tool[_\-\s]?call|toolcall)\b[^>]*>\s*\{[\s\S]*$/gi, "");
  // A leftover opening tag on its own is just removed, keeping the answer.
  out = out.replace(/<\s*(?:tool[_\-\s]?call|toolcall)\b[^>]*>/gi, "");
  // Stray closing tags.
  out = out.replace(/<\s*\/\s*(?:tool[_\-\s]?call|toolcall)\s*>/gi, "");
  // Prefixed tool calls written without tags (tool_name, tool name, tool:name).
  out = out.replace(/\btool[:\s_]+[a-zA-Z0-9_]+\s*\([^)]*\)/gi, "");
  return out.trim();
}

export async function runMikoChat(input: MikoChatInput): Promise<MikoChatResult> {
  const { onDelta, signal, maxTokens, model, onActivity, ...turnInput } = input;
  // Resolve the requested model and fall back to another registered companion
  // model when it is missing or unavailable. Never switch silently: record it.
  let resolvedModelId = model;
  if (!resolvedModelId) resolvedModelId = defaultMikoModel()?.id;
  const resolved = resolvedModelId ? resolveMikoModel(resolvedModelId) : null;
  if (resolved && !resolved.available) {
    const fallback = routeModelWithFallback("companion", resolved.id);
    if (fallback) resolvedModelId = fallback.id;
  }
  const providerFallbackUsed = Boolean(resolvedModelId && resolvedModelId !== model);
  const startedAt = Date.now();
  const activity = new MikoActivity(onActivity);
  const timings: MikoTimings = { contextMs: 0, firstTokenMs: null, providerMs: 0, totalMs: 0 };

  const hasFiles = (turnInput.attachments?.length ?? 0) > 0;
  const deep = needsDeepReasoning(turnInput.userMessage, hasFiles);

  const context = await buildMikoContext({ ...turnInput, activity });
  timings.contextMs = context.contextMs;

  const generate = activity.add(deep ? "Thinking through the answer" : "Writing the answer", "generate");
  activity.start(generate);
  const providerStartedAt = Date.now();

  const toolCtx = { userId: turnInput.userId, userRole: turnInput.userRole, staffRole: turnInput.staffRole ?? undefined };
  // Collect the inner text of every tool-call tag, including ones without a
  // closing tag, so a malformed marker cannot leak to the user as an answer.
  const collectToolTagInners = (text: string): string[] => {
    const inners: string[] = [];
    // Paired tags (flexible spelling).
    const pairedRe = /<\s*(?:tool[_\-\s]?call|toolcall)\b[^>]*>([\s\S]*?)<\s*\/\s*(?:tool[_\-\s]?call|toolcall)\s*>/gi;
    let pm: RegExpExecArray | null;
    while ((pm = pairedRe.exec(text)) !== null) {
      const inner = (pm[1] ?? "").trim();
      if (inner) inners.push(inner);
    }
    // Unclosed tags: capture the function-call expression that follows the tag,
    // including a possible "tool:" / "tool_" prefix the model may invent.
    const unclosedRe = /<\s*(?:tool[_\-\s]?call|toolcall)\b[^>]*>\s*((?:tool[:\s_-]+)?[a-zA-Z0-9_]+\s*\([\s\S]*?\))/gi;
    let um: RegExpExecArray | null;
    while ((um = unclosedRe.exec(text)) !== null) {
      const inner = (um[1] ?? "").trim();
      if (inner) inners.push(inner);
    }
    // A tag with no function-call body: treat the whole tag content as a name.
    const bareRe = /<\s*(?:tool[_\-\s]?call|toolcall)\b[^>]*>\s*(?:tool[:\s_-]+)?([a-zA-Z0-9_]+)\s*(?:<|$)/gi;
    let bm: RegExpExecArray | null;
    while ((bm = bareRe.exec(text)) !== null) {
      const inner = (bm[1] ?? "").trim();
      if (inner && !inners.some((v) => v.startsWith(inner))) inners.push(inner);
    }
    return inners;
  };

  const parseToolInner = (inner: string): { name: string; args: Record<string, unknown> } | null => {
    // The model sometimes invents a "tool:" / "tool " / "tool_" prefix before
    // the real tool name. Strip it so the registered id can be recovered.
    let working = (inner ?? "").trim();
    const prefixMatch = working.match(/^tool[:\s_-]+(.*)$/i);
    if (prefixMatch) working = prefixMatch[1].trim();
    // Function-call style: tool_name({ key: "value" }) or tool_name(key="value")
    const fnMatch = working.match(/^([a-zA-Z0-9_]+)\s*\(([\s\S]*)\)\s*$/);
    if (fnMatch) {
      const name = fnMatch[1];
      const argsStr = fnMatch[2].trim();
      const args: Record<string, unknown> = {};
      if (argsStr) {
        let parsed: Record<string, unknown> | null = null;
        const jsonCandidate = argsStr.startsWith("{") ? argsStr : null;
        if (jsonCandidate) {
          try {
            parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
          } catch {
            parsed = null;
          }
        }
        if (parsed && typeof parsed === "object") {
          for (const [key, value] of Object.entries(parsed)) {
            args[key] = value;
          }
        } else {
          let body = argsStr;
          if (body.startsWith("{") && body.endsWith("}")) body = body.slice(1, -1).trim();
          const pairs = body.match(/([a-zA-Z_][a-zA-Z0-9_]*)\s*[:=]\s*("[^"]*"|'[^']*'|[^,}]+)/g) ?? [];
          if (pairs.length > 0) {
            for (const p of pairs) {
              const sepIdx = /[=]/.test(p) && p.indexOf("=") >= 0 && (p.indexOf(":") === -1 || p.indexOf("=") < p.indexOf(":"))
                ? p.indexOf("=")
                : p.indexOf(":");
              const key = p.slice(0, sepIdx).trim();
              let val = p.slice(sepIdx + 1).trim();
              if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1);
              }
              args[key] = val === "true" ? true : val === "false" ? false : val;
            }
          } else {
            const single = argsStr.replace(/^['"]|['"]$/g, "");
            args.query = single;
            args.path = single;
            args.id = single;
          }
        }
      }
      return { name, args };
    }

    // JSON style: { "name": "...", "arguments": { ... } } or { "function": { ... } }
    try {
      const obj = JSON.parse(working) as Record<string, unknown>;
      const rawName =
        (typeof obj.name === "string" && obj.name) ||
        (typeof (obj.function as any)?.name === "string" && (obj.function as any).name) ||
        (typeof obj.tool === "string" && obj.tool) ||
        "";
      const name = rawName.replace(/^tool[:\s_-]+/i, "").trim();
      if (name) {
        let rawArgs: unknown =
          obj.arguments ?? obj.args ?? obj.parameters ?? (obj.function as any)?.arguments ?? (obj.function as any)?.parameters ?? {};
        if (typeof rawArgs === "string") {
          try {
            rawArgs = JSON.parse(rawArgs);
          } catch {
            rawArgs = { query: rawArgs };
          }
        }
        const args = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Record<string, unknown>;
        return { name, args };
      }
    } catch {
      // not JSON
    }

    // Fallback: treat the whole tag body as a tool name with no args.
    if (/^[a-zA-Z0-9_]+$/.test(working)) {
      return { name: working, args: {} };
    }
    return null;
  };

  const extractToolCalls = (text: string): { name: string; args: Record<string, unknown> }[] => {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const seen = new Set<string>();
    for (const inner of collectToolTagInners(text)) {
      const parsed = parseToolInner(inner);
      if (!parsed) continue;
      const key = `${parsed.name}:${JSON.stringify(parsed.args)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      calls.push(parsed);
    }
    return calls;
  };

  let outcome!: AssistantOutcome;
  let messages = context.messages;
  let navigatedTo: string | null = null;
  try {
    let iterations = 0;
    let lastContent = "";
    while (iterations < 3) {
      iterations += 1;
      const buffered: { delta: string; cumulative: string }[] = [];
      let firstBufferedAt: number | null = null;
      outcome = await runAssistant({
        label: "miko:chat",
        messages,
        model: resolvedModelId,
        maxTokens: maxTokens ?? (deep ? 4096 : 900),
        enableThinking: deep,
        temperature: 0.3,
        signal,
        preserveToolCalls: true,
        onDelta: (delta, cumulative) => {
          if (firstBufferedAt === null) firstBufferedAt = Date.now();
          buffered.push({ delta, cumulative });
        },
      });
      const rawCalls = extractToolCalls(outcome.content);
      const calls = rawCalls.map((c) => ({ name: normalizeToolName(c.name), args: c.args }));
      const hasToolMarkup =
        /<\s*\/?\s*tool/i.test(outcome.content) || /\btool[:\s_]+[a-zA-Z0-9_]+\s*\(/.test(outcome.content);
      if (calls.length === 0 && !hasToolMarkup) {
        // Only the final answer is shown to the user. Replaying the buffered
        // deltas keeps streaming working without leaking tool-call markup from
        // earlier iterations.
        if (firstBufferedAt !== null && timings.firstTokenMs === null) {
          timings.firstTokenMs = firstBufferedAt - startedAt;
        }
        for (const item of buffered) {
          onDelta?.(item.delta, item.cumulative);
        }
        lastContent = outcome.content;
        break;
      }
      if (calls.length === 0 && hasToolMarkup) {
        // The model emitted tool-call markup that could not be executed. Strip it
        // so it never reaches the user, and stop the loop.
        const cleaned = stripToolCallMarkup(outcome.content);
        if (cleaned) onDelta?.(cleaned, cleaned);
        lastContent = cleaned || AI_FALLBACK_MESSAGE;
        outcome = { ...outcome, content: cleaned || AI_FALLBACK_MESSAGE };
        break;
      }
      // Execute tools and feed results back.
      const results = await Promise.all(
        calls.map(async (c) => {
          const r = await executeTool(c.name, toolCtx, c.args);
          if (
            c.name === "route_opener" &&
            r && r.ok && r.data && typeof (r.data as any).path === "string"
          ) {
            navigatedTo = (r.data as any).path;
          }
          return { name: c.name, result: r };
        }),
      );
      const resultText = results
        .map((r) => `<tool_result tool="${r.name}">${JSON.stringify(r.result).slice(0, 2000)}</tool_result>`)
        .join("\n");
      messages = [
        ...messages,
        { role: "assistant", content: outcome.content },
        { role: "user", content: `<tool_results>\n${resultText}\n</tool_results>` },
      ];
      lastContent = outcome.content;
    }
    if (!outcome) throw new Error("no outcome");
    // If the final answer still contains tool calls, strip them. When the whole
    // answer was a tool call, keep a friendly fallback instead of empty text.
    const cleaned = stripToolCallMarkup(outcome.content);
    if (cleaned !== outcome.content) {
      outcome = { ...outcome, content: cleaned || AI_FALLBACK_MESSAGE };
    }
    if (!outcome.content.trim()) {
      outcome = { ...outcome, content: AI_FALLBACK_MESSAGE, fallbackUsed: true };
    }
    activity.finish(generate);
    const check = activity.add("Checking the answer", "generate");
    activity.finish(check);
  } catch (error) {
    activity.finish(generate, "failed");
    const aiFailure = error instanceof AiFailure ? error : null;
    const code = aiFailure?.code ?? "unavailable";
    if (code === "blocked") {
      // Store the fact of the block, not the message itself.
      await recordSecurityIncident({
        kind: "policy_violation",
        severity: "low",
        actorId: turnInput.userId,
        detail: `Miko chat message blocked by the safety gateway (length ${turnInput.userMessage.length} characters).`,
        blocked: true,
      });
    }
    const friendly = FRIENDLY_ERRORS[code] ?? "Miko could not complete the request. Please try again.";
    timings.providerMs = Date.now() - providerStartedAt;
    timings.totalMs = Date.now() - startedAt;
    activity.settle("failed");
    return {
      content: friendly,
      model: resolvedModelId ?? "",
      fallback: true,
      truncated: false,
      activity: activity.snapshot(),
      activityEvents: activity.list(),
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, reasoningTokens: 0 },
      timings,
      error: friendly,
      navigatedTo: null,
    };
  }

  timings.providerMs = Date.now() - providerStartedAt;
  timings.totalMs = Date.now() - startedAt;
  recordTokenUsage(turnInput.userId, outcome.usage.totalTokens);

  console.info("[miko] turn", {
    deep,
    contextMs: timings.contextMs,
    firstTokenMs: timings.firstTokenMs,
    providerMs: timings.providerMs,
    totalMs: timings.totalMs,
    files: turnInput.attachments?.length ?? 0,
    promptTokens: outcome.usage.promptTokens,
    completionTokens: outcome.usage.completionTokens,
  });

  return {
    content: outcome.content,
    model: outcome.model,
    fallback: outcome.fallbackUsed || providerFallbackUsed,
    truncated: outcome.truncated,
    activity: activity.snapshot(),
    activityEvents: activity.list(),
    usage: outcome.usage,
    timings,
    navigatedTo,
  };
}

export default runMikoChat;
