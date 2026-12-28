/**
 * Client side of the idempotency contract.
 *
 * A mutation gets one key. The key is kept for a short time and keyed by the
 * procedure and its input, so "Try again" after a failed attempt sends the
 * same key and the server can return the first result instead of running the
 * mutation twice. A different action, or the same action five minutes later,
 * gets a new key.
 *
 * tRPC batches operations in one HTTP request, and one header cannot carry
 * several keys. A key is therefore sent only when the batch holds exactly one
 * mutation. A batched write still works, without a replay window.
 */

export const IDEMPOTENCY_HEADER = "x-idempotency-key";

export const IDEMPOTENCY_KEY_TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 100;

type Entry = { key: string; at: number };
const entries = new Map<string, Entry>();

function randomPart(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID().replace(/-/g, "");
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export function newIdempotencyKey(): string {
  return `mng-${randomPart()}`;
}

function fingerprintInput(input: unknown): string {
  try {
    return JSON.stringify(input) ?? "null";
  } catch {
    return `unserializable:${String(input)}`;
  }
}

function prune(now: number): void {
  for (const [storedKey, entry] of entries) {
    if (entry.at + IDEMPOTENCY_KEY_TTL_MS <= now) entries.delete(storedKey);
  }
  if (entries.size <= MAX_ENTRIES) return;
  const oldest = [...entries.entries()].sort((a, b) => a[1].at - b[1].at);
  for (const [storedKey] of oldest.slice(0, entries.size - MAX_ENTRIES)) entries.delete(storedKey);
}

/** The key for one action, reused by a retry inside the TTL window. */
export function idempotencyKeyForRequest(path: string, input: unknown, now = Date.now()): string {
  prune(now);
  const storedKey = `${path}:${fingerprintInput(input)}`;
  const existing = entries.get(storedKey);
  if (existing && existing.at + IDEMPOTENCY_KEY_TTL_MS > now) return existing.key;
  const entry = { key: newIdempotencyKey(), at: now };
  entries.set(storedKey, entry);
  return entry.key;
}

/** Drop a key, for example after a result the user will not retry. */
export function forgetIdempotencyKey(path: string, input: unknown): void {
  entries.delete(`${path}:${fingerprintInput(input)}`);
}

type OperationLike = { type?: string; path?: string; input?: unknown };

export function idempotencyHeadersForOps(ops: readonly OperationLike[]): Record<string, string> {
  const mutations = ops.filter((op) => op.type === "mutation");
  if (mutations.length !== 1) return {};
  const op = mutations[0];
  if (!op.path) return {};
  return { [IDEMPOTENCY_HEADER]: idempotencyKeyForRequest(op.path, op.input) };
}

/** Test hook: forget every stored key. */
export function resetIdempotencyKeysForTests(): void {
  entries.clear();
}
