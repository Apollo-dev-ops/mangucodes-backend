import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, eq, gt, isNull, lt, or } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { GITHUB_NATIVE_REDIRECT_URI } from "../../shared/const";
import { isAllowedRequestOrigin, trustedExpoWebOrigins } from "./cors";
import {
  githubConnections,
  githubOAuthStates,
  projects,
} from "../../drizzle/schema";
import { getDb } from "../db";
// service: the OAuth hand-off and the "is this GitHub identity already linked"
// checks run before the caller is known, or look at another member's row.
import { withServiceAccess } from "./userScope";

const GITHUB_API = "https://api.github.com";
const GITHUB_API_VERSION = "2026-03-10";
const STATE_LIFETIME_MS = 10 * 60 * 1000;
const MAX_REPOSITORY_PAGES = 20;
const MAX_INSTALLATION_PAGES = 20;
const PAGE_SIZE = 50;
const ORGANIZATION_LOGIN = "mang-u-codes";

export type GithubInstallScope = "personal" | "organization";
export type GithubLaunchPlatform = "web" | "native";
export type GithubFlowPurpose = "connect" | "personal_install" | "organization_install";

export type GithubRepository = {
  id: string;
  installationId: string;
  owner: string;
  name: string;
  fullName: string;
  description: string | null;
  language: string | null;
  visibility: "public" | "private" | "internal";
  htmlUrl: string;
  permission: "admin" | "write" | "read" | "none";
  source: GithubInstallScope;
};

type GithubConfig = {
  clientId: string;
  clientSecret: string;
  appSlug: string;
  callbackUrl: string;
  encryptionKey: Buffer;
};

type GithubApiAccount = {
  id: number | string;
  login: string;
  type: "User" | "Organization" | string;
};

type GithubInstallation = {
  id: number | string;
  account: GithubApiAccount;
  repository_selection?: "all" | "selected";
};

type GithubApiRepository = {
  id: number | string;
  name: string;
  full_name: string;
  owner: { login: string };
  description: string | null;
  language: string | null;
  private: boolean;
  visibility?: string;
  html_url: string;
  permissions?: {
    admin?: boolean;
    push?: boolean;
    pull?: boolean;
  };
};

type GithubOAuthToken = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
  error?: string;
};

export class GithubProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "GithubProviderError";
  }
}

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function decodeEncryptionKey(): Buffer | null {
  const encoded = env("GITHUB_TOKEN_ENCRYPTION_KEY");
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  try {
    const key = Buffer.from(encoded, "base64");
    return key.length === 32 && key.toString("base64") === encoded ? key : null;
  } catch {
    return null;
  }
}

export function getGithubConfigurationStatus() {
  const missing: string[] = [];
  if (!env("GITHUB_APP_CLIENT_ID")) missing.push("GITHUB_APP_CLIENT_ID");
  if (!env("GITHUB_APP_CLIENT_SECRET")) missing.push("GITHUB_APP_CLIENT_SECRET");
  if (!env("GITHUB_APP_SLUG")) missing.push("GITHUB_APP_SLUG");
  if (!env("GITHUB_OAUTH_CALLBACK_URL")) missing.push("GITHUB_OAUTH_CALLBACK_URL");
  if (!decodeEncryptionKey()) missing.push("GITHUB_TOKEN_ENCRYPTION_KEY");
  return { configured: missing.length === 0, missing };
}

function requireGithubConfig(): GithubConfig {
  const status = getGithubConfigurationStatus();
  if (!status.configured) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "GitHub linking is not configured yet. Ask a project administrator to complete the GitHub setup.",
    });
  }
  const encryptionKey = decodeEncryptionKey();
  if (!encryptionKey) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "GitHub linking is not configured yet." });
  }
  return {
    clientId: env("GITHUB_APP_CLIENT_ID"),
    clientSecret: env("GITHUB_APP_CLIENT_SECRET"),
    appSlug: env("GITHUB_APP_SLUG"),
    callbackUrl: env("GITHUB_OAUTH_CALLBACK_URL"),
    encryptionKey,
  };
}

