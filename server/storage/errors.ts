/**
 * Storage errors carry a stable code so the API layer can answer with one clear
 * message. A cost-protection block is never reported as a network failure: the
 * caller must know that the file was refused on purpose.
 */
export type StorageErrorCode =
  | "not-configured"
  | "invalid-key"
  | "file-too-large"
  | "quota-exceeded"
  | "budget-exhausted"
  | "rate-limited"
  | "usage-unavailable"
  | "bucket-mismatch"
  | "recovery-protected"
  | "upload-failed";

export class StorageError extends Error {
  readonly code: StorageErrorCode;
  readonly retryAfterMs: number;

  constructor(code: StorageErrorCode, message: string, retryAfterMs = 0) {
    super(message);
    this.name = "StorageError";
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export function isStorageError(error: unknown): error is StorageError {
  return error instanceof StorageError;
}
