import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // A slow query on a local payload database can still take a few seconds.
    testTimeout: 30_000,
    // H3: refuses a remote database host before any test runs.
    setupFiles: ["./tests/setup.ts"],
    // Tests share one remote database, so they must run one file at a time to
    // keep rate-limit counters and other shared state deterministic.
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
});
