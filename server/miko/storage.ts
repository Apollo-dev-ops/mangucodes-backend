/**
 * Miko Temporary Storage Awareness
 *
 * Constants and helpers for temporary storage retention and quotas.
 * Miko must explain these limits clearly and never silently delete files.
 */

export const STORAGE_RULES = {
  conversationExpiryHours: 48,
  fileExpiryHours: 24,
  maxFileBytes: 15 * 1024 * 1024,
  maxUserBytes: 100 * 1024 * 1024,
} as const;

export function conversationExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + STORAGE_RULES.conversationExpiryHours * 60 * 60 * 1000);
}

export function fileExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + STORAGE_RULES.fileExpiryHours * 60 * 60 * 1000);
}

export function isFileTooLarge(sizeBytes: number): boolean {
  return sizeBytes > STORAGE_RULES.maxFileBytes;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function quotaMessage(usedBytes: number): string {
  const remaining = STORAGE_RULES.maxUserBytes - usedBytes;
  if (remaining <= 0) {
    return `You have reached your storage quota of ${formatBytes(STORAGE_RULES.maxUserBytes)}. Delete some files to free space.`;
  }
  return `Storage used: ${formatBytes(usedBytes)} of ${formatBytes(STORAGE_RULES.maxUserBytes)}.`;
}
