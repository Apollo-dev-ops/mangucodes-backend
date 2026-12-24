import { randomUUID } from "node:crypto";

import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  CLOUDFLARE_R2_FREE_TIER,
  bucketsAreSeparated,
  missingPrimaryVariables,
  primaryBucketConfig,
  recoveryBucketConfig,
  storageBudgets,
  type BucketConfig,
  type StorageBudgets,
} from "./config";
import { assertBucketIsOneOf, clientFor } from "./client";
import { StorageError } from "./errors";
import { usageStore } from "./usage";

/**
 * The primary application bucket.
 *
 * Every call names the bucket explicitly and the client refuses a bucket that
 * belongs to the other role. All limits are enforced here, on the server:
 * file size, per-member quota, global budget, monthly operation budget and
 * burst rate. The booking happens before the upload leaves the server, so two
 * uploads at the same moment cannot both pass the same remaining space.
 */

/** Keys the application may write. Anything else is refused. */
const MEMBER_PREFIXES = ["attachments/", "avatars/", "generated/"] as const;
const SYSTEM_PREFIXES = ["attachments/", "avatars/", "generated/", "private/library/"] as const;

export type StorageScope = "user" | "system";

export type PutOptions = {
  /** The member who owns the file. Omit for an administrator or system job. */
  ownerId?: number | null;
  /** "system" skips the per-member quota but still pays the global budget. */
  scope?: StorageScope;
};

export type PutResult = { key: string; url: string; bytes: number; scope: StorageScope };

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

/** The application has always stored keys with a short random suffix. */
function appendHashSuffix(relKey: string): string {
  const hash = randomUUID().replace(/-/g, "").slice(0, 8);
  const lastDot = relKey.lastIndexOf(".");
  if (lastDot === -1) return `${relKey}_${hash}`;
  return `${relKey.slice(0, lastDot)}_${hash}${relKey.slice(lastDot)}`;
}

function assertSafeKey(key: string, scope: StorageScope): void {
  if (!key || key.length > 400) throw new StorageError("invalid-key", "The storage key is not valid.");
  if (key.includes("..") || key.includes("\\") || key.includes("\0")) {
    throw new StorageError("invalid-key", "The storage key is not valid.");
  }
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._\-/ ]*$/.test(key)) {
    throw new StorageError("invalid-key", "The storage key is not valid.");
  }
  const allowed = scope === "system" ? SYSTEM_PREFIXES : MEMBER_PREFIXES;
  if (!allowed.some((prefix) => key.startsWith(prefix))) {
    throw new StorageError("invalid-key", "The storage key is outside the allowed folders.");
  }
}

function byteLength(data: Buffer | Uint8Array | string): number {
  if (typeof data === "string") return Buffer.byteLength(data, "utf8");
  return data.byteLength;
}

function isMedia(contentType: string): boolean {
  return contentType.startsWith("video/") || contentType.startsWith("audio/");
}

/** True when both bucket variables are present and the buckets differ. */
export function primaryStorageConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(primaryBucketConfig(env)) && bucketsAreSeparated(env);
}

function requirePrimary(env: NodeJS.ProcessEnv = process.env): BucketConfig {
  if (!bucketsAreSeparated(env)) {
    throw new StorageError(
      "bucket-mismatch",
      "File storage is not available: the application bucket and the recovery bucket have the same name.",
    );
  }
  const config = primaryBucketConfig(env);
  if (!config) {
    throw new StorageError(
      "not-configured",
      `File storage is not configured. Missing: ${missingPrimaryVariables(env).join(", ")}.`,
    );
  }
  return config;
}

function forbiddenBucketNames(config: BucketConfig, env: NodeJS.ProcessEnv): string[] {
  const recovery = recoveryBucketConfig(env);
  return recovery ? [recovery.bucket] : [];
}

function percent(used: number, limit: number): number {
  if (limit <= 0) return 100;
  return Math.min(100, Math.round((used / limit) * 100));
}

/** Count one blocked attempt and throw a cost-protection error. */
async function refuse(
  bucket: string,
  code: StorageError["code"],
  message: string,
  retryAfterMs = 0,
): Promise<never> {
  await usageStore().recordOperation(bucket, "blocked");
  throw new StorageError(code, message, retryAfterMs);
}

export type UploadLimits = {
  maxFileBytes: number;
  maxMediaBytes: number;
  globalBytesUsed: number;
  globalBytesLimit: number;
  userBytesUsed: number;
  userBytesLimit: number;
  percentUsed: number;
  uploadsRestricted: boolean;
};

