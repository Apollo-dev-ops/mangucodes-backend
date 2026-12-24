import { S3Client } from "@aws-sdk/client-s3";

import type { BucketConfig } from "./config";
import { StorageError } from "./errors";

/**
 * One S3 client per bucket. Cloudflare R2 speaks the S3 API, so the AWS SDK is
 * the client. The bucket name is fixed in the client's config and is passed
 * again on every command; no caller can choose a bucket.
 */
type ClientFactory = (config: BucketConfig) => S3Client;

const defaultFactory: ClientFactory = (config) =>
  new S3Client({
    region: "auto",
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    // R2 does not need the flexible checksum headers, and they make presigned
    // URLs longer than needed. Ask for them only when an operation requires it.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 3,
  });

let factory: ClientFactory = defaultFactory;
const cache = new Map<string, S3Client>();

function cacheKey(config: BucketConfig): string {
  return `${config.role}|${config.endpoint}|${config.bucket}|${config.accessKeyId.slice(-6)}`;
}

/** The client for a bucket config, created once per process. */
export function clientFor(config: BucketConfig): S3Client {
  const key = cacheKey(config);
  const existing = cache.get(key);
  if (existing) return existing;
  const created = factory(config);
  cache.set(key, created);
  return created;
}

/**
 * A defence in depth check: the bucket on the command must be the bucket of the
 * config that created the client, and it must not be the other role's bucket.
 */
export function assertBucketIsOneOf(
  actual: string,
  config: BucketConfig,
  forbidden: string[],
): void {
  if (actual !== config.bucket) {
    throw new StorageError("bucket-mismatch", "The storage bucket does not match the configured bucket.");
  }
  if (forbidden.some((name) => name && name === actual)) {
    throw new StorageError(
      "recovery-protected",
      "The recovery bucket is reserved for backups. Application files are not allowed there.",
    );
  }
}

/** Test hook: replace the S3 client factory. */
export function setClientFactoryForTests(next: ClientFactory | null): void {
  factory = next ?? defaultFactory;
  for (const client of cache.values()) client.destroy();
  cache.clear();
}

/** Test hook: drop cached clients. */
export function clearClientCacheForTests(): void {
  for (const client of cache.values()) client.destroy();
  cache.clear();
}
