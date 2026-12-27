import type { S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resetLocalLimits } from "../server/_core/rateLimit";
import { getDb } from "../server/db";
import { sql } from "drizzle-orm";
import { setClientFactoryForTests } from "../server/storage/client";
import { storageBudgets } from "../server/storage/config";
import { StorageError } from "../server/storage/errors";
import { PROXY_RATE, checkProxyRate, checkUploadRate } from "../server/storage/guards";
import {
  deletePrimaryObject,
  getPrimarySignedUrl,
  primaryStorageConfigured,
  putPrimaryObject,
  storageStatus,
} from "../server/storage/primary";
import { putRecoveryObject, recoverySignedUrl, verifyRecoveryBucket } from "../server/storage/recovery";
import {
  ZERO_OPERATIONS,
  setUsageStoreForTests,
  type OperationCounts,
  type OperationKind,
  type StorageUsageStore,
} from "../server/storage/usage";

/* ---------------------------------------------------------------- fixtures */

class MemoryStore implements StorageUsageStore {
  bytes = new Map<string, number>();
  ops = new Map<string, OperationCounts>();

  private byteKey(bucket: string, scope: string) {
    return `${bucket}|${scope}`;
  }

  async reserveBytes({ bucket, scope, bytes, limit }: { bucket: string; scope: string; bytes: number; limit: number }) {
    const key = this.byteKey(bucket, scope);
    const current = this.bytes.get(key) ?? 0;
    if (bytes > limit || current + bytes > limit) return false;
    this.bytes.set(key, current + bytes);
    return true;
  }

  async releaseBytes({ bucket, scope, bytes }: { bucket: string; scope: string; bytes: number }) {
    const key = this.byteKey(bucket, scope);
    this.bytes.set(key, Math.max(0, (this.bytes.get(key) ?? 0) - bytes));
  }

  async usedBytes(bucket: string, scope: string) {
    return this.bytes.get(this.byteKey(bucket, scope)) ?? 0;
  }

  async recordOperation(bucket: string, kind: OperationKind) {
    const current = this.ops.get(bucket) ?? { ...ZERO_OPERATIONS };
    if (kind === "upload") {
      current.uploads += 1;
      current.classA += 1;
    }
    if (kind === "download") {
      current.downloads += 1;
      current.classB += 1;
    }
    if (kind === "delete") {
      current.deletes += 1;
      current.classA += 1;
    }
    if (kind === "multipart") {
      current.multipart += 1;
      current.classA += 1;
    }
    if (kind === "blocked") current.blocked += 1;
    this.ops.set(bucket, current);
  }

  async operations(bucket: string) {
    return { ...(this.ops.get(bucket) ?? ZERO_OPERATIONS) };
  }
}

const ENV_KEYS = [
  "R2_ACCOUNT_ID",
  "R2_ACCOUNT_ID2",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET",
  "R2_ACCESS_KEY_ID2",
  "R2_SECRET_ACCESS_KEY2",
  "R2_BUCKET2",
  "R2_ENDPOINT2",
  "STORAGE_GLOBAL_BUDGET_BYTES",
  "STORAGE_USER_QUOTA_BYTES",
  "STORAGE_MAX_FILE_BYTES",
  "STORAGE_MAX_MEDIA_BYTES",
  "STORAGE_CLASS_A_BUDGET",
  "STORAGE_CLASS_B_BUDGET",
  "STORAGE_WARN_PERCENT",
  "STORAGE_BLOCK_PERCENT",
  "STORAGE_RECOVERY_BUDGET_BYTES",
  "STORAGE_RECOVERY_CLASS_A_BUDGET",
  "STORAGE_RECOVERY_CLASS_B_BUDGET",
  "STORAGE_SIGNED_URL_TTL_SECONDS",
] as const;

type Sent = { bucket: string; key: string; type: string };

function fakeClient(
  sent: Sent[],
  failOn: "PutObjectCommand" | "DeleteObjectCommand" | null = null,
  headLength?: number,
): S3Client {
  return {
    send: async (command: unknown) => {
      const typed = command as { constructor: { name: string }; input: { Bucket: string; Key: string } };
      sent.push({ bucket: typed.input.Bucket, key: typed.input.Key, type: typed.constructor.name });
      if (failOn && typed.constructor.name === failOn) throw new Error("network down");
      if (typed.constructor.name === "HeadObjectCommand") {
        if (headLength === undefined) throw new Error("not found");
        return { ContentLength: headLength };
      }
      return {};
    },
    destroy: () => undefined,
  } as unknown as S3Client;
}