export function encryptGithubSecret(value: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("GitHub encryption key must be 32 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString("base64url")).join(".");
}

export function decryptGithubSecret(value: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("GitHub encryption key must be 32 bytes.");
  const [ivText, tagText, encryptedText, extra] = value.split(".");
  if (!ivText || !tagText || !encryptedText || extra !== undefined) {
    throw new Error("Encrypted GitHub value is malformed.");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export function hashGithubState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

export function createGithubPkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function createGithubAuthorizationUrl(state: string, challenge: string): string {
  const config = requireGithubConfig();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.callbackUrl);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "read:user read:org");
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("allow_signup", "false");
  return url.toString();
}

export function createGithubInstallUrl(state: string): string {
  const config = requireGithubConfig();
  if (!/^[a-z0-9-]{1,100}$/i.test(config.appSlug)) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The configured GitHub App slug is invalid." });
  }
  const url = new URL(`https://github.com/apps/${config.appSlug}/installations/new`);
  url.searchParams.set("state", state);
  return url.toString();
}

function getDatabase() {
  return getDb().then((db) => {
    if (!db) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "The account database is unavailable. Try again shortly." });
    return db;
  });
}

function safeReturnUrl(req: Request, platform: GithubLaunchPlatform): string {
  if (platform === "web") {
    const origin = req.headers.origin;
    if (!origin) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Open GitHub linking from the ManguCodes website." });
    }
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new TRPCError({ code: "BAD_REQUEST", message: "The ManguCodes return address is invalid." });
    }
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.origin !== origin || !isAllowedRequestOrigin(req, origin)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "The ManguCodes return address is invalid." });
    }
    return new URL("/settings", parsed.origin).toString();
  }
  return GITHUB_NATIVE_REDIRECT_URI;
}

function appendGithubResult(returnUrl: string, result: string, scope?: GithubInstallScope): string {
  const url = new URL(returnUrl);
  url.searchParams.set("github", result);
  if (scope) url.searchParams.set("githubScope", scope);
  return url.toString();
}

export async function startGithubConnect(userId: number, req: Request, platform: GithubLaunchPlatform) {
  requireGithubConfig();
  const db = await getDatabase();
  const returnUrl = safeReturnUrl(req, platform);
  const rawState = randomBytes(32).toString("base64url");
  const { verifier, challenge } = createGithubPkcePair();
  const config = requireGithubConfig();
  const now = new Date();
  await withServiceAccess(async () => {
    await db.delete(githubOAuthStates).where(lt(githubOAuthStates.expiresAt, now));
    await db.insert(githubOAuthStates).values({
      stateHash: hashGithubState(rawState),
      userId,
      purpose: "connect",
      encryptedCodeVerifier: encryptGithubSecret(verifier, config.encryptionKey),
      returnUrl,
      expiresAt: new Date(now.getTime() + STATE_LIFETIME_MS),
    });
  });
  return { url: createGithubAuthorizationUrl(rawState, challenge) };
}

export async function startGithubInstall(
  userId: number,
  req: Request,
  platform: GithubLaunchPlatform,
  scope: GithubInstallScope,
) {
  requireGithubConfig();
  const db = await getDatabase();
  const connections = await withServiceAccess(() =>
    db.select().from(githubConnections).where(eq(githubConnections.userId, userId)).limit(1),
  );
  if (!connections[0]) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Connect your GitHub account before installing the ManguCodes GitHub App." });
  }
  const rawState = randomBytes(32).toString("base64url");
  const now = new Date();
  await withServiceAccess(async () => {
    await db.delete(githubOAuthStates).where(lt(githubOAuthStates.expiresAt, now));
    await db.insert(githubOAuthStates).values({
      stateHash: hashGithubState(rawState),
      userId,
      purpose: scope === "personal" ? "personal_install" : "organization_install",
      encryptedCodeVerifier: null,
      returnUrl: appendGithubResult(safeReturnUrl(req, platform), "installed", scope),
      expiresAt: new Date(now.getTime() + STATE_LIFETIME_MS),
    });
  });
  return { url: createGithubInstallUrl(rawState) };
}

async function consumeGithubState(rawState: string) {
  if (!/^[A-Za-z0-9_-]{32,100}$/.test(rawState)) return null;
  const db = await getDatabase();
  const now = new Date();
  const hash = hashGithubState(rawState);
  return withServiceAccess(async () => {
    const rows = await db
      .select()
      .from(githubOAuthStates)
      .where(and(eq(githubOAuthStates.stateHash, hash), gt(githubOAuthStates.expiresAt, now), isNull(githubOAuthStates.consumedAt)))
      .limit(1);
    const state = rows[0];
    if (!state) return null;
    const result = await db
      .update(githubOAuthStates)
      .set({ consumedAt: now, encryptedCodeVerifier: null })
      .where(and(eq(githubOAuthStates.id, state.id), isNull(githubOAuthStates.consumedAt), gt(githubOAuthStates.expiresAt, now)));
    if (!result || (result.rowCount ?? 0) !== 1) return null;
    return state;
  });
}

