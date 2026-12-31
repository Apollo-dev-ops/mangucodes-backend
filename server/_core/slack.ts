import { createHash, randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { Express, Request, Response } from "express";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { conversations, messages, slackBridges, slackConnections, slackEventDeliveries, slackOAuthStates } from "../../drizzle/schema";
import { getDb } from "../db";
import { encryptGithubSecret, decryptGithubSecret } from "./github";
import { isAllowedRequestOrigin } from "./cors";
import { withServiceAccess } from "./userScope";

const STATE_LIFETIME_MS = 10 * 60 * 1000;
const SLACK_API = "https://slack.com/api";

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function decodeEncryptionKey(): Buffer | null {
  const encoded = env("SLACK_TOKEN_ENCRYPTION_KEY") || env("GITHUB_TOKEN_ENCRYPTION_KEY");
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  try {
    const key = Buffer.from(encoded, "base64");
    return key.length === 32 && key.toString("base64") === encoded ? key : null;
  } catch {
    return null;
  }
}

export function getSlackConfigurationStatus() {
  const missing: string[] = [];
  if (!env("SLACK_CLIENT_ID")) missing.push("SLACK_CLIENT_ID");
  if (!env("SLACK_CLIENT_SECRET")) missing.push("SLACK_CLIENT_SECRET");
  if (!env("SLACK_OAUTH_CALLBACK_URL")) missing.push("SLACK_OAUTH_CALLBACK_URL");
  if (!decodeEncryptionKey()) missing.push("SLACK_TOKEN_ENCRYPTION_KEY");
  return { configured: missing.length === 0, missing };
}

function requireSlackConfig() {
  const status = getSlackConfigurationStatus();
  if (!status.configured) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Slack is not configured yet. Missing: " + status.missing.join(", ") + ".",
    });
  }
  const encryptionKey = decodeEncryptionKey();
  if (!encryptionKey) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Slack is not configured yet." });
  }
  return {
    clientId: env("SLACK_CLIENT_ID"),
    clientSecret: env("SLACK_CLIENT_SECRET"),
    callbackUrl: env("SLACK_OAUTH_CALLBACK_URL"),
    encryptionKey,
    signingSecret: env("SLACK_SIGNING_SECRET"),
  };
}

function safeReturnUrl(req: Request, platform: "web" | "native"): string {
  if (platform === "web") {
    const origin = req.headers.origin;
    if (!origin) throw new TRPCError({ code: "BAD_REQUEST", message: "Open Slack linking from the ManguCodes website." });
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new TRPCError({ code: "BAD_REQUEST", message: "The ManguCodes return address is invalid." });
    }
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.origin !== origin || !isAllowedRequestOrigin(req, origin)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "The ManguCodes return address is invalid." });
    }
    return new URL("/connected-services", parsed.origin).toString();
  }
  return (process.env.SLACK_OAUTH_RETURN_URL ?? "").trim() || "/connected-services";
}

export async function startSlackConnect(userId: number, req: Request, platform: "web" | "native") {
  const config = requireSlackConfig();
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "The account database is unavailable. Try again shortly." });
  const returnUrl = safeReturnUrl(req, platform);
  const rawState = randomBytes(32).toString("base64url");
  const now = new Date();
  await withServiceAccess(async () => {
    await db.delete(slackOAuthStates).where(lt(slackOAuthStates.expiresAt, now));
    await db.insert(slackOAuthStates).values({
      stateHash: createHash("sha256").update(rawState).digest("hex"),
      userId,
      returnUrl,
      expiresAt: new Date(now.getTime() + STATE_LIFETIME_MS),
    });
  });
  const url = new URL("https://slack.com/oauth/v2/authorize");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("scope", "chat:write,channels:read,groups:read,team:read");
  url.searchParams.set("redirect_uri", config.callbackUrl);
  url.searchParams.set("state", rawState);
  return { url: url.toString() };
}