let store: MemoryStore;
let sent: Sent[];

beforeEach(async () => {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.R2_ACCOUNT_ID = "test-account";
  process.env.R2_ACCESS_KEY_ID2 = "primary-key";
  process.env.R2_SECRET_ACCESS_KEY2 = "primary-secret";
  process.env.R2_BUCKET2 = "mangucodes-app-files";
  process.env.R2_ACCESS_KEY_ID = "recovery-key";
  process.env.R2_SECRET_ACCESS_KEY = "recovery-secret";
  process.env.R2_BUCKET = "mangucodes-recovery-eu";
  store = new MemoryStore();
  sent = [];
  setUsageStoreForTests(store);
  setClientFactoryForTests(() => fakeClient(sent));
  resetLocalLimits();
  const db = await getDb();
  if (db) await (db as { execute: (q: unknown) => Promise<unknown> }).execute(sql`delete from rate_limit_counters`);
});

afterEach(() => {
  setUsageStoreForTests(null);
  setClientFactoryForTests(null);
  resetLocalLimits();
  for (const key of ENV_KEYS) delete process.env[key];
});

function file(name = "note.txt", bytes = 100) {
  return {
    key: `attachments/1/${name}`,
    data: Buffer.alloc(bytes, 1),
    contentType: "text/plain",
  };
}

/* ------------------------------------------------------------------- tests */

