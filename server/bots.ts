import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import {
  botAuditLog,
  botEventQueue,
  botScopes,
  botTokens,
  bots,
  channels,
  commonsCommunities,
  commonsCommunityMembers,
  commonsProfiles,
  conversations,
  messages,
  moderationReports,
  users,
} from "../drizzle/schema";
import { getDb } from "./db";
// service: a bot files a report for the moderation queue, not as its own row.
import { withServiceAccess } from "./_core/userScope";
import { ENV } from "./_core/env";
type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export const BOT_SCOPES = {
  MOD_READ_REPORTS: "mod.read_reports",
  MOD_RESOLVE_REPORTS: "mod.resolve_reports",
  MOD_DELETE_MESSAGE: "mod.delete_message",
  MOD_MUTE_MEMBER: "mod.mute_member",
  MOD_WARN_MEMBER: "mod.warn_member",
  INT_POST_MESSAGE: "int.post_message",
  INT_READ_PUBLIC_CHANNELS: "int.read_public_channels",
  INT_RECEIVE_WEBHOOK: "int.receive_webhook",
} as const;

export type BotScopeName = (typeof BOT_SCOPES)[keyof typeof BOT_SCOPES];

export const ALL_BOT_SCOPES: BotScopeName[] = Object.values(BOT_SCOPES);

const ADMIN_SCOPES = new Set(["admin.delete_community", "admin.change_roles", "admin.read_private_dms"]);

/** True when the scope is an admin-only scope a bot must never receive. */
export function isAdminScope(scope: string): boolean {
  return ADMIN_SCOPES.has(scope) || scope.startsWith("admin.");
}

export type BotContext = {
  botId: number;
  userId: number;
  name: string;
  enabled: boolean;
  scopes: Map<number, Set<string>>; // communityId -> set of scopes
};

/** Hash a raw bot token the same way sessions are hashed. */
export function hashBotToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Generate a new raw bot token. Shown once at creation. */
export function generateBotToken(): string {
  return `bot_${randomBytes(32).toString("hex")}`;
}

/** Create a bot user + bot row + first token. Returns the raw token (shown once). */
export async function createBot(input: { name: string; createdBy: number }): Promise<{ botId: number; userId: number; token: string }> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available.");
  const openId = `bot:${randomBytes(16).toString("hex")}`;
  const [userRow] = await db
    .insert(users)
    .values({ openId, name: input.name, role: "user", isBot: true })
    .returning();
  const [botRow] = await db
    .insert(bots)
    .values({ userId: userRow.id, name: input.name, enabled: true })
    .returning();
  // Bot commons profile (hidden from public member lists by default).
  const baseUsername = input.name.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 30) || `bot${botRow.id}`;
  let username = baseUsername;
  const taken = await withServiceAccess(async () => await db.select().from(commonsProfiles).where(eq(commonsProfiles.username, username)).limit(1));
  if (taken.length) username = `${baseUsername}${botRow.id}`.slice(0, 40);
  await withServiceAccess(async () => await db.insert(commonsProfiles).values({ userId: userRow.id, username, bio: "Automated bot." }));
  const raw = generateBotToken();
  await db.insert(botTokens).values({ botId: botRow.id, tokenHash: hashBotToken(raw) });
  await writeAudit(db, botRow.id, null, "bot.created", "bot", botRow.id, `created by user ${input.createdBy}`);
  return { botId: botRow.id, userId: userRow.id, token: raw };
}

export async function getBotByToken(rawToken: string): Promise<BotContext | null> {
  const db = await getDb();
  if (!db) return null;
  const hash = hashBotToken(rawToken);
  const rows = await db
    .select({ bot: bots, user: users })
    .from(botTokens)
    .innerJoin(bots, eq(botTokens.botId, bots.id))
    .innerJoin(users, eq(bots.userId, users.id))
    .where(and(eq(botTokens.tokenHash, hash), isNull(botTokens.revokedAt)))
    .limit(1);
  if (!rows[0]) return null;
  const { bot, user } = rows[0];
  if (!bot.enabled || !user.isBot) return null;
  const scopeRows = await db.select().from(botScopes).where(eq(botScopes.botId, bot.id));
  const scopes = new Map<number, Set<string>>();
  for (const s of scopeRows) {
    if (!scopes.has(s.communityId)) scopes.set(s.communityId, new Set());
    scopes.get(s.communityId)!.add(s.scope);
  }
  return { botId: bot.id, userId: user.id, name: bot.name, enabled: bot.enabled, scopes };
}