async function exchangeGithubAuthorizationCode(code: string, verifier: string): Promise<GithubOAuthToken> {
  const config = requireGithubConfig();
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.callbackUrl,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = await response.json().catch(() => ({})) as GithubOAuthToken;
  if (!response.ok || typeof token.access_token !== "string" || !token.access_token || token.access_token.length > 4096 || /\s/.test(token.access_token) || token.error) {
    throw new GithubProviderError("GitHub authorization could not be completed.", response.status || 502);
  }
  return token;
}

async function githubRequest<T>(accessToken: string, path: string): Promise<T> {
  const url = new URL(path, GITHUB_API);
  if (url.origin !== GITHUB_API || !path.startsWith("/")) {
    throw new Error("Invalid internal GitHub API path.");
  }
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${accessToken}`,
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
    },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GithubProviderError("GitHub did not authorize this repository request.", response.status);
  }
  return body as T;
}

async function fetchGithubProfile(accessToken: string) {
  const profile = await githubRequest<{ id: number | string; login: string; avatar_url?: string | null }>(accessToken, "/user");
  const githubUserId = String(profile.id);
  if (!/^\d{1,32}$/.test(githubUserId) || !/^[A-Za-z0-9-]{1,39}$/.test(profile.login)) {
    throw new GithubProviderError("GitHub returned an invalid account profile.", 502);
  }
  let avatarUrl: string | null = null;
  if (profile.avatar_url) {
    try {
      const url = new URL(profile.avatar_url);
      if (url.protocol === "https:" && url.hostname === "avatars.githubusercontent.com") avatarUrl = url.toString();
    } catch {
      // Ignore provider-supplied avatar URLs outside the expected GitHub CDN.
    }
  }
  return { githubUserId, login: profile.login, avatarUrl };
}

function expiryFromToken(seconds: number | undefined): Date | null {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? new Date(Date.now() + seconds * 1000)
    : null;
}

export async function registerGithubRoutes(app: Express) {
  app.get("/api/github/oauth/callback", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const stateParam = typeof req.query.state === "string" ? req.query.state : "";
    let state;
    try {
      state = await consumeGithubState(stateParam);
    } catch {
      res.status(503).send("GitHub linking is temporarily unavailable. Return to ManguCodes and try again.");
      return;
    }
    if (!state || state.purpose !== "connect" || !state.encryptedCodeVerifier) {
      res.status(400).send("This GitHub connection request expired or was already used. Return to ManguCodes and try again.");
      return;
    }
    if (typeof req.query.error === "string") {
      res.redirect(303, appendGithubResult(state.returnUrl, "cancelled"));
      return;
    }
    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(code)) {
      res.redirect(303, appendGithubResult(state.returnUrl, "error"));
      return;
    }

    let unpersistedAccessToken: string | undefined;
    try {
      const config = requireGithubConfig();
      const verifier = decryptGithubSecret(state.encryptedCodeVerifier, config.encryptionKey);
      const token = await exchangeGithubAuthorizationCode(code, verifier);
      unpersistedAccessToken = token.access_token;
      const profile = await fetchGithubProfile(token.access_token!);
      const db = await getDatabase();
      const linkedAccount = await withServiceAccess(() =>
        db.select().from(githubConnections).where(eq(githubConnections.githubUserId, profile.githubUserId)).limit(1),
      );
      if (linkedAccount[0] && linkedAccount[0].userId !== state.userId) {
        await revokeGithubAuthorization(config, token.access_token!);
        unpersistedAccessToken = undefined;
        res.redirect(303, appendGithubResult(state.returnUrl, "already_linked"));
        return;
      }
      const currentConnection = await withServiceAccess(() =>
        db.select().from(githubConnections).where(eq(githubConnections.userId, state.userId)).limit(1),
      );
      if (currentConnection[0] && currentConnection[0].githubUserId !== profile.githubUserId) {
        await revokeGithubAuthorization(config, token.access_token!);
        unpersistedAccessToken = undefined;
        res.redirect(303, appendGithubResult(state.returnUrl, "unlink_first"));
        return;
      }
      const values = {
        userId: state.userId,
        githubUserId: profile.githubUserId,
        login: profile.login,
        avatarUrl: profile.avatarUrl,
        encryptedAccessToken: encryptGithubSecret(token.access_token!, config.encryptionKey),
        encryptedRefreshToken: token.refresh_token ? encryptGithubSecret(token.refresh_token, config.encryptionKey) : null,
        accessTokenExpiresAt: expiryFromToken(token.expires_in),
        refreshTokenExpiresAt: expiryFromToken(token.refresh_token_expires_in),
      };
      await withServiceAccess(async () => {
        if (currentConnection[0]) {
          await db.update(githubConnections).set(values).where(eq(githubConnections.id, currentConnection[0].id));
        } else {
          await db.insert(githubConnections).values(values);
        }
      });
      unpersistedAccessToken = undefined;
      res.redirect(303, appendGithubResult(state.returnUrl, "connected"));
    } catch {
      if (unpersistedAccessToken) {
        try {
          await revokeGithubAuthorization(requireGithubConfig(), unpersistedAccessToken);
        } catch {
          // Best-effort provider cleanup only.
        }
      }
      res.redirect(303, appendGithubResult(state.returnUrl, "error"));
    }
  });

  app.get("/api/github/install/callback", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const stateParam = typeof req.query.state === "string" ? req.query.state : "";
    let state;
    try {
      state = await consumeGithubState(stateParam);
    } catch {
      res.status(503).send("GitHub installation status is temporarily unavailable. Return to ManguCodes and try again.");
      return;
    }
    if (!state || (state.purpose !== "personal_install" && state.purpose !== "organization_install")) {
      res.status(400).send("This GitHub installation request expired or was already used. Return to ManguCodes and try again.");
      return;
    }
    const scope: GithubInstallScope = state.purpose === "personal_install" ? "personal" : "organization";
    const installationId = typeof req.query.installation_id === "string" ? req.query.installation_id : "";
    const setupAction = typeof req.query.setup_action === "string" ? req.query.setup_action : "";
    if (setupAction === "request" || !/^\d{1,32}$/.test(installationId)) {
      res.redirect(303, appendGithubResult(state.returnUrl, "approval_pending", scope));
      return;
    }

    try {
      const db = await getDatabase();
      const rows = await withServiceAccess(() =>
        db.select().from(githubConnections).where(eq(githubConnections.userId, state.userId)).limit(1),
      );
      if (!rows[0]) {
        res.redirect(303, appendGithubResult(state.returnUrl, "reconnect", scope));
        return;
      }
      const accessToken = await getValidGithubAccessToken(rows[0]);
      const installations = await listUserGithubInstallations(accessToken);
      const verified = installations.find((installation) => String(installation.id) === installationId);
      const accountMatches = verified && (scope === "organization"
        ? verified.account.type === "Organization" && verified.account.login.toLowerCase() === ORGANIZATION_LOGIN
        : verified.account.type === "User" && verified.account.login.toLowerCase() === rows[0].login.toLowerCase());
      if (!accountMatches) {
        // GitHub documents that installation_id on the setup URL can be spoofed; only
        // accept it after the linked user's token proves access to that installation.
        res.redirect(303, appendGithubResult(state.returnUrl, "approval_pending", scope));
        return;
      }
      res.redirect(303, appendGithubResult(state.returnUrl, "installed", scope));
    } catch {
      res.redirect(303, appendGithubResult(state.returnUrl, "error", scope));
    }
  });
}

async function revokeGithubAuthorization(config: GithubConfig, accessToken: string): Promise<void> {
  try {
    await fetch(`${GITHUB_API}/applications/${encodeURIComponent(config.clientId)}/grant`, {
      method: "DELETE",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
      },
      body: JSON.stringify({ access_token: accessToken }),
    });
  } catch {
    // Best-effort provider cleanup only; never hide the primary operation result.
  }
}

async function getValidGithubAccessToken(connection: typeof githubConnections.$inferSelect): Promise<string> {
  const config = requireGithubConfig();
  let accessToken: string;
  try {
    accessToken = decryptGithubSecret(connection.encryptedAccessToken, config.encryptionKey);
  } catch {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Your GitHub connection needs to be renewed. Disconnect and reconnect it in Settings." });
  }
  if (!connection.accessTokenExpiresAt || connection.accessTokenExpiresAt.getTime() > Date.now() + 60_000) {
    return accessToken;
  }
  if (!connection.encryptedRefreshToken || (connection.refreshTokenExpiresAt && connection.refreshTokenExpiresAt.getTime() <= Date.now())) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Your GitHub authorization expired. Reconnect GitHub in Settings." });
  }
  let refreshToken: string;
  try {
    refreshToken = decryptGithubSecret(connection.encryptedRefreshToken, config.encryptionKey);
  } catch {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Your GitHub connection needs to be renewed. Disconnect and reconnect it in Settings." });
  }
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = await response.json().catch(() => ({})) as GithubOAuthToken;
  if (!response.ok || typeof token.access_token !== "string" || !token.access_token || token.access_token.length > 4096 || /\s/.test(token.access_token)) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Your GitHub authorization expired. Reconnect GitHub in Settings." });
  }
  const refreshedAccessToken: string = token.access_token;
  const db = await getDatabase();
  await withServiceAccess(() =>
    db.update(githubConnections).set({
      encryptedAccessToken: encryptGithubSecret(refreshedAccessToken, config.encryptionKey),
      encryptedRefreshToken: token.refresh_token ? encryptGithubSecret(token.refresh_token, config.encryptionKey) : connection.encryptedRefreshToken,
      accessTokenExpiresAt: expiryFromToken(token.expires_in),
      refreshTokenExpiresAt: expiryFromToken(token.refresh_token_expires_in) ?? connection.refreshTokenExpiresAt,
    }).where(eq(githubConnections.id, connection.id)),
  );
  return refreshedAccessToken;
}

async function listUserGithubInstallations(accessToken: string): Promise<GithubInstallation[]> {
  const installations: GithubInstallation[] = [];
  for (let page = 1; page <= MAX_INSTALLATION_PAGES; page += 1) {
    const result = await githubRequest<{ installations: GithubInstallation[]; total_count: number }>(
      accessToken,
      `/user/installations?per_page=100&page=${page}`,
    );
    const batch = Array.isArray(result.installations) ? result.installations : [];
    installations.push(...batch);
    if (batch.length < 100 || page * 100 >= (result.total_count ?? 0)) break;
  }
  return installations;
}

function scopeInstallation(installations: GithubInstallation[], scope: GithubInstallScope, login: string) {
  const expectedLogin = scope === "organization" ? ORGANIZATION_LOGIN : login;
  const expectedType = scope === "organization" ? "Organization" : "User";
  return installations.find((installation) =>
    installation.account.type === expectedType &&
    installation.account.login.toLowerCase() === expectedLogin.toLowerCase(),
  );
}

function mapGithubRepository(repo: GithubApiRepository, installationId: string, source: GithubInstallScope): GithubRepository {
  const visibilityValue = (repo.visibility ?? (repo.private ? "private" : "public")).toLowerCase();
  const visibility = visibilityValue === "internal" ? "internal" : visibilityValue === "private" ? "private" : "public";
  let htmlUrl = "";
  try {
    const url = new URL(repo.html_url);
    if (url.protocol === "https:" && url.hostname === "github.com" && url.pathname.split("/").filter(Boolean).length === 2) {
      htmlUrl = url.toString();
    }
  } catch {
    // Invalid provider links are not returned to the client.
  }
  if (!htmlUrl || !/^\d{1,32}$/.test(String(repo.id))) {
    throw new GithubProviderError("GitHub returned invalid repository metadata.", 502);
  }
  const permissions = repo.permissions ?? {};
  const permission = permissions.admin ? "admin" : permissions.push ? "write" : permissions.pull ? "read" : "none";
  return {
    id: String(repo.id),
    installationId,
    owner: repo.owner.login,
    name: repo.name,
    fullName: repo.full_name,
    description: repo.description ?? null,
    language: repo.language ?? null,
    visibility,
    htmlUrl,
    permission,
    source,
  };
}

export async function getGithubConnectionStatus(userId: number) {
  const configuration = getGithubConfigurationStatus();
  const db = await getDatabase();
  const rows = await withServiceAccess(() =>
    db.select().from(githubConnections).where(eq(githubConnections.userId, userId)).limit(1),
  );
  const connection = rows[0];
  if (!connection) {
    return {
      configured: configuration.configured,
      missingConfiguration: configuration.missing,
      connected: false,
      githubLogin: null,
      avatarUrl: null,
      personalInstallation: false,
      organizationInstallation: false,
      organizationLogin: ORGANIZATION_LOGIN,
    };
  }
  if (!configuration.configured) {
    return {
      configured: false,
      missingConfiguration: configuration.missing,
      connected: true,
      githubLogin: connection.login,
      avatarUrl: connection.avatarUrl,
      personalInstallation: false,
      organizationInstallation: false,
      organizationLogin: ORGANIZATION_LOGIN,
    };
  }
  try {
    const accessToken = await getValidGithubAccessToken(connection);
    const installations = await listUserGithubInstallations(accessToken);
    return {
      configured: true,
      missingConfiguration: [],
      connected: true,
      githubLogin: connection.login,
      avatarUrl: connection.avatarUrl,
      personalInstallation: Boolean(scopeInstallation(installations, "personal", connection.login)),
      organizationInstallation: Boolean(scopeInstallation(installations, "organization", connection.login)),
      organizationLogin: ORGANIZATION_LOGIN,
    };
  } catch (error) {
    const needsReconnect = error instanceof TRPCError
      ? error.code === "PRECONDITION_FAILED"
      : error instanceof GithubProviderError && (error.status === 401 || error.status === 403);
    return {
      configured: configuration.configured,
      missingConfiguration: [],
      connected: true,
      githubLogin: connection.login,
      avatarUrl: connection.avatarUrl,
      personalInstallation: false,
      organizationInstallation: false,
      organizationLogin: ORGANIZATION_LOGIN,
      needsReconnect,
      providerUnavailable: !needsReconnect,
    };
  }
}

export async function listGithubRepositories(userId: number, scope: GithubInstallScope, page: number) {
  const configuration = getGithubConfigurationStatus();
  if (!configuration.configured) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "GitHub is not configured yet." });
  }
  const db = await getDatabase();
  const rows = await withServiceAccess(() =>
    db.select().from(githubConnections).where(eq(githubConnections.userId, userId)).limit(1),
  );
  const connection = rows[0];
  if (!connection) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Connect your GitHub account in Settings first." });
  const accessToken = await getValidGithubAccessToken(connection);
  const installations = await listUserGithubInstallations(accessToken);
  const installation = scopeInstallation(installations, scope, connection.login);
  if (!installation) {
    if (scope === "organization") {
      return listPublicOrganizationRepositories(page);
    }
    return { items: [], totalCount: 0, page, pageSize: PAGE_SIZE, hasMore: false, installationRequired: true };
  }
  const installationId = String(installation.id);
  const result = await githubRequest<{ total_count: number; repositories: GithubApiRepository[] }>(
    accessToken,
    `/user/installations/${installationId}/repositories?per_page=${PAGE_SIZE}&page=${page}`,
  );
  const items = (result.repositories ?? []).map((repo) => mapGithubRepository(repo, installationId, scope));
  return {
    items,
    totalCount: result.total_count ?? items.length,
    page,
    pageSize: PAGE_SIZE,
    hasMore: page * PAGE_SIZE < (result.total_count ?? items.length),
    installationRequired: false,
  };
}

async function listPublicOrganizationRepositories(page: number) {
  const url = new URL(`/orgs/${ORGANIZATION_LOGIN}/repos`, GITHUB_API);
  url.searchParams.set("type", "public");
  url.searchParams.set("sort", "updated");
  url.searchParams.set("per_page", String(PAGE_SIZE));
  url.searchParams.set("page", String(page));
  const response = await fetch(url, {
    headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": GITHUB_API_VERSION },
  });
  if (!response.ok) throw new GithubProviderError("Public organization repositories are temporarily unavailable.", response.status);
  const repositories = await response.json() as GithubApiRepository[];
  const items = repositories.map((repo) => mapGithubRepository(repo, "", "organization"));
  return {
    items,
    totalCount: Number(response.headers.get("x-total-count") ?? items.length),
    page,
    pageSize: PAGE_SIZE,
    hasMore: items.length === PAGE_SIZE,
    installationRequired: true,
  };
}

export async function getAccessibleGithubRepository(
  userId: number,
  scope: GithubInstallScope,
  installationId: string,
  repositoryId: string,
): Promise<GithubRepository> {
  if (!/^\d{1,32}$/.test(installationId) || !/^\d{1,32}$/.test(repositoryId)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Select a valid GitHub repository." });
  }
  const db = await getDatabase();
  const rows = await withServiceAccess(() =>
    db.select().from(githubConnections).where(eq(githubConnections.userId, userId)).limit(1),
  );
  const connection = rows[0];
  if (!connection) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Connect your GitHub account in Settings first." });
  const accessToken = await getValidGithubAccessToken(connection);
  const installations = await listUserGithubInstallations(accessToken);
  const installation = scopeInstallation(installations, scope, connection.login);
  if (!installation || String(installation.id) !== installationId) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This GitHub installation is not available to your connected account." });
  }
  for (let page = 1; page <= MAX_REPOSITORY_PAGES; page += 1) {
    const result = await githubRequest<{ total_count: number; repositories: GithubApiRepository[] }>(
      accessToken,
      `/user/installations/${installationId}/repositories?per_page=100&page=${page}`,
    );
    const repository = (result.repositories ?? []).find((repo) => String(repo.id) === repositoryId);
    if (repository) return mapGithubRepository(repository, installationId, scope);
    if (page * 100 >= (result.total_count ?? 0)) break;
  }
  throw new TRPCError({ code: "FORBIDDEN", message: "You do not have access to that repository through the selected GitHub installation." });
}

function isUnverifiedGithubRepositoryUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return ["github.com", "www.github.com"].includes(url.hostname.toLowerCase()) && url.pathname.split("/").filter(Boolean).length >= 2;
  } catch {
    return false;
  }
}

export function redactPrivateGithubProject<T extends { userId: number; githubRepoVisibility: string | null }>(project: T, viewerId: number | null): T {
  const privateRepository = project.githubRepoVisibility === "private" || project.githubRepoVisibility === "internal";
  const legacyGithubUrl = !project.githubRepoVisibility && isUnverifiedGithubRepositoryUrl((project as T & { repoUrl?: string | null }).repoUrl);
  if (!privateRepository && !legacyGithubUrl) return project;
  if (viewerId === project.userId) return project;
  return {
    ...project,
    repoUrl: null,
    githubRepoId: null,
    githubInstallationId: null,
    githubRepoSource: null,
    githubRepoOwner: null,
    githubRepoName: null,
    githubRepoVisibility: null,
    githubRepoDescription: null,
    githubRepoLanguage: null,
    githubRepoHtmlUrl: null,
  } as T;
}

export async function unlinkGithubAccount(userId: number) {
  const configStatus = getGithubConfigurationStatus();
  const db = await getDatabase();
  const rows = await withServiceAccess(() =>
    db.select().from(githubConnections).where(eq(githubConnections.userId, userId)).limit(1),
  );
  const connection = rows[0];
  if (!connection) return { disconnected: true, providerRevoked: true };

  let providerRevoked = false;
  if (configStatus.configured) {
    try {
      const config = requireGithubConfig();
      const accessToken = decryptGithubSecret(connection.encryptedAccessToken, config.encryptionKey);
      const response = await fetch(`https://api.github.com/applications/${encodeURIComponent(config.clientId)}/grant`, {
        method: "DELETE",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": GITHUB_API_VERSION,
        },
        body: JSON.stringify({ access_token: accessToken }),
      });
      providerRevoked = response.ok || response.status === 404;
    } catch {
      providerRevoked = false;
    }
  }

  await withServiceAccess(async () => await db.delete(githubConnections).where(eq(githubConnections.id, connection.id)));
  await db.update(projects).set({
    repoUrl: null,
    githubRepoId: null,
    githubInstallationId: null,
    githubRepoSource: null,
    githubRepoOwner: null,
    githubRepoName: null,
    githubRepoVisibility: null,
    githubRepoDescription: null,
    githubRepoLanguage: null,
    githubRepoHtmlUrl: null,
  }).where(and(
    eq(projects.userId, userId),
    or(
      eq(projects.githubRepoVisibility, "private"),
      eq(projects.githubRepoVisibility, "internal"),
    ),
  ));
  return { disconnected: true, providerRevoked };
}