async function consumeSlackState(rawState: string) {
  if (!/^[A-Za-z0-9_-]{32,100}$/.test(rawState)) return null;
  const db = await getDb();
  if (!db) return null;
  const now = new Date();
  const hash = createHash("sha256").update(rawState).digest("hex");
  return withServiceAccess(async () => {
    const rows = await db
      .select()
      .from(slackOAuthStates)
      .where(and(eq(slackOAuthStates.stateHash, hash), gt(slackOAuthStates.expiresAt, now), isNull(slackOAuthStates.consumedAt)))
      .limit(1);
    const state = rows[0];
    if (!state) return null;
    const result = await db
      .update(slackOAuthStates)
      .set({ consumedAt: now })
      .where(and(eq(slackOAuthStates.id, state.id), isNull(slackOAuthStates.consumedAt), gt(slackOAuthStates.expiresAt, now)));
    if (!result || (result.rowCount ?? 0) !== 1) return null;
    return state;
  });
}

type SlackOAuthResponse = {
  ok?: boolean;
  error?: string;
  team?: { id: string; name: string };
  bot_user_id?: string;
  access_token?: string;
  scope?: string;
  authed_user?: { id?: string };
};

export async function registerSlackRoutes(app: Express) {
  app.get("/api/slack/oauth/callback", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const stateParam = typeof req.query.state === "string" ? req.query.state : "";
    const code = typeof req.query.code === "string" ? req.query.code : "";
    let state;
    try {
      state = await consumeSlackState(stateParam);
    } catch {
      res.status(503).send("Slack linking is temporarily unavailable. Return to ManguCodes and try again.");
      return;
    }
    if (!state) {
      res.status(400).send("This Slack connection request expired or was already used. Return to ManguCodes and try again.");
      return;
    }
    if (typeof req.query.error === "string") {
      res.redirect(303, `${state.returnUrl}?slack=cancelled`);
      return;
    }
    if (!/^[A-Za-z0-9._-]{10,200}$/.test(code)) {
      res.redirect(303, `${state.returnUrl}?slack=error`);
      return;
    }

    try {
      const config = requireSlackConfig();
      const db = await getDb();
      if (!db) throw new Error("db unavailable");
      const body = new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.callbackUrl,
      });
      const response = await fetch(`${SLACK_API}/oauth.v2.access`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: AbortSignal.timeout(15_000),
      });
      const token = (await response.json()) as SlackOAuthResponse;
      if (!response.ok || !token.ok || typeof token.access_token !== "string" || !token.access_token || !token.team?.id) {
        res.redirect(303, `${state.returnUrl}?slack=error`);
        return;
      }
      const teamId = token.team.id;
      const teamName = token.team.name ?? teamId;
      const botUserId = token.bot_user_id ?? null;
      const slackUserId = token.authed_user?.id ?? null;
      const encryptedBotToken = encryptGithubSecret(token.access_token, config.encryptionKey);

      const existing = await withServiceAccess(() =>
        db.select().from(slackConnections).where(eq(slackConnections.userId, state.userId)).limit(1),
      );
      const taken = await withServiceAccess(() =>
        db.select().from(slackConnections).where(eq(slackConnections.teamId, teamId)).limit(1),
      );
      if (taken[0] && taken[0].userId !== state.userId) {
        res.redirect(303, `${state.returnUrl}?slack=already_linked`);
        return;
      }
      const values = {
        userId: state.userId,
        teamId,
        teamName,
        botUserId,
        slackUserId,
        scope: token.scope ?? null,
        encryptedBotToken,
        updatedAt: new Date(),
      };
      await withServiceAccess(async () => {
        if (existing[0]) {
          await db.update(slackConnections).set(values).where(eq(slackConnections.id, existing[0].id));
        } else {
          await db.insert(slackConnections).values(values);
        }
      });
      res.redirect(303, `${state.returnUrl}?slack=connected`);
    } catch {
      res.redirect(303, `${state.returnUrl}?slack=error`);
    }
  });

  // Slack Events API endpoint. Verifies signing secret and handles url_verification.
  app.post("/api/slack/events", async (req: Request, res: Response) => {
    const signingSecret = env("SLACK_SIGNING_SECRET");
    if (!signingSecret) {
      return res.status(503).json({ error: "Slack events are not configured." });
    }
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!rawBody) return res.status(400).json({ error: "Missing request body." });
    const timestamp = String(req.headers["x-slack-request-timestamp"] ?? "");
    const signature = String(req.headers["x-slack-signature"] ?? "");
    if (!timestamp || !signature) return res.status(401).json({ error: "Missing signature." });
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - Number(timestamp)) > 300) {
      return res.status(401).json({ error: "Stale request." });
    }
    const base = `v0:${timestamp}:${rawBody.toString("utf8")}`;
    const expected = `v0=${createHmac("sha256", signingSecret).update(base).digest("hex")}`;
    const left = Buffer.from(expected);
    const right = Buffer.from(signature);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      return res.status(401).json({ error: "Invalid signature." });
    }

    let payload: { type?: string; challenge?: string; event?: { type?: string; channel?: string; ts?: string; text?: string; user?: string } } = {};
    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return res.status(400).json({ error: "Invalid JSON." });
    }
    if (payload.type === "url_verification") {
      return res.json({ challenge: payload.challenge });
    }

    const eventId = String((payload as { event_id?: string }).event_id ?? "");
    const teamId = (payload as { team_id?: string }).team_id ?? null;
    const eventType = payload.event?.type ?? payload.type ?? "unknown";

    // Process inbound message mirroring synchronously so Slack gets a single
    // acknowledgement. All failures are recorded, never thrown.
    let status: "processed" | "ignored" | "failed" = "ignored";
    let detail = "Event type is not mirrored.";
    try {
      if (payload.event?.type === "message" && payload.event.channel && payload.event.ts && payload.event.text) {
        const event = payload.event;
        // Skip bot-originated messages to avoid loops.
        if ((event as { bot_id?: string }).bot_id || (event as { subtype?: string }).subtype === "bot_message") {
          status = "ignored";
          detail = "Bot-originated message skipped to prevent loops.";
        } else {
          const db = await getDb();
          if (!db) throw new Error("database unavailable");
          const slackChannelId = String(event.channel);
          const bridges = await db
            .select()
            .from(slackBridges)
            .where(eq(slackBridges.slackChannelId, slackChannelId))
            .limit(1);
          const bridge = bridges[0];
          if (!bridge || !bridge.enabled) {
            status = "ignored";
            detail = "No enabled bridge for this Slack channel.";
          } else {
            // Find the Commons conversation for this channel.
            const convRows = await withServiceAccess(async () => await db
              .select()
              .from(conversations)
              .where(eq(conversations.channelId, bridge.channelId))
              .limit(1));
            const conv = convRows[0];
            if (!conv) {
              status = "ignored";
              detail = "No Commons conversation for the bridged channel.";
            } else {
              // Author mapping: prefer the ManguCodes user linked to this Slack user.
              let authorId: number | null = null;
              if (teamId && event.user) {
                const connRows = await db
                  .select()
                  .from(slackConnections)
                  .where(and(eq(slackConnections.teamId, teamId), eq(slackConnections.slackUserId, event.user)))
                  .limit(1);
                authorId = connRows[0]?.userId ?? null;
              }
              if (!authorId) {
                // Fall back to the bridge creator if they are a channel member.
                authorId = bridge.createdBy;
              }
              // Permission check: author must be allowed to write to the conversation.
              const { assertConversationWrite } = await import("../commons/permissions");
              await assertConversationWrite(db, conv.id, authorId, "user");

              const idempotencyKey = `slack:${teamId ?? ""}:${event.ts}`;
              const existing = await withServiceAccess(async () => await db
                .select()
                .from(messages)
                .where(eq(messages.idempotencyKey, idempotencyKey))
                .limit(1));
              if (existing[0]) {
                status = "ignored";
                detail = "Duplicate Slack event.";
              } else {
                const content = `[Slack] ${event.text}`.slice(0, 8000);
                await withServiceAccess(async () => await db.insert(messages).values({
                  conversationId: conv.id,
                  authorId,
                  content,
                  contentFormat: "plain",
                  messageType: "text",
                  metadata: JSON.stringify({ source: "slack", slackUser: event.user, slackTs: event.ts, teamId }),
                  idempotencyKey,
                  deliveryStatus: "sent",
                }));
                status = "processed";
                detail = "Mirrored into Commons.";
              }
            }
          }
        }
      }
    } catch (error) {
      status = "failed";
      detail = error instanceof Error ? error.message.slice(0, 300) : "Unknown error";
    }

    if (eventId) {
      const db = await getDb();
      if (db) {
        await db
          .insert(slackEventDeliveries)
          .values({
            eventId,
            type: eventType,
            teamId,
            channelId: payload.event?.channel ? String(payload.event.channel) : null,
            status,
            detail,
          })
          .onConflictDoNothing();
      }
    }
    return res.json({ ok: true });
  });
}
