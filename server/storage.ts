// Application file storage.
//
// Files go to the primary Cloudflare R2 bucket (variables ending in "2").
// The encrypted backup bucket is a separate store with its own adapter
// (`server/storage/recovery.ts`) and is never used for application files.
//
// The function names and the returned `/manus-storage/{key}` paths are kept
// from the previous provider so the app and the existing API calls do not
// change.

import {
  getPrimarySignedUrl,
  primaryStorageConfigured,
  putPrimaryObject,
  type PutOptions,
} from "./storage/primary";

/** True when the application bucket is configured and separated. */
export function storageConfigured(): boolean {
  return primaryStorageConfigured();
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
  options: PutOptions = {},
): Promise<{ key: string; url: string }> {
  const stored = await putPrimaryObject(relKey, data, contentType, options);
  return { key: stored.key, url: stored.url };
}

export async function storageGet(relKey: string): Promise<{ key: string; url: string }> {
  const key = relKey.replace(/^\/+/, "");
  return { key, url: `/manus-storage/${key}` };
}

/** A short-lived signed URL for one application object. */
export async function storageGetSignedUrl(relKey: string): Promise<string> {
  return getPrimarySignedUrl(relKey);
}

/* ------------------------------------------- primary bucket, full surface */

export {
  primaryStorageConfigured,
  putPrimaryObject,
  getPrimarySignedUrl,
  primaryObjectExists,
  deletePrimaryObject,
  storageStatus,
  uploadLimits,
  type PutOptions,
  type PutResult,
  type StorageStatus,
  type StorageRoleStatus,
  type UploadLimits,
} from "./storage/primary";

/* ------------------------------------------ recovery bucket, its own adapter */

export {
  recoveryStorageConfigured,
  putRecoveryObject,
  recoverySignedUrl,
  deleteRecoveryObject,
  verifyRecoveryBucket,
} from "./storage/recovery";

/* ------------------------------------------------- cost protection helpers */

export {
  checkUploadRate,
  checkDownloadRate,
  checkProxyRate,
  UPLOAD_RATE,
  DOWNLOAD_RATE,
  PROXY_RATE,
} from "./storage/guards";
export { StorageError, isStorageError, type StorageErrorCode } from "./storage/errors";
export {
  storageBudgets,
  primaryBucketConfig,
  recoveryBucketConfig,
  bucketNames,
  bucketsAreSeparated,
  missingPrimaryVariables,
  CLOUDFLARE_R2_FREE_TIER,
  type StorageBudgets,
} from "./storage/config";