export async function revokeToken(botId: number, tokenHash?: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const condition = tokenHash ? and(eq(botTokens.botId, botId), eq(botTokens.tokenHash, tokenHash)) : eq(botTokens.botId, botId);
  await db.update(botTokens).set({ revokedAt: new Date() }).where(condition);
}

export async function disableBot(botId: number, reason: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(bots).set({ enabled: false, updatedAt: new Date() }).where(eq(bots.id, botId));
  await writeAudit(db, botId, null, "bot.disabled", "bot", botId, reason);
}

export async function updateBot(botId: number, patch: { name?: string; enabled?: boolean }): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.enabled !== undefined) set.enabled = patch.enabled;
  await db.update(bots).set(set).where(eq(bots.id, botId));
}

/** Grant a scope to a bot in a community. Admin-only scopes are rejected. */
export async function grantScope(input: { botId: number; communityId: number; scope: string; grantedBy: number }): Promise<{ ok: boolean; reason?: string }> {
  if (isAdminScope(input.scope)) return { ok: false, reason: "Admin scopes cannot be granted to bots." };
  const db = await getDb();
  if (!db) return { ok: false, reason: "Database unavailable." };
  // verify community exists and bots enabled
  const comm = await withServiceAccess(async () => await db.select().from(commonsCommunities).where(eq(commonsCommunities.id, input.communityId)).limit(1));
  if (!comm[0]) return { ok: false, reason: "Community not found." };
  if (!comm[0].botsEnabled) return { ok: false, reason: "Bots disabled in this community." };
  // verify grantor is owner/admin of community
  const member = await withServiceAccess(async () => await db
    .select()
    .from(commonsCommunityMembers)
    .where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, input.grantedBy)))
    .limit(1));
  const role = member[0]?.role;
  if (!role || (role !== "owner" && role !== "admin")) return { ok: false, reason: "Only owners or admins can grant scopes." };
  await db.insert(botScopes).values({
    botId: input.botId,
    communityId: input.communityId,
    scope: input.scope,
    grantedBy: input.grantedBy,
  });
  await writeAudit(db, input.botId, input.communityId, "scope.granted", "scope", null, `${input.scope} by ${input.grantedBy}`);
  return { ok: true };
}

export async function canManageCommunity(userId: number, communityId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const member = await withServiceAccess(async () => await db
    .select({ role: commonsCommunityMembers.role })
    .from(commonsCommunityMembers)
    .where(and(eq(commonsCommunityMembers.communityId, communityId), eq(commonsCommunityMembers.userId, userId)))
    .limit(1));
  const role = member[0]?.role;
  return role === "owner" || role === "admin";
}

export async function revokeScope(input: { botId: number; communityId: number; scope: string; revokedBy: number }): Promise<{ ok: boolean; reason?: string }> {
  const db = await getDb();
  if (!db) return { ok: false, reason: "Database unavailable." };
  if (!(await canManageCommunity(input.revokedBy, input.communityId))) {
    return { ok: false, reason: "Only owners or admins can revoke scopes." };
  }
  await db
    .delete(botScopes)
    .where(and(eq(botScopes.botId, input.botId), eq(botScopes.communityId, input.communityId), eq(botScopes.scope, input.scope)));
  await writeAudit(db, input.botId, input.communityId, "scope.revoked", "scope", null, `${input.scope} by ${input.revokedBy}`);
  return { ok: true };
}

export function hasScope(ctx: BotContext, communityId: number, scope: string): boolean {
  const set = ctx.scopes.get(communityId);
  return !!set && set.has(scope);
}