/** What is left for one member right now. Used before a file is accepted. */
export async function uploadLimits(ownerId: number | null, config: BucketConfig): Promise<UploadLimits> {
  const budgets = storageBudgets();
  const store = usageStore();
  const globalBytesUsed = await store.usedBytes(config.bucket, "global");
  const userBytesUsed = ownerId ? await store.usedBytes(config.bucket, `user:${ownerId}`) : 0;
  const percentUsed = percent(globalBytesUsed, budgets.globalBytes);
  return {
    maxFileBytes: budgets.maxFileBytes,
    maxMediaBytes: budgets.maxMediaBytes,
    globalBytesUsed,
    globalBytesLimit: budgets.globalBytes,
    userBytesUsed,
    userBytesLimit: budgets.userBytes,
    percentUsed,
    uploadsRestricted: percentUsed >= budgets.blockPercent,
  };
}

/**
 * Store one application file in the primary bucket.
 *
 * Order of checks: configuration, key, size, monthly operation budget, global
 * space (reserving it), per-member quota (reserving it). Only then does the
 * upload start. A failed upload gives both reservations back.
 */
export async function putPrimaryObject(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
  options: PutOptions = {},
): Promise<PutResult> {
  const config = requirePrimary();
  const budgets: StorageBudgets = storageBudgets();
  const scope: StorageScope = options.scope ?? (options.ownerId ? "user" : "system");
  // A member upload must always name its owner. Without this, a caller that
  // forgets `ownerId` would be charged to the system scope and skip the
  // per-member quota.
  if (scope === "user" && !options.ownerId) {
    throw new StorageError("invalid-key", "A member upload must name its owner.");
  }
  const key = appendHashSuffix(normalizeKey(relKey));
  assertSafeKey(key, scope);
  assertBucketIsOneOf(config.bucket, config, forbiddenBucketNames(config, process.env));

  const bytes = byteLength(data);
  const limitBytes = isMedia(contentType) ? budgets.maxMediaBytes : budgets.maxFileBytes;
  if (bytes <= 0) throw new StorageError("file-too-large", "The file is empty.");
  if (bytes > limitBytes) {
    await refuse(
      config.bucket,
      "file-too-large",
      isMedia(contentType)
        ? `The video or audio file is larger than ${Math.round(budgets.maxMediaBytes / 1024 / 1024)} MB.`
        : `The file is larger than ${Math.round(budgets.maxFileBytes / 1024 / 1024)} MB.`,
    );
  }

  const store = usageStore();

  // Monthly operation budget. Class A covers writes and failed writes are not
  // cheaper, so the check happens before the request.
  const operations = await store.operations(config.bucket);
  if (operations.classA >= budgets.classABudget) {
    await refuse(
      config.bucket,
      "budget-exhausted",
      "The monthly upload budget is used up. New uploads start again next month.",
    );
  }

  const used = await store.usedBytes(config.bucket, "global");
  if (scope === "user" && percent(used, budgets.globalBytes) >= budgets.blockPercent) {
    await refuse(
      config.bucket,
      "budget-exhausted",
      "File storage is almost full. Member uploads are paused until space is freed.",
    );
  }

  const reservedGlobal = await store.reserveBytes({
    bucket: config.bucket,
    scope: "global",
    bytes,
    limit: budgets.globalBytes,
  });
  if (!reservedGlobal) {
    await refuse(
      config.bucket,
      "budget-exhausted",
      "File storage is full. Member uploads are paused until space is freed.",
    );
  }

  const ownerId = options.ownerId ?? null;
  if (scope === "user" && ownerId) {
    const reservedUser = await store.reserveBytes({
      bucket: config.bucket,
      scope: `user:${ownerId}`,
      bytes,
      limit: budgets.userBytes,
    });
    if (!reservedUser) {
      await store.releaseBytes({ bucket: config.bucket, scope: "global", bytes });
      await refuse(
        config.bucket,
        "quota-exceeded",
        `Your storage is full. The limit is ${Math.round(budgets.userBytes / 1024 / 1024)} MB per member.`,
      );
    }
  }

  try {
    await clientFor(config).send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: typeof data === "string" ? Buffer.from(data, "utf8") : data,
        ContentType: contentType,
        CacheControl: "private, max-age=300",
      }),
    );
  } catch (error) {
    await store.releaseBytes({ bucket: config.bucket, scope: "global", bytes });
    if (scope === "user" && ownerId) {
      await store.releaseBytes({ bucket: config.bucket, scope: `user:${ownerId}`, bytes });
    }
    await store.recordOperation(config.bucket, "upload");
    throw new StorageError(
      "upload-failed",
      `The file could not be stored: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}`,
    );
  }

  await store.recordOperation(config.bucket, "upload");
  return { key, url: `/manus-storage/${key}`, bytes, scope };
}