type GithubActivityCommit = { sha: string; html_url?: string; commit?: { message?: string; author?: { name?: string; date?: string } }; author?: { login?: string } | null };
type GithubActivityBranch = { name: string; protected?: boolean; commit?: { sha?: string } };

type GithubRepositoryInfo = {
  full_name?: string;
  description?: string | null;
  default_branch?: string;
  visibility?: string;
  private?: boolean;
  stargazers_count?: number;
  open_issues_count?: number;
  pushed_at?: string | null;
  html_url?: string;
};

type GithubTeamInfo = { id: number; name: string; slug: string; privacy?: string; permission?: string; organization?: { login?: string } };

async function githubRawJson<T>(url: string, token: string | null): Promise<{ status: number; data: T | null }> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) return { status: response.status, data: null };
  return { status: response.status, data: (await response.json().catch(() => null)) as T | null };
}

async function optionalGithubUserToken(userId: number | null): Promise<string | null> {
  if (!userId) return null;
  if (!getGithubConfigurationStatus().configured) return null;
  const db = await getDatabase();
  const rows = await withServiceAccess(async () => await db.select().from(githubConnections).where(eq(githubConnections.userId, userId)).limit(1));
  if (!rows[0]) return null;
  return getValidGithubAccessToken(rows[0]);
}

