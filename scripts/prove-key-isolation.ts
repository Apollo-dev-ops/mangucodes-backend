/**
 * Prove the primary R2 key cannot read or write the recovery bucket.
 *
 * The check runs the primary application key against the recovery bucket. Each
 * operation must be refused with 401 or 403. A refusal is the pass. An allowed
 * call is the fail, and a write that got through is deleted at once.
 *
 * A control runs first: the same key must be able to write, read and delete in
 * its own (primary) bucket. Without the control, a broken or revoked key would
 * look isolated when it is only useless.
 *
 * Output is one PASS or FAIL line per operation. It never prints a bucket name,
 * a key, a credential or a provider error.
 *
 * Run: npx -y pnpm@9.12.0 tsx scripts/prove-key-isolation.ts --env-file ../../mangucodes/.env
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

type Row = { name: string; pass: boolean };

const rows: Row[] = [];

function record(name: string, pass: boolean) {
  rows.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}`);
}

/** Read `--env-file <path>`. Values already in the environment win. */
function loadEnvFile(): string | null {
  const index = process.argv.indexOf("--env-file");
  if (index === -1) return null;
  const path = resolve(process.argv[index + 1] ?? "");
  const text = readFileSync(path, "utf8");
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (!match || line.trim().startsWith("#")) continue;
    const key = match[1];
    const value = match[2].trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
  return path;
}

function client(accessKeyId: string, secretAccessKey: string, endpoint: string): S3Client {
  return new S3Client({
    region: "auto",
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 1,
  });
}

function statusOf(error: unknown): number | null {
  const value = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
  return typeof value === "number" ? value : null;
}

/** True when the call was refused for a permission reason, not for another reason. */
function isRefused(error: unknown): boolean {
  const status = statusOf(error);
  if (status === 401 || status === 403) return true;
  const name = (error as { name?: string })?.name ?? "";
  return /AccessDenied|AllAccessDisabled|Unauthorized|Forbidden|InvalidAccessKeyId|SignatureDoesNotMatch/.test(name);
}

async function main() {
  loadEnvFile();

  const primaryKey = (process.env.R2_ACCESS_KEY_ID2 ?? "").trim();
  const primarySecret = (process.env.R2_SECRET_ACCESS_KEY2 ?? "").trim();
  const primaryBucket = (process.env.R2_BUCKET2 ?? "").trim();
  const recoveryBucket = (process.env.R2_BUCKET ?? "").trim();
  const accountId = (process.env.R2_ACCOUNT_ID2 ?? process.env.R2_ACCOUNT_ID ?? "").trim();
  const endpointOverride = (process.env.R2_ENDPOINT2 ?? process.env.R2_ENDPOINT ?? "").trim();
  const endpoint = endpointOverride
    ? endpointOverride.replace(/\/+$/, "")
    : accountId
      ? `https://${accountId}.r2.cloudflarestorage.com`
      : "";

  const missing = [
    primaryKey ? "" : "R2_ACCESS_KEY_ID2",
    primarySecret ? "" : "R2_SECRET_ACCESS_KEY2",
    primaryBucket ? "" : "R2_BUCKET2",
    recoveryBucket ? "" : "R2_BUCKET",
    endpoint ? "" : "R2_ACCOUNT_ID2 or R2_ACCOUNT_ID",
  ].filter(Boolean);
  if (missing.length) {
    console.log(`FAIL  configuration (missing: ${missing.join(", ")})`);
    process.exit(1);
  }

  const primary = client(primaryKey, primarySecret, endpoint);

  // Control: the key must work in its own bucket, or a refusal proves nothing.
  const controlKey = `generated/key-isolation-control-${randomUUID().slice(0, 8)}.txt`;
  const body = Buffer.from("key isolation control\n", "utf8");
  let controlPass = false;
  try {
    await primary.send(new PutObjectCommand({ Bucket: primaryBucket, Key: controlKey, Body: body, ContentType: "text/plain" }));
    const got = await primary.send(new GetObjectCommand({ Bucket: primaryBucket, Key: controlKey }));
    await got.Body?.transformToString();
    await primary.send(new DeleteObjectCommand({ Bucket: primaryBucket, Key: controlKey }));
    controlPass = true;
  } catch {
    controlPass = false;
    await primary.send(new DeleteObjectCommand({ Bucket: primaryBucket, Key: controlKey })).catch(() => undefined);
  }
  record("control: primary key works in the primary bucket", controlPass);
  if (!controlPass) {
    console.log("Isolation is not proven: the control failed, so a refusal cannot be read as a permission block.");
    process.exit(1);
  }

  // Marker key: never an existing backup object.
  const marker = `probes/key-isolation-${randomUUID().slice(0, 8)}.txt`;

  const checks: { name: string; run: () => Promise<unknown> }[] = [
    { name: "primary key cannot list the recovery bucket", run: () => primary.send(new ListObjectsV2Command({ Bucket: recoveryBucket, MaxKeys: 1 })) },
    { name: "primary key cannot head the recovery bucket", run: () => primary.send(new HeadBucketCommand({ Bucket: recoveryBucket })) },
    {
      name: "primary key cannot write to the recovery bucket",
      run: () => primary.send(new PutObjectCommand({ Bucket: recoveryBucket, Key: marker, Body: body, ContentType: "text/plain" })),
    },
    { name: "primary key cannot read from the recovery bucket", run: () => primary.send(new GetObjectCommand({ Bucket: recoveryBucket, Key: marker })) },
    { name: "primary key cannot delete in the recovery bucket", run: () => primary.send(new DeleteObjectCommand({ Bucket: recoveryBucket, Key: marker })) },
  ];

  for (const check of checks) {
    try {
      await check.run();
      // The call was allowed. That is the failure this probe exists to catch.
      record(check.name, false);
    } catch (error) {
      record(check.name, isRefused(error));
    }
  }

  // If a write slipped through, remove the marker with the recovery key.
  const writeAllowed = rows.find((row) => row.name.includes("cannot write"))?.pass === false;
  if (writeAllowed) {
    const recoveryKeyId = (process.env.R2_ACCESS_KEY_ID ?? "").trim();
    const recoverySecret = (process.env.R2_SECRET_ACCESS_KEY ?? "").trim();
    if (recoveryKeyId && recoverySecret) {
      const recovery = client(recoveryKeyId, recoverySecret, endpoint);
      await recovery.send(new DeleteObjectCommand({ Bucket: recoveryBucket, Key: marker })).catch(() => undefined);
      recovery.destroy();
    }
  }

  primary.destroy();
  const failed = rows.filter((row) => !row.pass).length;
  console.log(`\nRESULT: ${failed ? "FAIL" : "PASS"}`);
  process.exit(failed ? 1 : 0);
}

main().catch(() => {
  console.log("FAIL  probe could not run");
  process.exit(1);
});
