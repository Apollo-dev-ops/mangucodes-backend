/**
 * Miko Conversation Behaviour
 *
 * Helpers for maintaining conversational context, asking focused
 * clarifications, and distinguishing verified info from assumptions.
 */

export type ConversationState = {
  lastIntent?: string;
  collectedInfo: Record<string, unknown>;
  askedClarification: boolean;
};

export function createConversationState(): ConversationState {
  return { collectedInfo: {}, askedClarification: false };
}

export function needsClarification(request: string): boolean {
  // A single focused clarification for ambiguous requests.
  const ambiguous = request.trim().split(/\s+/).length < 3;
  return ambiguous;
}

export function mergeContext(state: ConversationState, info: Record<string, unknown>): ConversationState {
  return { ...state, collectedInfo: { ...state.collectedInfo, ...info } };
}

export function markClarified(state: ConversationState): ConversationState {
  return { ...state, askedClarification: true };
}

export function isVerified(value: unknown): boolean {
  return value !== null && value !== undefined;
}
