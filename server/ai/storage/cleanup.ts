/**
 * Idempotent Cleanup
 *
 * Cleanup must be idempotent and retryable. Reminders persist independently
 * of conversation storage.
 */

import { isExpired, type StoredObject } from "./tempStorage";

export function findExpired(objects: StoredObject[], now = Date.now()): StoredObject[] {
  return objects.filter((o) => isExpired(o, now));
}

export function cleanupExpired(objects: StoredObject[], now = Date.now()): { removed: StoredObject[]; remaining: StoredObject[] } {
  const removed: StoredObject[] = [];
  const remaining: StoredObject[] = [];
  for (const o of objects) {
    if (isExpired(o, now)) removed.push(o);
    else remaining.push(o);
  }
  return { removed, remaining };
}