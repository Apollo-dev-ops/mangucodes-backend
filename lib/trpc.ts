import { createTRPCReact } from "@trpc/react-query";
import { httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "@/server/routers";
import { getApiBaseUrl } from "@/constants/api";
import * as Auth from "@/lib/_core/auth";
import { CSRF_HEADER_NAME, readCsrfToken } from "@/lib/_core/csrfToken";
import { idempotencyHeadersForOps } from "@/lib/_core/idempotency";

/**
 * tRPC React client for type-safe API calls.
 *
 * IMPORTANT (tRPC v11): The `transformer` must be inside `httpBatchLink`,
 * NOT at the root createClient level. This ensures client and server
 * use the same serialization format (superjson).
 */
export const trpc = createTRPCReact<AppRouter>();

/**
 * Creates the tRPC client with proper configuration.
 * Call this once in your app's root layout.
 */
export function createTRPCClient() {
  return trpc.createClient({
    links: [
      httpBatchLink({
        url: `${getApiBaseUrl()}/api/trpc`,
        // tRPC v11: transformer MUST be inside httpBatchLink, not at root
        transformer: superjson,
        async headers(opts) {
          const token = await Auth.getSessionToken();
          const result: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
          const csrf = readCsrfToken();
          if (csrf) result[CSRF_HEADER_NAME] = csrf;
          // One key per mutation attempt, reused by a retry of the same action.
          return { ...result, ...idempotencyHeadersForOps(opts.opList) };
        },
        // Custom fetch to include credentials for cookie-based auth
        fetch(url, options) {
          return fetch(url, {
            ...options,
            credentials: "include",
          });
        },
      }),
    ],
  });
}
