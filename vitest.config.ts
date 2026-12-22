import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // A slow query on a local payload database can still take a few seconds.
    testTimeout: 30_000,
    // H3: refuses a remote database host before any test runs.
    setupFiles: ["./tests/setup.ts"],
    exclude: [
      "**/node_modules/**",
      "mangucodes/**",
      "dist/**",
    ],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
});
