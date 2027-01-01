import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import http from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerFirebaseAuthRoutes } from "./firebaseAuth";
import { registerStorageProxy } from "./storageProxy";
import { registerGithubRoutes } from "./github";
import { registerGithubWebhookRoutes } from "./githubWebhook";
import { registerDiscordRoutes } from "./discord";
import { registerSlackRoutes } from "./slack";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { handleCoachAssistStream } from "./coachStream";
import { handleEditorComplete } from "./editorComplete";
import { handleEditorAssistStream } from "./editorAssist";
import { handleMikoChatStream } from "./mikoStream";
import { createCorsMiddleware } from "./cors";
import { createCsrfGuard, csrfTokenMatchesHash } from "./csrf";
import { getSessionCsrfHash } from "./sessions";
import { clearLegacySessionCookie } from "./cookies";
import { createSecurityHeaders } from "./securityHeaders";
import { createRequestIdMiddleware } from "./requestId";
import { createApiRateLimitMiddleware } from "./apiRateLimit";
import { redactForLog } from "./redact";
import { recordErrorEvent } from "./errorEvents";
import { seedDatabase } from "../seed";
import { getDb, closeDb, warmUpDb } from "../db";
import { shouldSeed, trustProxySetting, warnsAboutUntrustedEdge } from "./startupConfig";
import { createShutdownHandler } from "./shutdown";
import { createReadinessHandler, databaseReadinessCheck, deployedCommit, livenessHandler } from "./health";
import { startBackgroundWorkers } from "./backgroundWorkers";

/**
 * Find the exported page for a URL path. Expo static export writes files like
 * `course/[slug].html`; a real URL segment stands in for the bracketed name.
 */
