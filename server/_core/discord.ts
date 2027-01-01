import { createHash, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import { TRPCError } from "@trpc/server";
import { and, eq, isNull, gt } from "drizzle-orm";

import { conversations, discordBridges, discordConnections, discordOAuthStates, messages } from "../../drizzle/schema";
import { discordCrypto, discordTokenKey } from "../../server/ecosystem";
import { getDb } from "../../server/db";
import { assertConversationWrite } from "../../server/commons/permissions";
// service: the OAuth callback runs before the caller is known, and it checks
// whether another member already holds the Discord identity.
import { withServiceAccess } from "./userScope";

type DiscordTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
};

type DiscordUser = {
  id?: string;
  username?: string;
  global_name?: string | null;
};

function redirectBase(req: Request) {
  const configured = (process.env.DISCORD_OAUTH_RETURN_URL ?? "").trim();
  if (configured) return configured.replace(/\/+$/, "");
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0] ?? req.protocol;
  const host = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0] ?? req.headers.host ?? "localhost:3002";
  return `${proto}://${host}`;
}

function fail(res: Response, reason: string) {
  res.redirect(`/connected-services?discord=${encodeURIComponent(reason)}`);
}

export async function registerDiscordRoutes(app: Express) {
  app.get("/api/discord/oauth/callback", async (req: Request, res: Response) => {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const clientId = (process.env.DISCORD_CLIENT_ID ?? "").trim();
    const clientSecret = (process.env.DISCORD_CLIENT_SECRET ?? "").trim();
    const callbackUrl = (process.env.DISCORD_OAUTH_CALLBACK_URL ?? "").trim();
    const key = discordTokenKey();

    if (!clientId || !clientSecret || !callbackUrl || !key) return fail(res, "not_configured");
    if (!state || !code) return fail(res, "cancelled");

    const db = await getDb();
    if (!db) return fail(res, "unavailable");

    const stateRow = await withServiceAccess(async () => {
      const stateRows = await db
        .select()
        .from(discordOAuthStates)
        .where(and(eq(discordOAuthStates.stateHash, createHash("sha256").update(state).digest("hex")), isNull(discordOAuthStates.consumedAt), gt(discordOAuthStates.expiresAt, new Date())))
        .limit(1);
      const row = stateRows[0];
      if (!row) return null;
      await db.update(discordOAuthStates).set({ consumedAt: new Date() }).where(eq(discordOAuthStates.id, row.id));
      return row;
    });
    if (!stateRow) return fail(res, "expired");

    try {
      const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: callbackUrl,
        }),
      });
      const token = (await tokenResponse.json()) as DiscordTokenResponse;
      if (!tokenResponse.ok || !token.access_token) return fail(res, "token_failed");

      const userResponse = await fetch("https://discord.com/api/users/@me", {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      const user = (await userResponse.json()) as DiscordUser;
      if (!userResponse.ok || !user.id || !user.username) return fail(res, "identity_failed");

      const existing = await withServiceAccess(() =>
        db.select({ id: discordConnections.id }).from(discordConnections).where(eq(discordConnections.userId, stateRow.userId)).limit(1),
      );
      const values = {
        userId: stateRow.userId,
        discordUserId: user.id,
        username: user.global_name?.trim() || user.username,
        encryptedAccessToken: discordCrypto.encrypt(token.access_token, key),
        encryptedRefreshToken: token.refresh_token ? discordCrypto.encrypt(token.refresh_token, key) : null,
        expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
        updatedAt: new Date(),
      };

      const discordUserId: string = user.id;
      const linked = await withServiceAccess(async () => {
        if (existing[0]) {
          await db.update(discordConnections).set(values).where(eq(discordConnections.userId, stateRow.userId));
          return true;
        }
        // Another ManguCodes account may already hold this Discord identity.
        const taken = await db.select({ id: discordConnections.id }).from(discordConnections).where(eq(discordConnections.discordUserId, discordUserId)).limit(1);
        if (taken[0]) return false;
        await db.insert(discordConnections).values(values);
        return true;
      });
      if (!linked) return fail(res, "already_linked");
      res.redirect(`${redirectBase(req)}/connected-services?discord=connected`);
    } catch {
      return fail(res, "error");
    }
  });

  /**
   * Phase 7: Discord inbound mirroring. A bot or relay posts one JSON message
   * here with the shared secret in x-discord-secret. The bridge must be enabled
   * and the mapped author must be allowed to write to the Commons channel.
   */
  app.post("/api/discord/inbound", async (req: Request, res: Response) => {
    const secret = (process.env.DISCORD_INBOUND_SECRET ?? "").trim();
    if (!secret) return res.status(503).json({ error: "Discord inbound is not configured." });
    const provided = String(req.headers["x-discord-secret"] ?? "");
    const left = Buffer.from(secret);
    const right = Buffer.from(provided);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      return res.status(401).json({ error: "Invalid secret." });
    }
    const body = (req.body ?? {}) as Record<string, any>;
    const discordChannelId = String(body.channelId ?? body.channel_id ?? "");
    const content = String(body.content ?? "").trim();
    const messageId = String(body.messageId ?? body.message_id ?? body.id ?? "");
    const author = body.author && typeof body.author === "object"
      ? body.author
      : { id: body.authorId, username: body.authorName, bot: body.bot };
    if (!/^\d{5,32}$/.test(discordChannelId) || !content) {
      return res.status(400).json({ error: "channelId and content are required." });
    }
    if (author?.bot) {
      return res.json({ ok: true, status: "ignored", detail: "Bot-originated message skipped to prevent loops." });
    }
    const db = await getDb();
    if (!db) return res.status(503).json({ error: "Database is unavailable." });
    try {
      const bridgeRows = await db
        .select()
        .from(discordBridges)
        .where(and(eq(discordBridges.discordChannelId, discordChannelId), eq(discordBridges.enabled, true)))
        .limit(1);
      const bridge = bridgeRows[0];
      if (!bridge) return res.json({ ok: true, status: "ignored", detail: "No enabled bridge for this Discord channel." });
      const convRows = await withServiceAccess(async () => await db
        .select()
        .from(conversations)
        .where(eq(conversations.channelId, bridge.channelId))
        .limit(1));
      const conv = convRows[0];
      if (!conv) return res.json({ ok: true, status: "ignored", detail: "No Commons conversation for the bridged channel." });
      let authorId: number | null = null;
      const discordUserId = String(author?.id ?? body.authorId ?? "");
      if (discordUserId) {
        const connRows = await withServiceAccess(async () => await db
          .select({ userId: discordConnections.userId })
          .from(discordConnections)
          .where(eq(discordConnections.discordUserId, discordUserId))
          .limit(1));
        authorId = connRows[0]?.userId ?? null;
      }
      if (!authorId) authorId = bridge.createdBy;
      await assertConversationWrite(db, conv.id, authorId, "user");
      const idempotencyKey = `discord:${discordChannelId}:${messageId || Date.now()}`.slice(0, 64);
      const existing = await withServiceAccess(async () => await db
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.idempotencyKey, idempotencyKey))
        .limit(1));
      if (existing[0]) return res.json({ ok: true, status: "ignored", detail: "Duplicate Discord event." });
      const [inserted] = await withServiceAccess(async () => await db.insert(messages).values({
        conversationId: conv.id,
        authorId,
        content: `[Discord] ${content}`.slice(0, 8000),
        contentFormat: "plain",
        messageType: "text",
        metadata: JSON.stringify({ source: "discord", discordChannelId, messageId: messageId || null, authorName: author?.username ?? null }),
        idempotencyKey,
        deliveryStatus: "sent",
      }).returning());
      return res.json({ ok: true, status: "processed", messageId: inserted.id });
    } catch (error) {
      if (error instanceof TRPCError) {
        return res.status(error.code === "FORBIDDEN" ? 403 : 400).json({ error: error.message });
      }
      return res.status(500).json({ error: "Discord inbound failed." });
    }
  });
}