/** Phase 7: live commits, branches and repository metadata for a linked project. */
export async function getGithubRepositoryActivity(userId: number | null, owner: string, repo: string) {
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repo) || owner === "." || repo === ".") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Enter a valid GitHub owner and repository name." });
  }
  const token = await optionalGithubUserToken(userId);
  const base = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const [info, commits, branches] = await Promise.all([
    githubRawJson<GithubRepositoryInfo>(base, token),
    githubRawJson<GithubActivityCommit[]>(`${base}/commits?per_page=10`, token),
    githubRawJson<GithubActivityBranch[]>(`${base}/branches?per_page=20`, token),
  ]);
  if (info.status === 404) {
    throw new TRPCError({ code: "NOT_FOUND", message: token ? "Repository not found or your GitHub account cannot see it." : "Repository not found. Connect GitHub to view private repositories." });
  }
  if (info.status === 401 || info.status === 403) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "GitHub refused this request. Reconnect GitHub in Connected services and grant repository access." });
  }
  if (info.status >= 500 || !info.data) {
    throw new TRPCError({ code: "BAD_GATEWAY", message: `GitHub returned ${info.status}. Try again later.` });
  }
  return {
    repository: {
      fullName: info.data.full_name ?? `${owner}/${repo}`,
      description: info.data.description ?? null,
      defaultBranch: info.data.default_branch ?? null,
      visibility: info.data.visibility ?? (info.data.private ? "private" : "public"),
      stars: info.data.stargazers_count ?? 0,
      openIssues: info.data.open_issues_count ?? 0,
      pushedAt: info.data.pushed_at ?? null,
      htmlUrl: info.data.html_url ?? `https://github.com/${owner}/${repo}`,
    },
    commits: (Array.isArray(commits.data) ? commits.data : []).slice(0, 10).map((item) => ({
      sha: String(item.sha ?? "").slice(0, 12),
      message: String(item.commit?.message ?? "").split("\n")[0].slice(0, 200),
      author: item.author?.login ?? item.commit?.author?.name ?? "Unknown",
      date: item.commit?.author?.date ?? null,
      url: item.html_url ?? null,
    })),
    branches: (Array.isArray(branches.data) ? branches.data : []).slice(0, 20).map((item) => ({
      name: item.name,
      protected: Boolean(item.protected),
      sha: String(item.commit?.sha ?? "").slice(0, 12),
    })),
  };
}