export function resolveWebFile(root: string, parts: string[]): string | null {
  const safeRoot = path.resolve(root);
  const isFile = (candidate: string) => fs.existsSync(candidate) && fs.statSync(candidate).isFile();
  const isInsideRoot = (candidate: string) => {
    const resolved = path.resolve(candidate);
    const relative = path.relative(safeRoot, resolved);
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
  };
  // Never let a URL segment climb out of the exported web directory.
  if (parts.some((part) => !part || part === "." || part === ".." || part.includes("\\") || part.includes("\0"))) return null;
  let dir = safeRoot;
  for (let index = 0; index < parts.length; index += 1) {
    const segment = parts[index];
    const last = index === parts.length - 1;
    const exact = path.join(dir, segment);
    if (last) {
      for (const candidate of [`${exact}.html`, exact]) {
        if (isInsideRoot(candidate) && isFile(candidate)) return candidate;
      }
    }
    if (isInsideRoot(exact) && fs.existsSync(exact) && fs.statSync(exact).isDirectory()) {
      dir = exact;
      continue;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    const dynamicHtml = last ? entries.find((entry) => entry.isFile() && entry.name.startsWith("[") && entry.name.endsWith(".html")) : undefined;
    if (dynamicHtml) return path.join(dir, dynamicHtml.name);
    const dynamicDir = entries.find((entry) => entry.isDirectory() && entry.name.startsWith("["));
    if (dynamicDir) {
      dir = path.join(dir, dynamicDir.name);
      if (last) {
        const indexFile = path.join(dir, "index.html");
        if (isInsideRoot(indexFile) && isFile(indexFile)) return indexFile;
      }
      continue;
    }
    return null;
  }
  const indexFile = path.join(dir, "index.html");
  return isInsideRoot(indexFile) && isFile(indexFile) ? indexFile : null;
}

/** JSON body limits. A normal call is small; an upload carries a base64 file. */
const DEFAULT_JSON_LIMIT = "1mb";
const UPLOAD_JSON_LIMIT = "45mb";
const WEBHOOK_JSON_LIMIT = "5mb";

/** The only route that sends a file as base64 inside a JSON body. */
export function isUploadBodyRoute(path: string): boolean {
  return path === "/api/trpc/attachments.upload";
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  // H1: never trust a forwarded hop chain. Railway does not promise a fixed hop
  // count, so the client address comes from `X-Real-IP` (see clientIp.ts) only
  // when TRUST_RAILWAY_EDGE opts in.
  app.set("trust proxy", trustProxySetting());
  if (warnsAboutUntrustedEdge()) {
    console.warn(
      "[security] production without TRUST_RAILWAY_EDGE=true: IP rate limits use the proxy socket address and are shared. Set the flag when the public edge is the only path to this service.",
    );
  }

  // Demo content is for development and previews. Production must only run on
  // real data, and M7 makes the override the exact value "true".
  if (shouldSeed()) {
    try {
      const seed = await seedDatabase();
      console.log(`[seed] ${seed.seeded ? "applied" : "already current"} (${seed.version})`);
    } catch (error) {
      console.error("[seed] failed", error instanceof Error ? error.message : error);
    }
  } else {
    console.log("[seed] skipped (SEED_ON_START is off for this environment)");
  }

  try {
    const { loadPersistedModelToggles } = await import("../ai/modelRegistry");
    await loadPersistedModelToggles();
  } catch (error) {
    console.warn("[models] could not load persisted toggles", error instanceof Error ? error.message : error);
  }

  // Warm the connection pool before traffic arrives, so the first request does
  // not pay the cold-start cost.
  await warmUpDb();

  await warnIfPrivateTablesArePublished();

  // Only API responses get these headers. The app preview and the Google
  // sign-in popup need their own headers (Cross-Origin-Opener-Policy and
  // X-Frame-Options break the popup), so the page routes stay untouched.
  app.use(createRequestIdMiddleware());
  // A slow API call leaves a trace. Any call above one second logs its method,
  // route, status and duration, with the request id, so a slow screen can be
  // traced from the server log. The query string is dropped: it can carry
  // personal data.
  const SLOW_REQUEST_MS = 1000;
  app.use("/api", (req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      const duration = Date.now() - startedAt;
      if (duration < SLOW_REQUEST_MS) return;
      const pathOnly = (req.originalUrl || req.path || "").split("?")[0];
      const requestId = (req as express.Request & { requestId?: string }).requestId;
      console.warn(`[timing] slow ${req.method} ${pathOnly} ${res.statusCode} ${duration}ms${requestId ? ` request=${requestId}` : ""}`);
    });
    next();
  });
  // Phase 2: one shared limit for every API route. Health checks stay free.
  app.use("/api", createApiRateLimitMiddleware());
  app.use("/api", createSecurityHeaders(process.env.NODE_ENV === "production"));
  app.use(createCorsMiddleware());
  // H5: the session cookie is SameSite=None for the embedded preview, so a
  // cookie-authenticated write must also pass a browser origin check here.
  // This runs before body parsing to refuse a forged request cheaply.
  app.use(
    createCsrfGuard(undefined, undefined, async (rawToken, sessionToken) => {
      try {
        const storedHash = await getSessionCsrfHash(sessionToken);
        return storedHash === null ? null : csrfTokenMatchesHash(rawToken, storedHash);
      } catch (error) {
        // A database failure must not hang the write. The origin and
        // cookie/header checks above still apply.
        console.warn("[CSRF] token binding check skipped:", error instanceof Error ? error.message : error);
        return null;
      }
    }),
  );
  app.use(clearLegacySessionCookie());

  // Keep the raw body so the GitHub webhook can verify its HMAC signature.
  // Most routes get a small JSON limit. Only the attachment upload route takes
  // a base64 file in its body, and the GitHub webhook can carry a large
  // payload, so those two get their own larger limit.
  const captureRawBody = (req: express.Request, _res: express.Response, buf: Buffer) => {
    (req as unknown as { rawBody?: Buffer }).rawBody = buf;
  };
  const jsonDefault = express.json({ limit: DEFAULT_JSON_LIMIT, verify: captureRawBody });
  const jsonUpload = express.json({ limit: UPLOAD_JSON_LIMIT, verify: captureRawBody });
  const jsonWebhook = express.json({ limit: WEBHOOK_JSON_LIMIT, verify: captureRawBody });
  app.use((req, res, next) => {
    const parser = isUploadBodyRoute(req.path) ? jsonUpload : (req.path.startsWith("/api/github/") || req.path.startsWith("/api/slack/") || req.path.startsWith("/api/discord/")) ? jsonWebhook : jsonDefault;
    parser(req, res, next);
  });
  app.use(express.urlencoded({ limit: DEFAULT_JSON_LIMIT, extended: true }));
  // A body over the route limit must get a clear 413, not a stack trace.
  app.use((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    const type = (error as { type?: string } | null)?.type;
    if (type === "entity.too.large") return res.status(413).json({ error: "Request body too large." });
    if (error) return res.status(400).json({ error: "Invalid request body." });
    next();
  });

  registerStorageProxy(app);
  registerFirebaseAuthRoutes(app);
  await registerGithubRoutes(app);
  registerDiscordRoutes(app);
  registerSlackRoutes(app);
  registerGithubWebhookRoutes(app);

  // Liveness stays free of I/O. Readiness checks the pool and answers 503 when
  // the database cannot serve, so a broken instance drains instead of looking
  // healthy. Neither body names a host, role or driver message.
  app.get("/api/health", livenessHandler);
  app.get("/api/ready", createReadinessHandler(databaseReadinessCheck(getDb)));

  // Streaming coach answer (server-sent events). Registered as a plain Express
  // route so the response can be written chunk by chunk. tRPC cannot do this
  // through a mutation resolver.
  app.post("/api/coach/assist", (req, res) => {
    void handleCoachAssistStream(req, res).catch((error) => {
      console.error("[coach] stream failed", error instanceof Error ? error.message : error);
      if (!res.headersSent) res.status(500).json({ error: "The AI coach could not finish an answer this time. Please try again." });
      else if (!res.writableEnded) res.end();
    });
  });

  app.post("/api/editor/complete", (req, res) => {
    void handleEditorComplete(req, res).catch((error) => {
      console.error("[editor] complete failed", error instanceof Error ? error.message : error);
      if (!res.headersSent) res.status(500).json({ error: "The completion service could not finish. Please try again." });
      else if (!res.writableEnded) res.end();
    });
  });

  app.post("/api/editor/assist", (req, res) => {
    void handleEditorAssistStream(req, res).catch((error) => {
      console.error("[editor] assist failed", error instanceof Error ? error.message : error);
      if (!res.headersSent) res.status(500).json({ error: "The AI assistant could not finish. Please try again." });
      else if (!res.writableEnded) res.end();
    });
  });

  // Streaming Miko answer. The same route serves a new turn, a regeneration and
  // an edited message, so one client code path covers every write.
  app.post("/api/miko/stream", (req, res) => {
    void handleMikoChatStream(req, res).catch((error) => {
      console.error("[miko] stream failed", error instanceof Error ? error.message : error);
      if (!res.headersSent) res.status(500).json({ error: "Miko could not finish an answer this time. Please try again." });
      else if (!res.writableEnded) res.end();
    });
  });

    // In-house error tracker (Stage 2 item 2.5): record uncaught Express errors.
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    void recordErrorEvent({
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack ?? null : null,
      route: req.path,
      requestId: (req as { requestId?: string }).requestId ?? null,
      metadata: { source: "express" },
    });
    if (!res.headersSent) {
      res.status(500).json({ error: "Something went wrong while processing your request. Please try again." });
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  app.use("/api/trpc", createExpressMiddleware({
      router: appRouter,
      createContext,
      onError: ({ error, path, ctx, req }) => {
        void recordErrorEvent({
          message: error.message,
          stack: error.stack ?? null,
          route: path ? `/api/trpc/${path}` : "/api/trpc",
          requestId: (req as { requestId?: string } | undefined)?.requestId ?? null,
          userId: ctx?.user?.id ?? null,
          metadata: { code: error.code },
        });
        const cause = error.cause instanceof Error ? error.cause.message : error.cause;
        console.error(
          "[trpc]",
          path,
          error.code,
          redactForLog(error.message),
          cause ? `| cause: ${redactForLog(String(cause))}` : "",
        );
      },
    }),
  );

  // Serve the exported Expo web build when it exists (production). In
  // development, proxy to the Expo Metro server on port 8081 instead.
  const webBuildDir = path.resolve(process.cwd(), "web-build");
  const hasWebBuild = fs.existsSync(path.join(webBuildDir, "index.html"));
  console.log(`[web] ${hasWebBuild ? "exported build found" : "NO web-build found"} at ${webBuildDir}`);

  if (hasWebBuild) {
    // Live rooms need the camera and microphone on this origin. State it on the
    // page routes too, so a proxy or browser default cannot block them.
    app.use((_req, res, next) => {
      res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
      next();
    });
    app.use(express.static(webBuildDir, { index: false, extensions: ["html"] }));
  }

  app.use((req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/cdn-cgi/") || req.path.startsWith("/manus-storage/")) {
      return next();
    }
    if (hasWebBuild) {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      const parts = decodeURIComponent(req.path).split("/").filter(Boolean);
      let file: string | null = null;
      try {
        file = resolveWebFile(webBuildDir, parts);
      } catch {
        file = null;
      }
      const chosen = file ?? path.join(webBuildDir, "index.html");
      if (fs.existsSync(chosen) && fs.statSync(chosen).isFile()) return res.sendFile(chosen);
      return res.status(404).send("Not found");
    }
    // The preview proxy rewrites Host, so Expo's dev server would reject the
    // browser's Origin. Drop Origin: this hop is server to server, and Metro
    // only serves the frontend files that the browser loads from this origin.
    const forwardedHeaders = { ...req.headers };
    delete forwardedHeaders.origin;
    const proxyReq = http.request({
      hostname: "localhost",
      port: 8081,
      path: req.url,
      method: req.method,
      headers: forwardedHeaders,
    }, (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
      proxyRes.pipe(res);
    });
    proxyReq.on("error", (err) => {
      console.error("Proxy error:", err.message);
      res.status(502).send("Bad Gateway");
    });
    req.pipe(proxyReq);
  });

  const port = parseInt(process.env.PORT || "3000");
  server.listen(port, () => {
    // The commit lets a deploy be checked from the log or from /api/health.
    console.log(`[api] server listening on commit ${deployedCommit()}`);
  });

  // Background queues: the bot event worker and the outgoing Discord bridge.
  // The runner keeps one run in flight per task and logs failures instead of
  // swallowing them. The Discord task does nothing until DISCORD_BOT_TOKEN is set.
  const workers = startBackgroundWorkers({
    tasks: [
      {
        name: "bots",
        intervalMs: 10_000,
        run: async () => {
          const { processPendingEvents } = await import("../bots");
          return processPendingEvents(50);
        },
      },
      {
        name: "slack",
        intervalMs: 15_000,
        run: async () => {
          const { processSlackRelayQueue } = await import("../ecosystem");
          return processSlackRelayQueue(20);
        },
      },
      {
        name: "reminders",
        intervalMs: 30_000,
        run: async () => {
          const { processDueReminders } = await import("../reminders");
          return processDueReminders();
        },
      },
      {
        name: "ai-usage-cleanup",
        intervalMs: 60 * 60 * 1000,
        run: async () => {
          const { cleanupOldUsage } = await import("../ai/usage/usageTracker");
          const { resetStaleSlots } = await import("../ai/governor/globalGovernor");
          const { pruneOldRequests } = await import("../ai/governor/providerGovernor");
          await resetStaleSlots();
          await pruneOldRequests();
          return cleanupOldUsage(7);
        },
      },
    ],
  });

  // Stop taking new work, finish open responses, then close the pool (M6).
  // Idle sockets close at once, active requests get a grace period, and a
  // normal deploy exits 0 even when a stream had to be ended.
  const shutdown = createShutdownHandler({
    server,
    closeDatabase: closeDb,
    exit: (code) => process.exit(code),
  });
  const stopWorkers = () => workers.stop();
  process.on("SIGTERM", () => {
    stopWorkers();
    shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    stopWorkers();
    shutdown("SIGINT");
  });
}