export async function writeAudit(
  db: Db,
  botId: number,
  communityId: number | null,
  action: string,
  targetType: string | null,
  targetId: number | null,
  reason: string | null,
  metadata?: unknown,
): Promise<void> {
  try {
    await db.insert(botAuditLog).values({
      botId,
      communityId: communityId ?? undefined,
      action,
      targetType: targetType ?? undefined,
      targetId: targetId ?? undefined,
      reason: reason ?? undefined,
      metadata: metadata ?? null,
    });
  } catch (e) {
    console.warn("[bots] audit write failed", e instanceof Error ? e.message : e);
  }
}

export async function listAuditLog(botId: number, communityId?: number, limit = 50): Promise<any[]> {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(botAuditLog.botId, botId)];
  if (communityId) conditions.push(eq(botAuditLog.communityId, communityId));
  return db.select().from(botAuditLog).where(and(...conditions)).orderBy(sql`${botAuditLog.createdAt} desc`).limit(limit);
}

/* ------------------------------------------------------------------ Rate limits */

type Bucket = { count: number; resetAt: number };

const perBotMinute = new Map<number, Bucket>();
const perBotHour = new Map<number, Bucket>();
const perBotDay = new Map<number, Bucket>();
const perChannelMinute = new Map<number, Bucket>();
const perMemberAction = new Map<string, Bucket>();

function bump(map: Map<any, Bucket>, key: any, windowMs: number, limit: number): boolean {
  const now = Date.now();
  const b = map.get(key);
  if (!b || now >= b.resetAt) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (b.count >= limit) return false;
  b.count += 1;
  return true;
}

export const BOT_LIMITS = {
  perBotMinute: 30,
  perBotHour: 500,
  perBotDay: 5000,
  perChannelMinute: 10,
  perMemberPerDay: 3,
};

export function checkBotRateLimit(botId: number, channelId?: number, memberId?: number): { ok: boolean; reason?: string } {
  if (!bump(perBotMinute, botId, 60_000, BOT_LIMITS.perBotMinute)) return { ok: false, reason: "bot minute limit" };
  if (!bump(perBotHour, botId, 3_600_000, BOT_LIMITS.perBotHour)) return { ok: false, reason: "bot hour limit" };
  if (!bump(perBotDay, botId, 86_400_000, BOT_LIMITS.perBotDay)) return { ok: false, reason: "bot day limit" };
  if (channelId !== undefined && !bump(perChannelMinute, channelId, 60_000, BOT_LIMITS.perChannelMinute)) return { ok: false, reason: "channel minute limit" };
  if (memberId !== undefined) {
    const key = `${botId}:${memberId}`;
    if (!bump(perMemberAction, key, 86_400_000, BOT_LIMITS.perMemberPerDay)) return { ok: false, reason: "member action limit" };
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ Kill switch / failure tracking */

const failureTracker = new Map<number, { count: number; resetAt: number }>();

export function recordBotFailure(botId: number): boolean {
  const now = Date.now();
  const t = failureTracker.get(botId);
  if (!t || now >= t.resetAt) {
    failureTracker.set(botId, { count: 1, resetAt: now + 300_000 });
    return false;
  }
  t.count += 1;
  if (t.count >= 10) {
    // auto-disable
    void disableBot(botId, "auto-disabled after 10 failures in 5 minutes");
    return true;
  }
  return false;
}

export async function isCommunityBotsEnabled(communityId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const rows = await withServiceAccess(async () => await db.select({ botsEnabled: commonsCommunities.botsEnabled }).from(commonsCommunities).where(eq(commonsCommunities.id, communityId)).limit(1));
  return rows[0]?.botsEnabled ?? false;
}

/* ------------------------------------------------------------------ Event queue */

export async function enqueueEvent(eventType: string, payload: unknown): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.insert(botEventQueue).values({ eventType, payload, status: "pending" }).returning();
  return row?.id ?? null;
}

export async function listPendingEvents(limit = 50): Promise<any[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(botEventQueue).where(eq(botEventQueue.status, "pending")).orderBy(sql`${botEventQueue.createdAt} asc`).limit(limit);
}

export async function markEvent(id: number, status: "processing" | "done" | "deferred" | "failed"): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.update(botEventQueue).set({ status, processedAt: new Date() }).where(eq(botEventQueue.id, id));
}