/** A short-lived download URL for one object in the primary bucket. */
export async function getPrimarySignedUrl(relKey: string): Promise<string> {
  const config = requirePrimary();
  const budgets = storageBudgets();
  const key = normalizeKey(relKey);
  assertSafeKey(key, key.startsWith("private/library/") ? "system" : "user");
  assertBucketIsOneOf(config.bucket, config, forbiddenBucketNames(config, process.env));

  const store = usageStore();
  const operations = await store.operations(config.bucket);
  if (operations.classB >= budgets.classBBudget) {
    await refuse(
      config.bucket,
      "budget-exhausted",
      "The monthly download budget is used up. Downloads start again next month.",
      Math.max(0, new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).getTime() - Date.now()),
    );
  }

  await store.recordOperation(config.bucket, "download");
  const command = new GetObjectCommand({ Bucket: config.bucket, Key: key });
  return getSignedUrl(clientFor(config), command, { expiresIn: budgets.signedUrlTtlSeconds });
}

/** Does this object exist in the primary bucket? */
export async function primaryObjectExists(relKey: string): Promise<boolean> {
  const config = requirePrimary();
  try {
    await clientFor(config).send(new HeadObjectCommand({ Bucket: config.bucket, Key: normalizeKey(relKey) }));
    await usageStore().recordOperation(config.bucket, "download");
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove one object and give its bytes back to the budgets.
 *
 * The size is read from the bucket, not from the caller. A caller-supplied
 * number is used only when the bucket answers without a length, so a wrong or
 * invented size can never create free space.
 */
export async function deletePrimaryObject(
  relKey: string,
  options: { bytes?: number | null; ownerId?: number | null } = {},
): Promise<void> {
  const config = requirePrimary();
  const key = normalizeKey(relKey);
  assertSafeKey(key, key.startsWith("private/library/") ? "system" : "user");
  assertBucketIsOneOf(config.bucket, config, forbiddenBucketNames(config, process.env));
  const budgets = storageBudgets();
  const store = usageStore();
  const operations = await store.operations(config.bucket);
  if (operations.classA >= budgets.classABudget) {
    await refuse(config.bucket, "budget-exhausted", "The monthly operation budget is used up.");
  }

  // Read the stored size first. A missing object answers with no size, and then
  // nothing is released.
  let storedBytes = 0;
  try {
    const head = await clientFor(config).send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    await store.recordOperation(config.bucket, "download");
    const length = Number(head.ContentLength ?? NaN);
    storedBytes = Number.isFinite(length) && length > 0 ? Math.floor(length) : (options.bytes ?? 0);
  } catch {
    storedBytes = 0;
  }

  try {
    await clientFor(config).send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
  } catch (error) {
    throw new StorageError(
      "upload-failed",
      `The file could not be removed: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}`,
    );
  }
  await store.recordOperation(config.bucket, "delete");
  if (storedBytes > 0) {
    await store.releaseBytes({ bucket: config.bucket, scope: "global", bytes: storedBytes });
    if (options.ownerId) {
      await store.releaseBytes({ bucket: config.bucket, scope: `user:${options.ownerId}`, bytes: storedBytes });
    }
  }
}

export type StorageRoleStatus = {
  configured: boolean;
  bucket: string | null;
  bytesUsed: number;
  bytesLimit: number;
  percentUsed: number;
  classAUsed: number;
  classABudget: number;
  classBUsed: number;
  classBBudget: number;
  uploads: number;
  downloads: number;
  deletes: number;
  multipart: number;
  blocked: number;
  role: "primary application files" | "encrypted recovery backups";
  note: string;
};

export type StorageStatus = {
  usageAvailable: boolean;
  primary: StorageRoleStatus;
  recovery: StorageRoleStatus;
  budgets: {
    globalBytes: number;
    userBytes: number;
    maxFileBytes: number;
    maxMediaBytes: number;
    classA: number;
    classB: number;
    warnPercent: number;
    blockPercent: number;
  };
  freeTier: typeof CLOUDFLARE_R2_FREE_TIER;
  remainingApplicationBytes: number;
  reservedBytes: number;
  warning: boolean;
  uploadsRestricted: boolean;
  restrictionReason: string | null;
  estimates: { application: string; cloudflareAccount: string };
};

function emptyRole(role: StorageRoleStatus["role"], bucket: string | null): StorageRoleStatus {
  return {
    configured: false,
    bucket,
    bytesUsed: 0,
    bytesLimit: 0,
    percentUsed: 0,
    classAUsed: 0,
    classABudget: 0,
    classBUsed: 0,
    classBBudget: 0,
    uploads: 0,
    downloads: 0,
    deletes: 0,
    multipart: 0,
    blocked: 0,
    role,
    note: "Not configured.",
  };
}

/**
 * Admin view. It never throws for a missing key or an unavailable counter; it
 * reports what it knows instead. It never returns a credential.
 */
export async function storageStatus(env: NodeJS.ProcessEnv = process.env): Promise<StorageStatus> {
  const budgets = storageBudgets(env);
  const primaryConfig = primaryBucketConfig(env);
  const recoveryConfig = recoveryBucketConfig(env);
  const separated = bucketsAreSeparated(env);
  const store = usageStore();

  const primary = emptyRole("primary application files", primaryConfig?.bucket ?? null);
  const recovery = emptyRole("encrypted recovery backups", recoveryConfig?.bucket ?? null);
  let usageAvailable = true;
  let restrictionReason: string | null = null;

  if (primaryConfig && !separated) {
    primary.note = "The application bucket and the recovery bucket have the same name. Storage is refused.";
    restrictionReason = "Bucket names are not separated.";
  } else if (primaryConfig) {
    primary.configured = true;
    primary.bytesLimit = budgets.globalBytes;
    primary.classABudget = budgets.classABudget;
    primary.classBBudget = budgets.classBBudget;
    primary.note = "Application files only. Never used for backups.";
    try {
      primary.bytesUsed = await store.usedBytes(primaryConfig.bucket, "global");
      const operations = await store.operations(primaryConfig.bucket);
      primary.classAUsed = operations.classA;
      primary.classBUsed = operations.classB;
      primary.uploads = operations.uploads;
      primary.downloads = operations.downloads;
      primary.deletes = operations.deletes;
      primary.multipart = operations.multipart;
      primary.blocked = operations.blocked;
    } catch {
      usageAvailable = false;
      primary.note = "Usage counters are unavailable. Uploads fail closed until they return.";
    }
  } else {
    primary.note = `Not configured. Missing: ${missingPrimaryVariables(env).join(", ")}.`;
  }

  if (recoveryConfig) {
    recovery.configured = true;
    recovery.bytesLimit = budgets.recoveryBytes;
    recovery.classABudget = budgets.recoveryClassABudget;
    recovery.classBBudget = budgets.recoveryClassBBudget;
    recovery.note = "Encrypted backups only. Application uploads are refused here.";
    if (usageAvailable) {
      try {
        recovery.bytesUsed = await store.usedBytes(recoveryConfig.bucket, "global");
        const operations = await store.operations(recoveryConfig.bucket);
        recovery.classAUsed = operations.classA;
        recovery.classBUsed = operations.classB;
        recovery.uploads = operations.uploads;
        recovery.downloads = operations.downloads;
        recovery.deletes = operations.deletes;
        recovery.multipart = operations.multipart;
        recovery.blocked = operations.blocked;
      } catch {
        usageAvailable = false;
      }
    }
  } else {
    recovery.note = "Not configured in this service.";
  }

  primary.percentUsed = percent(primary.bytesUsed, primary.bytesLimit);
  recovery.percentUsed = percent(recovery.bytesUsed, recovery.bytesLimit);

  const warning = primary.percentUsed >= budgets.warnPercent
    || recovery.percentUsed >= budgets.warnPercent
    || (primary.classABudget > 0 && percent(primary.classAUsed, primary.classABudget) >= budgets.warnPercent)
    || (primary.classBBudget > 0 && percent(primary.classBUsed, primary.classBBudget) >= budgets.warnPercent);
  const uploadsRestricted = primary.configured && (primary.percentUsed >= budgets.blockPercent || !usageAvailable);
  if (!restrictionReason && uploadsRestricted) {
    restrictionReason = usageAvailable
      ? "Storage used is at or above the block threshold. Member uploads are paused."
      : "Usage counters are unavailable. Uploads fail closed.";
  }

  return {
    usageAvailable,
    primary,
    recovery,
    budgets: {
      globalBytes: budgets.globalBytes,
      userBytes: budgets.userBytes,
      maxFileBytes: budgets.maxFileBytes,
      maxMediaBytes: budgets.maxMediaBytes,
      classA: budgets.classABudget,
      classB: budgets.classBBudget,
      warnPercent: budgets.warnPercent,
      blockPercent: budgets.blockPercent,
    },
    freeTier: CLOUDFLARE_R2_FREE_TIER,
    remainingApplicationBytes: Math.max(0, budgets.globalBytes - primary.bytesUsed),
    reservedBytes: Math.max(
      0,
      CLOUDFLARE_R2_FREE_TIER.storageBytes - budgets.globalBytes - budgets.recoveryBytes,
    ),
    warning,
    uploadsRestricted,
    restrictionReason,
    estimates: {
      application: "Counted by this application. These bytes and requests are an estimate, not a Cloudflare invoice.",
      cloudflareAccount: "Cloudflare's dashboard is authoritative. This application does not read account-level usage.",
    },
  };
}
