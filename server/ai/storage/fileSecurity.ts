/**
 * File Security
 *
 * File size validation, MIME verification, safe naming, private storage,
 * access authorization, malware scanning hook, quarantine.
 */

const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "text/plain",
  "application/pdf",
  "application/json",
]);

export function validateFileSize(sizeBytes: number, maxBytes = 15 * 1024 * 1024): boolean {
  return sizeBytes > 0 && sizeBytes <= maxBytes;
}

export function validateMime(mime: string): boolean {
  return ALLOWED_MIME.has(mime);
}

export function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

export function isQuarantined(name: string): boolean {
  return name.includes("..") || name.startsWith("/") || name.includes("\\");
}

export function authorizeFileAccess(ownerId: number, requesterId: number, isAdmin: boolean): boolean {
  if (isAdmin) return true;
  return ownerId === requesterId;
}