describe("primary bucket integration", () => {
  it("stores a member file in the primary bucket only", async () => {
    const item = file();
    const result = await putPrimaryObject(item.key, item.data, item.contentType, { ownerId: 1 });
    expect(result.url).toMatch(/^\/manus-storage\/attachments\/1\//);
    expect(sent).toHaveLength(1);
    expect(sent[0].bucket).toBe("mangucodes-app-files");
    expect(sent[0].type).toBe("PutObjectCommand");
    expect(sent.some((call) => call.bucket === "mangucodes-recovery-eu")).toBe(false);
  });

  it("hands out a signed URL for the primary bucket", async () => {
    setClientFactoryForTests(null);
    const url = await getPrimarySignedUrl("attachments/1/photo.png");
    expect(url).toContain("mangucodes-app-files");
    expect(url).not.toContain("mangucodes-recovery-eu");
    expect(url).toContain("X-Amz-Signature=");
    expect(store.ops.get("mangucodes-app-files")?.downloads).toBe(1);
  });

  it("deletes an object and gives its bytes back", async () => {
    setClientFactoryForTests(() => fakeClient(sent, null, 100));
    const item = file();
    const stored = await putPrimaryObject(item.key, item.data, item.contentType, { ownerId: 7 });
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(100);
    await deletePrimaryObject(stored.key, { bytes: stored.bytes, ownerId: 7 });
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(0);
    expect(await store.usedBytes("mangucodes-app-files", "user:7")).toBe(0);
    expect(sent.at(-1)?.type).toBe("DeleteObjectCommand");
  });

  it("reads the stored size on delete and ignores an inflated number", async () => {
    setClientFactoryForTests(() => fakeClient(sent, null, 100));
    await putPrimaryObject(file().key, Buffer.alloc(100), "text/plain", { ownerId: 7 });
    await deletePrimaryObject("attachments/1/note.txt", { bytes: 5_000_000, ownerId: 7 });
    // 100 bytes were stored, so only 100 are released. A caller cannot invent space.
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(0);
    expect(await store.usedBytes("mangucodes-app-files", "user:7")).toBe(0);
  });

  it("releases nothing when the object is not in the bucket", async () => {
    await putPrimaryObject(file().key, Buffer.alloc(100), "text/plain", { ownerId: 7 });
    await deletePrimaryObject("attachments/1/missing.txt", { bytes: 100, ownerId: 7 });
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(100);
  });

  it("refuses a member upload that does not name an owner", async () => {
    await expect(
      putPrimaryObject(file().key, file().data, "text/plain", { scope: "user" }),
    ).rejects.toMatchObject({ code: "invalid-key" });
    expect(sent).toHaveLength(0);
  });
});

describe("bucket isolation", () => {
  it("treats the same bucket name for both roles as a configuration fault", async () => {
    process.env.R2_BUCKET2 = "mangucodes-recovery-eu";
    expect(primaryStorageConfigured()).toBe(false);
    await expect(putPrimaryObject(file().key, file().data, "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "bucket-mismatch",
    });
    expect(sent).toHaveLength(0);
  });

  it("refuses a key outside the application folders", async () => {
    await expect(putPrimaryObject("../../etc/passwd", Buffer.alloc(4), "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "invalid-key",
    });
    await expect(putPrimaryObject("daily/backup.age", Buffer.alloc(4), "application/octet-stream", { scope: "system" })).rejects.toMatchObject({
      code: "invalid-key",
    });
  });

  it("refuses a recovery key that is not a backup path", async () => {
    await expect(putRecoveryObject("attachments/1/file.png", Buffer.alloc(4), "image/png")).rejects.toMatchObject({
      code: "invalid-key",
    });
    expect(sent).toHaveLength(0);
  });

  it("keeps recovery work working when the primary bucket is blocked", async () => {
    process.env.STORAGE_GLOBAL_BUDGET_BYTES = "1000";
    process.env.STORAGE_BLOCK_PERCENT = "10";
    await putPrimaryObject(`attachments/1/${"a".repeat(20)}`, Buffer.alloc(500), "text/plain", { ownerId: 1, scope: "system" });
    await expect(putPrimaryObject(file().key, file().data, "text/plain", { ownerId: 2 })).rejects.toMatchObject({
      code: "budget-exhausted",
    });
    const written = await putRecoveryObject(`daily/backup-${Date.now()}.age`, Buffer.alloc(2048), "application/octet-stream");
    expect(written.bytes).toBe(2048);
    expect(sent.at(-1)?.bucket).toBe("mangucodes-recovery-eu");
  });

  it("signs a recovery URL in the recovery bucket", async () => {
    setClientFactoryForTests(null);
    const url = await recoverySignedUrl("daily/backup.age");
    expect(url).toContain("mangucodes-recovery-eu");
    expect(url).not.toContain("mangucodes-app-files");
  });
});

describe("quotas and budgets", () => {
  it("enforces the per-member quota", async () => {
    process.env.STORAGE_USER_QUOTA_BYTES = "1000";
    await putPrimaryObject(file("a.txt", 600).key, Buffer.alloc(600), "text/plain", { ownerId: 1 });
    await expect(putPrimaryObject(file("b.txt", 600).key, Buffer.alloc(600), "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "quota-exceeded",
    });
    // The global reservation made for the refused file is given back.
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(600);
    // Another member still has their own quota.
    await putPrimaryObject(file("c.txt", 600).key, Buffer.alloc(600), "text/plain", { ownerId: 2 });
  });

  it("enforces the global budget", async () => {
    process.env.STORAGE_GLOBAL_BUDGET_BYTES = "1000";
    await putPrimaryObject(file("a.txt", 600).key, Buffer.alloc(600), "text/plain", { ownerId: 1 });
    await expect(putPrimaryObject(file("b.txt", 600).key, Buffer.alloc(600), "text/plain", { ownerId: 2 })).rejects.toMatchObject({
      code: "budget-exhausted",
    });
    expect(store.ops.get("mangucodes-app-files")?.blocked).toBe(1);
  });

  it("stops a member upload near the limit but lets a system upload finish", async () => {
    process.env.STORAGE_GLOBAL_BUDGET_BYTES = "1000";
    process.env.STORAGE_BLOCK_PERCENT = "50";
    await putPrimaryObject(file("a.txt", 600).key, Buffer.alloc(600), "text/plain", { ownerId: 1, scope: "system" });
    await expect(putPrimaryObject(file("b.txt", 100).key, Buffer.alloc(100), "text/plain", { ownerId: 2 })).rejects.toMatchObject({
      code: "budget-exhausted",
    });
    const admin = await putPrimaryObject("private/library/books/book.pdf", Buffer.alloc(300), "application/pdf", { scope: "system" });
    expect(admin.bytes).toBe(300);
  });

  it("cannot be beaten by concurrent uploads", async () => {
    process.env.STORAGE_GLOBAL_BUDGET_BYTES = "1000";
    process.env.STORAGE_USER_QUOTA_BYTES = "1000000";
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, index) =>
        putPrimaryObject(`attachments/${index + 1}/file.txt`, Buffer.alloc(200), "text/plain", { ownerId: index + 1 }),
      ),
    );
    const accepted = results.filter((row) => row.status === "fulfilled").length;
    expect(accepted).toBe(5);
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(1000);
  });

  it("refuses a file over the size limit before any reservation", async () => {
    process.env.STORAGE_MAX_FILE_BYTES = "1024";
    await expect(putPrimaryObject(file("big.txt", 2048).key, Buffer.alloc(2048), "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "file-too-large",
    });
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe("request budgets", () => {
  it("stops uploads when the Class A budget is used", async () => {
    process.env.STORAGE_CLASS_A_BUDGET = "1";
    await putPrimaryObject(file("a.txt").key, file().data, "text/plain", { ownerId: 1 });
    await expect(putPrimaryObject(file("b.txt").key, file().data, "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "budget-exhausted",
    });
  });

  it("stops downloads when the Class B budget is used", async () => {
    setClientFactoryForTests(null);
    process.env.STORAGE_CLASS_B_BUDGET = "1";
    await getPrimarySignedUrl("attachments/1/a.png");
    await expect(getPrimarySignedUrl("attachments/1/b.png")).rejects.toMatchObject({ code: "budget-exhausted" });
  });

  it("limits a burst of uploads", async () => {
    for (let index = 0; index < 20; index += 1) await checkUploadRate(99);
    await expect(checkUploadRate(99)).rejects.toMatchObject({ code: "rate-limited" });
    await checkUploadRate(100);
  });

  it("limits a burst of anonymous public file requests", async () => {
    for (let index = 0; index < PROXY_RATE.max; index += 1) await checkProxyRate("203.0.113.9");
    await expect(checkProxyRate("203.0.113.9")).rejects.toMatchObject({ code: "rate-limited" });
    // Another address keeps its own allowance.
    await checkProxyRate("203.0.113.10");
  });
});

describe("fail closed", () => {
  it("refuses everything when the keys are missing", async () => {
    delete process.env.R2_ACCESS_KEY_ID2;
    expect(primaryStorageConfigured()).toBe(false);
    await expect(putPrimaryObject(file().key, file().data, "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "not-configured",
    });
    const status = await storageStatus();
    expect(status.primary.configured).toBe(false);
    expect(status.primary.note).toContain("R2_ACCESS_KEY_ID2");
  });

  it("refuses an upload when usage cannot be read", async () => {
    setUsageStoreForTests({
      reserveBytes: async () => {
        throw new StorageError("usage-unavailable", "counters are down");
      },
      releaseBytes: async () => undefined,
      usedBytes: async () => {
        throw new StorageError("usage-unavailable", "counters are down");
      },
      recordOperation: async () => undefined,
      operations: async () => {
        throw new StorageError("usage-unavailable", "counters are down");
      },
    });
    await expect(putPrimaryObject(file().key, file().data, "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "usage-unavailable",
    });
    expect(sent).toHaveLength(0);
  });

  it("gives the reservation back when the upload fails", async () => {
    setClientFactoryForTests(() => fakeClient(sent, "PutObjectCommand"));
    await expect(putPrimaryObject(file().key, file().data, "text/plain", { ownerId: 1 })).rejects.toMatchObject({
      code: "upload-failed",
    });
    expect(await store.usedBytes("mangucodes-app-files", "global")).toBe(0);
    expect(await store.usedBytes("mangucodes-app-files", "user:1")).toBe(0);
  });
});

describe("monitoring", () => {
  it("reports both buckets without a secret", async () => {
    process.env.R2_BUCKET = "mangucodes-recovery-eu";
    await putPrimaryObject(file("a.txt", 100).key, Buffer.alloc(100), "text/plain", { ownerId: 1 });
    const status = await storageStatus();
    expect(status.usageAvailable).toBe(true);
    expect(status.primary.bucket).toBe("mangucodes-app-files");
    expect(status.primary.bytesUsed).toBe(100);
    expect(status.recovery.bucket).toBe("mangucodes-recovery-eu");
    expect(status.primary.role).toBe("primary application files");
    expect(status.recovery.role).toBe("encrypted recovery backups");
    expect(status.budgets.globalBytes).toBe(storageBudgets().globalBytes);
    expect(status.remainingApplicationBytes).toBe(storageBudgets().globalBytes - 100);
    expect(status.estimates.cloudflareAccount).toContain("authoritative");
    expect(JSON.stringify(status)).not.toContain("primary-secret");
    expect(JSON.stringify(status)).not.toContain("recovery-secret");
    expect(status.uploadsRestricted).toBe(false);
  });

  it("does not verify the recovery bucket without its keys", async () => {
    delete process.env.R2_ACCESS_KEY_ID;
    const result = await verifyRecoveryBucket();
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("R2_ACCESS_KEY_ID");
    expect(sent).toHaveLength(0);
  });
});
