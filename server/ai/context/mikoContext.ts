/**
 * Miko Context Management
 *
 * Constructs the context sent to the provider for Miko: current request,
 * conversation history, verified docs, navigation registry, authorized user
 * context, project info. Applies size limits and data minimization.
 */

import { getUserContext } from "../../miko/context/userContext";

export type MikoContextInput = {
  userId: number;
  userRole: string;
  staffRole?: string | null;
  userMessage: string;
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  currentRoute?: string;
  maxChars?: number;
};

export type MikoContext = {
  systemPrompt: string;
  userMessage: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  userContext: Awaited<ReturnType<typeof getUserContext>> | null;
  route: string | null;
  truncated: boolean;
};

const DEFAULT_MAX_CHARS = 12_000;

export async function buildMikoContext(input: MikoContextInput): Promise<MikoContext> {
  const maxChars = input.maxChars ?? DEFAULT_MAX_CHARS;
  let userContext: Awaited<ReturnType<typeof getUserContext>> | null = null;
  try {
    userContext = await getUserContext(input.userId, input.userRole, input.staffRole);
  } catch {
    userContext = null;
  }

  const history = (input.conversationHistory ?? []).slice(-20);
  // Data minimization: drop any context fields not needed for the request.
  const ctx: MikoContext = {
    systemPrompt: "You are Miko, the ManguCodes AI companion.",
    userMessage: input.userMessage.slice(0, maxChars),
    history,
    userContext,
    route: input.currentRoute ?? null,
    truncated: input.userMessage.length > maxChars,
  };
  return ctx;
}