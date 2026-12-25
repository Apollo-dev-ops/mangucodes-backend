/**
 * Verify both R2 buckets with their own credentials, before production traffic.
 *
 * It writes one small probe object to the primary bucket, reads it back through
 * a signed URL, then deletes it. It then checks that the recovery bucket is
 * reachable. It never prints a credential and never touches a backup object.
 *
 * Run: npx -y pnpm@9.12.0 tsx scripts/verify-storage-buckets.ts
 * The migration `0017_storage_cost_protection.sql` must be applied first.
 */
import "dotenv/config";

import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  bucketsAreSeparated,
  bucketNames,
  primaryBucketConfig,
  recoveryBucketConfig,
  storageBudgets,
} from "../server/storage/config";
import { assertBucketIsOneOf, clientFor } from "../server/storage/client";
import { deletePrimaryObject, putPrimaryObject, primaryStorageConfigured } from "../server/storage/primary";
import { verifyRecoveryBucket } from "../server/storage/recovery";

const results: { name: string; ok: boolean; detail: string }[] = [];

function record(name: string, ok: boolean, detail: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${detail}`);
}

async function main() {
  const names = bucketNames();
  console.log(`Buckets: primary=${names.primary ?? "unset"}, recovery=${names.recovery ?? "unset"}`);
  record("bucket separation", bucketsAreSeparated(), bucketsAreSeparated() ? "the two names differ" : "the two names are the same or one is missing");
  record("primary configured", primaryStorageConfigured(), primaryStorageConfigured() ? "all primary variables are present" : "a primary variable is missing");
  record("recovery configured", Boolean(recoveryBucketConfig()), recoveryBucketConfig() ? "all recovery variables are present" : "a recovery variable is missing");

  const primary = primaryBucketConfig();
  let probeKey: string | null = null;
  let probeBytes = 0;
  if (primary) {
    const recovery = recoveryBucketConfig();
    assertBucketIsOneOf(primary.bucket, primary, recovery ? [recovery.bucket] : []);
    try {
      const stored = await putPrimaryObject(
        `generated/verify-${Date.now()}.txt`,
        Buffer.from(`ManguCodes storage probe ${new Date().toISOString()}\n`, "utf8"),
        "text/plain",
        { scope: "system" },
      );
      probeKey = stored.key;
      probeBytes = stored.bytes;
      record("primary upload", true, `stored ${stored.bytes} bytes with a key suffix`);

      const url = await getSignedUrl(
        clientFor(primary),
        new GetObjectCommand({ Bucket: primary.bucket, Key: stored.key }),
        { expiresIn: storageBudgets().signedUrlTtlSeconds },
      );
      const response = await fetch(url);
      record("primary signed read", response.ok, `signed GET answered ${response.status}`);
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      record("primary round trip", false, error instanceof Error ? error.message.slice(0, 160) : "unknown error");
    }
    try {
      if (probeKey) {
        await deletePrimaryObject(probeKey, { bytes: probeBytes });
        record("primary delete", true, "probe object removed and its bytes released");
        probeKey = null;
      }
    } catch (error) {
      record("primary delete", false, error instanceof Error ? error.message.slice(0, 160) : "unknown error");
    }
    // A failed step must not leave a probe behind.
    if (probeKey) {
      await clientFor(primary)
        .send(new DeleteObjectCommand({ Bucket: primary.bucket, Key: probeKey }))
        .then(() => record("probe cleanup", true, "leftover probe removed"))
        .catch(() => record("probe cleanup", false, "a probe may remain in the bucket"));
    }
  }

  const recovery = await verifyRecoveryBucket();
  record("recovery reachable", recovery.ok, recovery.detail);

  const failed = results.filter((row) => !row.ok);
  console.log(`\nRESULT: ${failed.length ? "FAIL" : "PASS"} (${results.length - failed.length}/${results.length} checks)`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error("Storage verification could not run:", error instanceof Error ? error.message.slice(0, 160) : "unknown error");
  process.exit(1);
});