/** Private conversation tables must never be published to Realtime again. */
async function warnIfPrivateTablesArePublished() {
  const PRIVATE_TABLES = ["commons_messages", "commons_conversations", "commons_conversation_members"];
  try {
    const db = await getDb();
    if (!db) return;
    const { sql } = await import("drizzle-orm");
    const result = (await db.execute(
      sql`select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'`,
    )) as unknown as { rows?: { tablename: string }[] };
    const published = (result.rows ?? []).map((row) => row.tablename).filter((name) => PRIVATE_TABLES.includes(name));
    if (published.length) {
      console.error(`[security] private tables are published to Realtime: ${published.join(", ")}. Apply drizzle/migrations/0004_phase2_private_realtime.sql.`);
    }
  } catch {
    // No publication on this database (for example a local PostgreSQL), so
    // there is nothing to check.
  }
}

process.on("unhandledRejection", (reason) => {
  console.error("[api] unhandled rejection", reason instanceof Error ? reason.message : reason);
  void recordErrorEvent({
    level: "error",
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack ?? null : null,
    route: null,
    requestId: null,
    userId: null,
    metadata: { source: "unhandledRejection" },
  });
});
process.on("uncaughtException", (error) => {
  console.error("[api] uncaught exception", error instanceof Error ? error.message : error);
  void recordErrorEvent({
    level: "error",
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack ?? null : null,
    route: null,
    requestId: null,
    userId: null,
    metadata: { source: "uncaughtException" },
  });
});

startServer().catch(() => {
  console.error("[api] server failed to start");
});