/* ------------------------------------------------------------------ Freebuff AI */

export type FreebuffClassifyResult = {
  scores: Record<string, number>;
  model: string;
  latencyMs: number;
} | null;

const FREEBUFF_TIMEOUT_MS = 5000;

export async function freebuffClassify(input: {
  text: string;
  labels: string[];
  context?: { communityId?: number; channelId?: number; messageId?: number };
}): Promise<FreebuffClassifyResult> {
  const url = ENV.freebuffAiUrl;
  const key = ENV.freebuffAiKey;
  if (!url || !key) return null;
  const body = {
    task: "classify",
    text: input.text.slice(0, 4000),
    labels: input.labels,
    context: input.context ?? {},
  };
  const attempt = async (): Promise<FreebuffClassifyResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FREEBUFF_TIMEOUT_MS);
    const start = Date.now();
    try {
      const res = await fetch(`${url}/v1/assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const json: any = await res.json();
      const latencyMs = Date.now() - start;
      return { scores: json.scores ?? {}, model: json.model ?? "unknown", latencyMs };
    } catch {
      clearTimeout(timer);
      return null;
    }
  };
  let result = await attempt();
  if (!result) {
    await new Promise((r) => setTimeout(r, 1000));
    result = await attempt();
  }
  return result;
}

/* ------------------------------------------------------------------ Spam filter bot logic */

export type SpamDecision = {
  action: "delete" | "report" | "none";
  label: string | null;
  score: number | null;
  blocked?: boolean;
  reason?: string;
};

const SEVERITY = ["clean", "spam", "abuse"] as const;
function severityRank(label: string): number {
  const idx = SEVERITY.indexOf(label as any);
  return idx < 0 ? 0 : idx;
}

export async function classifySpam(input: {
  botId: number;
  communityId: number;
  channelId: number;
  messageId: number;
  text: string;
  thresholds: Record<string, number>;
  mapping: Record<string, "delete" | "report">;
}): Promise<SpamDecision> {
  const rl = checkBotRateLimit(input.botId, input.channelId);
  if (!rl.ok) {
    const db = await getDb();
    if (db) await writeAudit(db, input.botId, input.communityId, "blocked_by_limit", "message", input.messageId, rl.reason ?? "rate limit");
    return { action: "none", label: null, score: null, blocked: true, reason: rl.reason };
  }
  const ai = await freebuffClassify({ text: input.text, labels: ["spam", "abuse", "clean"], context: { communityId: input.communityId, channelId: input.channelId, messageId: input.messageId } });
  if (!ai) {
    // rules only: no action
    return { action: "none", label: null, score: null, reason: "ai unavailable; rules only" };
  }
  // candidate labels
  const candidates: { label: string; score: number }[] = [];
  for (const [label, threshold] of Object.entries(input.thresholds)) {
    const score = ai.scores[label];
    if (typeof score === "number" && score >= threshold) candidates.push({ label, score });
  }
  if (candidates.length === 0) return { action: "none", label: null, score: null };
  let chosen = candidates[0];
  if (candidates.length > 1) {
    // highest score, tie -> more severe
    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return severityRank(b.label) - severityRank(a.label);
    });
    chosen = candidates[0];
  }
  const mapped = input.mapping[chosen.label];
  if (!mapped) return { action: "none", label: chosen.label, score: chosen.score };
  // human-in-the-loop: auto-delete requires review within 24h; we still act but log.
  const db = await getDb();
  if (db) {
    await writeAudit(db, input.botId, input.communityId, `spam.${mapped}`, "message", input.messageId, `label=${chosen.label} score=${chosen.score} model=${ai.model}`, { scores: ai.scores, model: ai.model, latencyMs: ai.latencyMs });
  }
  return { action: mapped, label: chosen.label, score: chosen.score };
}

/* ------------------------------------------------------------------ Webhook verify */

export function verifyWebhookSignature(secret: string, body: string, signature: string): boolean {
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  try {
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(signature, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}


/* ------------------------------------------------------------------ Event worker */

export type ProcessResult = { processed: number; deferred: number; failed: number };

export async function processPendingEvents(limit = 50): Promise<ProcessResult> {
  const db = await getDb();
  const result: ProcessResult = { processed: 0, deferred: 0, failed: 0 };
  if (!db) return result;
  const events = await listPendingEvents(limit);
  for (const ev of events) {
    if (ev.eventType !== "message.created") {
      await markEvent(ev.id, "done");
      result.processed += 1;
      continue;
    }
    const payload = ev.payload as { messageId: number; conversationId: number; authorId: number; content: string };
    await markEvent(ev.id, "processing");
    try {
      // resolve community
      const convRows = await withServiceAccess(async () => await db.select().from(conversations).where(eq(conversations.id, payload.conversationId)).limit(1));
      const conv = convRows[0];
      let communityId: number | null = null;
      let channelId: number | null = null;
      if (conv?.channelId) {
        channelId = conv.channelId;
        const chRows = await withServiceAccess(async () => await db.select().from(channels).where(eq(channels.id, conv.channelId as number)).limit(1));
        communityId = chRows[0]?.communityId ?? null;
      }
      if (!communityId) {
        await markEvent(ev.id, "done");
        result.processed += 1;
        continue;
      }
      // community bots enabled?
      const enabled = await isCommunityBotsEnabled(communityId);
      if (!enabled) {
        await markEvent(ev.id, "done");
        result.processed += 1;
        continue;
      }
      // find bots bound to this community with mod.delete_message or mod.read_reports scope
      const scopeRows = await db.select().from(botScopes).where(eq(botScopes.communityId, communityId));
      const botIds = Array.from(new Set(scopeRows.map((s) => s.botId)));
      for (const botId of botIds) {
        // get bot user id
        const botRows = await db.select().from(bots).where(eq(bots.id, botId)).limit(1);
        const bot = botRows[0];
        if (!bot || !bot.enabled) continue;
        const bs = await db.select().from(botScopes).where(and(eq(botScopes.botId, botId), eq(botScopes.communityId, communityId)));
        const scopeSet = new Set(bs.map((s) => s.scope));
        if (!scopeSet.has("mod.delete_message") && !scopeSet.has("mod.read_reports")) continue;
        // thresholds default
        const thresholds = { spam: 0.8, abuse: 0.7 };
        const mapping: Record<string, "delete" | "report"> = {};
        if (scopeSet.has("mod.delete_message")) mapping.spam = "delete";
        if (scopeSet.has("mod.read_reports")) mapping.abuse = "report";
        // author must not be moderator/admin
        const memberRows = await withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, communityId), eq(commonsCommunityMembers.userId, payload.authorId))).limit(1));
        const role = memberRows[0]?.role;
        if (role === "owner" || role === "admin" || role === "moderator") continue;
        const decision = await classifySpam({
          botId,
          communityId,
          channelId: channelId ?? 0,
          messageId: payload.messageId,
          text: payload.content,
          thresholds,
          mapping,
        });
        if (decision.blocked) continue;
        if (decision.action === "delete") {
          await withServiceAccess(async () => await db.update(messages).set({ deletedAt: new Date(), content: "" }).where(eq(messages.id, payload.messageId)));
          await writeAudit(db, botId, communityId, "message.deleted", "message", payload.messageId, `spam score=${decision.score}`);
        } else if (decision.action === "report") {
          await withServiceAccess(async () => await db.insert(moderationReports).values({ reporterId: bot.userId, targetType: "message", targetId: payload.messageId, reason: `Bot flagged: ${decision.label} (${decision.score})` }));
          await writeAudit(db, botId, communityId, "message.reported", "message", payload.messageId, `abuse score=${decision.score}`);
        }
      }
      await markEvent(ev.id, "done");
      result.processed += 1;
    } catch (e) {
      console.warn("[bots] event processing failed", e instanceof Error ? e.message : e);
      await markEvent(ev.id, "failed");

      result.failed += 1;
    }
  }
  return result;
}
