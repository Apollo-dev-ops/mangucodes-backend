#!/usr/bin/env node
/**
 * Write the server type bundle that the client-only app repository imports.
 *
 * The app repository (mangucodes-app) holds no server code. It still needs the
 * real `AppRouter` type, so this script emits declaration files only, straight
 * from the server in this repository. Types carry no runtime code: the app
 * bundle never contains server source.
 *
 * Usage (from this repository):
 *   node scripts/export-server-types.mjs [targetDir]
 *
 * The default target is `../app/server-types`, which matches a sibling checkout
 * of the app repository. Run this after any change to `server/`, `drizzle/` or
 * `shared/`, and commit the refreshed bundle in the app repository.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const tsc = require.resolve("typescript/bin/tsc");
const config = new URL("./tsconfig.server-types.json", import.meta.url).pathname;
const target = resolve(process.argv[2] ?? "../app/server-types");
const staging = mkdtempSync(join(tmpdir(), "mangucodes-server-types-"));

try {
  execFileSync(process.execPath, [tsc, "-p", config, "--outDir", staging], { stdio: "inherit" });
  rmSync(target, { recursive: true, force: true });
  cpSync(staging, target, { recursive: true });
  console.log(`Server types written to ${target}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
