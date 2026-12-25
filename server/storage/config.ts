/**
 * Two independent Cloudflare R2 buckets.
 *
 * 1. Primary application bucket - every normal app file: attachments, avatars,
 *    community and chat files, learning resource PDFs. Variables end in "2".
 * 2. Recovery bucket - encrypted database backups only. Its variables have no
 *    suffix and its credentials are never used for application files.
 *
 * Both buckets live in the same Cloudflare account, so they share one free
 * allowance: 10 GB-month of storage, 1 million Class A operations and 10
 * million Class B operations per month. The budgets below stay under those
 * numbers and leave a reserve that only recovery work may use.
 *
 * No value in this module is returned to the frontend.
 */

export type BucketRole = "primary" | "recovery";

export type BucketConfig = {
  role: BucketRole;
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export type StorageBudgets = {
  /** Total bytes the application may store in the primary bucket. */
  globalBytes: number;
  /** Bytes one member may store in the primary bucket. */
  userBytes: number;
  /** Largest single non-media file. */
  maxFileBytes: number;
  /** Largest single video or audio file. */
  maxMediaBytes: number;
  /** Class A (write, change, list) requests the application may use per month. */
  classABudget: number;
  /** Class B (read) requests the application may use per month. */
  classBBudget: number;
  /** Percent of a budget that raises a warning. */
  warnPercent: number;
  /** Percent of the global byte budget that blocks member uploads. */
  blockPercent: number;
  /** Bytes the recovery bucket may hold before recovery writes stop. */
  recoveryBytes: number;
  /** Class A requests recovery work may use per month. */
  recoveryClassABudget: number;
  /** Class B requests recovery work may use per month. */
  recoveryClassBBudget: number;
  /** Signed URL lifetime in seconds. */
  signedUrlTtlSeconds: number;
};

/** Values published by Cloudflare for the R2 free allowance. */
export const CLOUDFLARE_R2_FREE_TIER = {
  storageBytes: 10 * 1024 ** 3,
  classARequests: 1_000_000,
  classBRequests: 10_000_000,
  egress: "free",
} as const;

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

function text(name: string, env: NodeJS.ProcessEnv): string {
  return (env[name] ?? "").trim();
}

function count(name: string, fallback: number, env: NodeJS.ProcessEnv): number {
  const raw = text(name, env);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

function endpointFor(accountId: string, override: string): string | null {
  if (override) return override.replace(/\/+$/, "");
  if (!accountId) return null;
  return `https://${accountId}.r2.cloudflarestorage.com`;
}

/**
 * The primary bucket. The account id is shared by both buckets, so the
 * account-level variables may be the only ones set; the token, secret and
 * bucket name must come from the "2" variables.
 */
export function primaryBucketConfig(env: NodeJS.ProcessEnv = process.env): BucketConfig | null {
  const accessKeyId = text("R2_ACCESS_KEY_ID2", env);
  const secretAccessKey = text("R2_SECRET_ACCESS_KEY2", env);
  const bucket = text("R2_BUCKET2", env);
  const accountId = text("R2_ACCOUNT_ID2", env) || text("R2_ACCOUNT_ID", env);
  const endpoint = endpointFor(accountId, text("R2_ENDPOINT2", env));
  if (!accessKeyId || !secretAccessKey || !bucket || !endpoint) return null;
  return { role: "primary", bucket, endpoint, accessKeyId, secretAccessKey };
}

/** The recovery bucket. Unchanged by this integration. */
export function recoveryBucketConfig(env: NodeJS.ProcessEnv = process.env): BucketConfig | null {
  const accessKeyId = text("R2_ACCESS_KEY_ID", env);
  const secretAccessKey = text("R2_SECRET_ACCESS_KEY", env);
  const bucket = text("R2_BUCKET", env);
  const accountId = text("R2_ACCOUNT_ID", env);
  const endpoint = endpointFor(accountId, text("R2_ENDPOINT", env));
  if (!accessKeyId || !secretAccessKey || !bucket || !endpoint) return null;
  return { role: "recovery", bucket, endpoint, accessKeyId, secretAccessKey };
}

/** Configured bucket names only. Safe to show in an admin screen. */
export function bucketNames(env: NodeJS.ProcessEnv = process.env) {
  return {
    primary: text("R2_BUCKET2", env) || null,
    recovery: text("R2_BUCKET", env) || null,
  };
}

/**
 * The two buckets must be different. If the same name is configured for both,
 * the application refuses to store files: one typo must never send application
 * uploads into the encrypted backup bucket.
 */
export function bucketsAreSeparated(env: NodeJS.ProcessEnv = process.env): boolean {
  const names = bucketNames(env);
  if (!names.primary || !names.recovery) return true;
  return names.primary !== names.recovery;
}

export function storageBudgets(env: NodeJS.ProcessEnv = process.env): StorageBudgets {
  return {
    globalBytes: count("STORAGE_GLOBAL_BUDGET_BYTES", 6 * GIB, env),
    userBytes: count("STORAGE_USER_QUOTA_BYTES", 100 * MIB, env),
    maxFileBytes: count("STORAGE_MAX_FILE_BYTES", 20 * MIB, env),
    maxMediaBytes: count("STORAGE_MAX_MEDIA_BYTES", 30 * MIB, env),
    classABudget: count("STORAGE_CLASS_A_BUDGET", 800_000, env),
    classBBudget: count("STORAGE_CLASS_B_BUDGET", 8_000_000, env),
    warnPercent: Math.min(100, count("STORAGE_WARN_PERCENT", 80, env)),
    blockPercent: Math.min(100, count("STORAGE_BLOCK_PERCENT", 95, env)),
    recoveryBytes: count("STORAGE_RECOVERY_BUDGET_BYTES", 2 * GIB, env),
    recoveryClassABudget: count("STORAGE_RECOVERY_CLASS_A_BUDGET", 100_000, env),
    recoveryClassBBudget: count("STORAGE_RECOVERY_CLASS_B_BUDGET", 500_000, env),
    signedUrlTtlSeconds: count("STORAGE_SIGNED_URL_TTL_SECONDS", 300, env),
  };
}

/** Names an administrator must set to turn the primary bucket on. */
export function missingPrimaryVariables(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = [];
  if (!text("R2_ACCESS_KEY_ID2", env)) missing.push("R2_ACCESS_KEY_ID2");
  if (!text("R2_SECRET_ACCESS_KEY2", env)) missing.push("R2_SECRET_ACCESS_KEY2");
  if (!text("R2_BUCKET2", env)) missing.push("R2_BUCKET2");
  if (!text("R2_ACCOUNT_ID2", env) && !text("R2_ACCOUNT_ID", env) && !text("R2_ENDPOINT2", env)) {
    missing.push("R2_ACCOUNT_ID2 or R2_ACCOUNT_ID");
  }
  return missing;
}

/** Names an administrator must set to turn the recovery bucket on. */
export function missingRecoveryVariables(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = [];
  if (!text("R2_ACCESS_KEY_ID", env)) missing.push("R2_ACCESS_KEY_ID");
  if (!text("R2_SECRET_ACCESS_KEY", env)) missing.push("R2_SECRET_ACCESS_KEY");
  if (!text("R2_BUCKET", env)) missing.push("R2_BUCKET");
  if (!text("R2_ACCOUNT_ID", env) && !text("R2_ENDPOINT", env)) missing.push("R2_ACCOUNT_ID");
  return missing;
}
