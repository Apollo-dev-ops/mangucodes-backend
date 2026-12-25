import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  bucketsAreSeparated,
  missingRecoveryVariables,
  primaryBucketConfig,
  recoveryBucketConfig,
  storageBudgets,
  type BucketConfig,
} from "./config";
import { assertBucketIsOneOf, clientFor } from "./client";
import { StorageError } from "./errors";
import { usageStore } from "./usage";

/**
 * The recovery bucket adapter. It is deliberately separate from the primary
 * adapter: its own credentials, its own bucket, its own counters and its own
 * budget. Application uploads never reach this code, and a primary storage
 * block never stops a backup.
 *
 * The nightly backup workflow runs outside this service (GitHub Actions with
 * the Python scripts), so it is not limited by these counters. This adapter
 * covers deliberate recovery work started from the application, such as a
 * restore drill or an object check.
 */
const DEFAULT_ALLOWED_PREFIXES = ["daily/", "weekly/", "monthly/", "probes/", "mirror/", "manifests/"];

function allowedPrefixes(env: NodeJS.ProcessEnv): string[] {
  const raw = (env.RECOVERY_KEY_PREFIXES ?? "").trim();
  if (!raw) return DEFAULT_ALLOWED_PREFIXES;
  return raw.split(",").map((value) => value.trim()).filter(Boolean);
}

function assertRecoveryKey(key: string, env: NodeJS.ProcessEnv): string {
  const clean = key.replace(/^\/+/, "");
  if (!clean || clean.includes("..") || clean.includes("\\") || clean.length > 400) {
    throw new StorageError("invalid-key", "The recovery key is not valid.");
  }
  if (!allowedPrefixes(env).some((prefix) => clean.startsWith(prefix))) {
    throw new StorageError(
      "invalid-key",
      `The recovery key must start with one of: ${allowedPrefixes(env).join(", ")}.`,
    );
  }
  return clean;
}

export function recoveryStorageConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(recoveryBucketConfig(env)) && bucketsAreSeparated(env);
}

function requireRecovery(env: NodeJS.ProcessEnv = process.env): BucketConfig {
  if (!bucketsAreSeparated(env)) {
    throw new StorageError(
      "bucket-mismatch",
      "Recovery storage is refused: the application bucket and the recovery bucket have the same name.",
    );
  }
  const config = recoveryBucketConfig(env);
  if (!config) {
    throw new StorageError(
      "not-configured",
      `Recovery storage is not configured here. Missing: ${missingRecoveryVariables(env).join(", ")}.`,
    );
  }
  return config;
}

function forbiddenBuckets(env: NodeJS.ProcessEnv): string[] {
  const primary = primaryBucketConfig(env);
  return primary ? [primary.bucket] : [];
}

/** Recovery work has its own operation budget, so an app flood cannot eat it. */
async function requireRecoveryBudget(config: BucketConfig, kind: "classA" | "classB"): Promise<void> {
  const budgets = storageBudgets();
  const operations = await usageStore().operations(config.bucket);
  const used = kind === "classA" ? operations.classA : operations.classB;
  const limit = kind === "classA" ? budgets.recoveryClassABudget : budgets.recoveryClassBBudget;
  if (used >= limit) {
    await usageStore().recordOperation(config.bucket, "blocked");
    throw new StorageError(
      "budget-exhausted",
      `The monthly recovery ${kind === "classA" ? "write" : "read"} budget is used up. Backups were not attempted.`,
    );
  }
}

/** Store one recovery object. System keys only, and never the primary bucket. */
export async function putRecoveryObject(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
): Promise<{ key: string; bytes: number }> {
  const config = requireRecovery();
  const key = assertRecoveryKey(relKey, process.env);
  assertBucketIsOneOf(config.bucket, config, forbiddenBuckets(process.env));
  await requireRecoveryBudget(config, "classA");

  const bytes = typeof data === "string" ? Buffer.byteLength(data, "utf8") : data.byteLength;
  const budgets = storageBudgets();
  const store = usageStore();
  const reserved = await store.reserveBytes({
    bucket: config.bucket,
    scope: "global",
    bytes,
    limit: budgets.recoveryBytes,
  });
  if (!reserved) {
    await store.recordOperation(config.bucket, "blocked");
    throw new StorageError("budget-exhausted", "The recovery storage budget is full. The upload was refused.");
  }

  try {
    await clientFor(config).send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: typeof data === "string" ? Buffer.from(data, "utf8") : data,
        ContentType: contentType,
      }),
    );
  } catch (error) {
    await store.releaseBytes({ bucket: config.bucket, scope: "global", bytes });
    await store.recordOperation(config.bucket, "upload");
    throw new StorageError(
      "upload-failed",
      `The recovery object could not be stored: ${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}`,
    );
  }
  await store.recordOperation(config.bucket, "upload");
  return { key, bytes };
}

/** A short-lived URL for one recovery object. */
export async function recoverySignedUrl(relKey: string): Promise<string> {
  const config = requireRecovery();
  const key = assertRecoveryKey(relKey, process.env);
  assertBucketIsOneOf(config.bucket, config, forbiddenBuckets(process.env));
  await requireRecoveryBudget(config, "classB");
  await usageStore().recordOperation(config.bucket, "download");
  const command = new GetObjectCommand({ Bucket: config.bucket, Key: key });
  return getSignedUrl(clientFor(config), command, { expiresIn: storageBudgets().signedUrlTtlSeconds });
}

/** Remove one recovery object. Only the recovery budget is charged. */
export async function deleteRecoveryObject(relKey: string, bytes = 0): Promise<void> {
  const config = requireRecovery();
  const key = assertRecoveryKey(relKey, process.env);
  assertBucketIsOneOf(config.bucket, config, forbiddenBuckets(process.env));
  await requireRecoveryBudget(config, "classA");
  await clientFor(config).send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
  await usageStore().recordOperation(config.bucket, "delete");
  if (bytes > 0) {
    await usageStore().releaseBytes({ bucket: config.bucket, scope: "global", bytes });
  }
}

/**
 * Prove the recovery bucket is reachable with its own credentials. This is a
 * deliberate check with a cost, so it runs only when an administrator asks.
 */
export async function verifyRecoveryBucket(): Promise<{ ok: boolean; bucket: string | null; detail: string }> {
  const config = recoveryBucketConfig();
  if (!config) {
    return { ok: false, bucket: null, detail: `Not configured. Missing: ${missingRecoveryVariables().join(", ")}.` };
  }
  if (!bucketsAreSeparated()) {
    return { ok: false, bucket: config.bucket, detail: "The bucket names are not separated." };
  }
  try {
    await clientFor(config).send(new HeadBucketCommand({ Bucket: config.bucket }));
    await usageStore().recordOperation(config.bucket, "download");
    return { ok: true, bucket: config.bucket, detail: "The recovery bucket answered with its own credentials." };
  } catch (error) {
    return {
      ok: false,
      bucket: config.bucket,
      detail: `The recovery bucket did not answer: ${error instanceof Error ? error.message.slice(0, 160) : "unknown error"}`,
    };
  }
}