/** Phase 7: GitHub teams and organization repositories for the connected user. */
export async function getGithubTeams(userId: number) {
  if (!getGithubConfigurationStatus().configured) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "GitHub is not configured on this host." });
  }
  const db = await getDatabase();
  const rows = await withServiceAccess(async () => await db.select().from(githubConnections).where(eq(githubConnections.userId, userId)).limit(1));
  if (!rows[0]) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Connect GitHub in Connected services first." });
  const token = await getValidGithubAccessToken(rows[0]);
  const [teams, orgRepos] = await Promise.all([
    githubRawJson<GithubTeamInfo[]>(`${GITHUB_API}/user/teams?per_page=50`, token),
    githubRawJson<Array<{ full_name?: string; private?: boolean; description?: string | null; pushed_at?: string | null; html_url?: string }>>(`${GITHUB_API}/orgs/${ORGANIZATION_LOGIN}/repos?per_page=30&sort=updated`, token),
  ]);
  const scopeLimited = teams.status === 403 || orgRepos.status === 403;
  return {
    scopeLimited,
    note: scopeLimited
      ? "GitHub did not grant organization access. Reconnect GitHub in Connected services to approve the read:org scope."
      : null,
    teams: (Array.isArray(teams.data) ? teams.data : [])
      .filter((team) => !team.organization?.login || team.organization.login.toLowerCase() === ORGANIZATION_LOGIN)
      .map((team) => ({
        id: team.id,
        name: team.name,
        slug: team.slug,
        privacy: team.privacy ?? "closed",
        permission: team.permission ?? "read",
      })),
    orgRepositories: (Array.isArray(orgRepos.data) ? orgRepos.data : []).map((item) => ({
      fullName: item.full_name ?? "",
      private: Boolean(item.private),
      description: item.description ?? null,
      pushedAt: item.pushed_at ?? null,
      htmlUrl: item.html_url ?? null,
    })),
  };
}
