/**
 * Miko Context Construction
 *
 * Builds the message list and system prompt for a Miko chat turn.
 * Pulls verified user context, location, and relevant knowledge while
 * minimizing the data sent to the model.
 */

import type { Message } from "../_core/messageTypes";
import { getUserContext } from "./context/userContext";
import { resolveLocation, getLastLocation } from "./context/locationContext";
import { searchKnowledge } from "./knowledge";
import { buildSystemPrompt } from "./mikoPrompts";

export type MikoTurnInput = {
  userId: number;
  userRole: string;
  staffRole?: string | null;
  userMessage: string;
  conversationHistory?: { role: "user" | "assistant"; content: string }[];
  currentRoute?: string;
};

export type MikoContextResult = {
  systemPrompt: string;
  messages: Message[];
  activity: string[];
  userContext: Awaited<ReturnType<typeof getUserContext>>;
  location: ReturnType<typeof resolveLocation> | null;
};

const MAX_HISTORY = 12;
const MAX_KNOWLEDGE_ITEMS = 6;

export async function buildMikoContext(input: MikoTurnInput): Promise<MikoContextResult> {
  const activity: string[] = ["understanding"];

  // User context
  activity.push("preparing context");
  const userContext = await getUserContext(input.userId, input.userRole, input.staffRole);

  // Location
  activity.push("retrieving information");
  const route = input.currentRoute || getLastLocation(input.userId) || undefined;
  const location = route ? resolveLocation(route, { id: input.userId, role: input.userRole, staffRole: input.staffRole ?? undefined }) : null;

  // Knowledge search
  const knowledge = searchKnowledge(input.userMessage);
  const knowledgeLines: string[] = [];
  for (const r of knowledge.routes.slice(0, MAX_KNOWLEDGE_ITEMS)) {
    knowledgeLines.push(`Route: ${r.path} - ${r.label} (${r.description})`);
  }
  for (const f of knowledge.features.slice(0, MAX_KNOWLEDGE_ITEMS)) {
    knowledgeLines.push(`Feature: ${f.id} - ${f.name} (${f.description})`);
  }
  for (const w of knowledge.workflows.slice(0, MAX_KNOWLEDGE_ITEMS)) {
    knowledgeLines.push(`Workflow: ${w.id} - ${w.name} (${w.description})`);
  }

  // Build extra context (minimized)
  const extraParts: string[] = [];
  if (location?.navEntry) {
    extraParts.push(`Current location: ${location.navEntry.label} (${location.navEntry.path})`);
  }
  if (userContext.profile) {
    extraParts.push(`User profile: ${userContext.profile.displayName ?? "unknown"}, skill level ${userContext.profile.skillLevel ?? "unknown"}, XP ${userContext.engagement?.xp ?? 0}, level ${userContext.engagement?.level.name ?? "unknown"}.`);
  }
  if (userContext.learning.enrolledPaths.length > 0) {
    extraParts.push(`Enrolled paths: ${userContext.learning.enrolledPaths.map((p) => `${p.title} (${p.completed}/${p.total})`).join("; ")}`);
  }
  if (userContext.activeContests.length > 0) {
    extraParts.push(`Active contests: ${userContext.activeContests.map((c) => c.title).join(", ")}`);
  }
  if (knowledgeLines.length > 0) {
    extraParts.push("Relevant verified knowledge:\n" + knowledgeLines.join("\n"));
  }
  extraParts.push(`Available features for this user: ${userContext.availableFeatureIds.slice(0, 30).join(", ")}`);

  const systemPrompt = buildSystemPrompt(extraParts.join("\n\n"));

  // Assemble messages
  const messages: Message[] = [{ role: "system", content: systemPrompt }];
  const history = (input.conversationHistory ?? []).slice(-MAX_HISTORY);
  for (const h of history) {
    messages.push({ role: h.role, content: h.content });
  }
  messages.push({ role: "user", content: `<user>${input.userMessage}</user>` });

  activity.push("checking permissions");
  activity.push("generating");

  return { systemPrompt, messages, activity, userContext, location };
}
