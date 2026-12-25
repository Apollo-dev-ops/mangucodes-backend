/**
 * Temporary AI Storage
 *
 * Conversations and messages expire after 48h; uploaded/generated files after 24h.
 * Individual file limit 15MB; combined per-user quota 100MB.
 */

export const TEMP_STORAGE_RULES = {
  conversationTtlMs: 48 * 60 * 60 * 1000,
  fileTtlMs: 24 * 60 * 60 * 1000,
  maxFileBytes: 15 * 1024 * 1024,
  perUserQuotaBytes: 100 * 1024 * 1024,
};

export type StoredObject = {
  id: string;
  userId: number;
  kind: "conversation" | "message" | "uploaded_file" | "generated_file";
  sizeBytes: number;
  createdAt: number;
  expiresAt: number;
};

export function computeExpiry(kind: StoredObject["kind"], now = Date.now()): number {
  const ttl = kind === "conversation" || kind === "message" ? TEMP_STORAGE_RULES.conversationTtlMs : TEMP_STORAGE_RULES.fileTtlMs;
  return now + ttl;
}

export function isExpired(obj: StoredObject, now = Date.now()): boolean {
  return now >= obj.expiresAt;
}