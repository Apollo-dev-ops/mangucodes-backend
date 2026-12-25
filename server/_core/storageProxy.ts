import type { Express } from "express";

import {
  checkProxyRate,
  getPrimarySignedUrl,
  isStorageError,
  primaryStorageConfigured,
} from "../storage";
import { resolveClientIp } from "./clientIp";

/**
 * `GET /manus-storage/*` redirects to a short-lived signed URL for one object
 * in the primary application bucket. The path name is kept from the previous
 * provider so existing links keep working.
 *
 * Nothing private passes through here. Only the two public folders are served:
 * - `private/` is served only by the authenticated library procedure.
 * - `attachments/` is served only by `attachments.download` after the approval
 *   and target-access checks.
 * - Every other key is refused.
 *
 * The route needs no sign-in, so each address gets a small burst allowance.
 * Without it, a caller could mint signed URLs in a loop and use up the monthly
 * Class B budget.
 */
const PUBLIC_PREFIXES = ["avatars/", "generated/"] as const;

export function registerStorageProxy(app: Express) {
  app.get("/manus-storage/*", async (req, res) => {
    const key = (req.params as Record<string, string>)[0];
    if (!key) {
      res.status(400).send("Missing storage key");
      return;
    }

    if (!PUBLIC_PREFIXES.some((prefix) => key.startsWith(prefix))) {
      res.status(404).send("Storage object not found");
      return;
    }

    if (!primaryStorageConfigured()) {
      res.status(500).send("Storage proxy not configured");
      return;
    }

    try {
      await checkProxyRate(resolveClientIp(req).ip);
      const url = await getPrimarySignedUrl(key);
      res.set("Cache-Control", "no-store");
      res.redirect(307, url);
    } catch (error) {
      if (isStorageError(error) && (error.code === "invalid-key" || error.code === "recovery-protected")) {
        res.status(404).send("Storage object not found");
        return;
      }
      if (isStorageError(error) && error.code === "budget-exhausted") {
        res.status(503).send("Storage is temporarily paused.");
        return;
      }
      if (isStorageError(error) && error.code === "rate-limited") {
        res.status(429).send("Too many file requests. Try again later.");
        return;
      }
      console.error("[StorageProxy] failed");
      res.status(502).send("Storage proxy error");
    }
  });
}
