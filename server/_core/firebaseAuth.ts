import { createHash, randomBytes } from "node:crypto";
import type { Express, Request, Response } from "express";
import { and, eq, gt, isNull, isNotNull } from "drizzle-orm";
import { getDb, getUserByOpenId } from "../db";
import { recordAttempt } from "./rateLimit";
import { resolveClientIp } from "./clientIp";
import { setRetryAfterHeader } from "./retryAfter";
import { profiles, users } from "../../drizzle/schema";
import { issueSession, authenticateSession, revokeSession, revokeAllForUser, revokeAllSessionsOnPasswordChange, listSessions, sessionHash, revokeSessionById, clearCsrfCookies } from "./sessions";
import { recordAuditEvent } from "./auditLog";
import { currentSessionCookie, getSessionCookieName, getSessionCookieOptions } from "./cookies";
import { isValidUsername, normalizeUsername, passwordPolicyMessage } from "../../shared/password-policy";
import { admissionNumberError, isValidAdmissionNumber, normalizeAdmissionNumber } from "../../shared/admission-number";
import { isValidForm, normalizeForm } from "../../shared/registration";

// SESSION_TTL_MS moved to sessions.ts

type FirebaseError = Error & { firebaseCode?: string };
type FirebaseResponse = { idToken: string; localId: string; email?: string; displayName?: string; emailVerified?: boolean; providerId?: string };

function genericError(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ code, message });
}

/**
 * Shared counter, so the limit holds across instances and restarts (P3-03).
 *
 * H1: the IP comes from the Railway edge header when the deployment opts in,
 * never from a hop chain (see `clientIp.ts`).
 * H4: auth routes fail closed in production when the shared counter is down.
 * M1: a blocked attempt sets `Retry-After`.
 */
async function limited(req: Request, res: Response, key: string, max: number, windowMs: number): Promise<boolean> {
  const { ip } = resolveClientIp(req);
  // Store a hash of the IP in the shared counter so a raw client address is
  // never written to the rate_limit_counters table.
  const ipKey = createHash("sha256").update(ip).digest("hex").slice(0, 16);
  const result = await recordAttempt(`${key}:${ipKey}`, max, windowMs, { failClosed: true });
  if (result.ok) return false;
  setRetryAfterHeader(res, result.retryAfterMs);
  return true;
}

function accountKey(value: string) {
  return createHash("sha256").update(value.toLowerCase().trim()).digest("hex");
}

export function firebaseErrorCodeFromMessage(message?: string): string | undefined {
  const normalized = message?.trim() ?? "";
  if (/^api key not valid\b/i.test(normalized)) return "API_KEY_INVALID";
  return normalized.match(/^[A-Z][A-Z0-9_]+/)?.[0];
}

async function firebasePost<T>(method: string, body: Record<string, unknown>): Promise<T> {
  const apiKey = process.env.FIREBASE_WEB_API_KEY?.trim();
  if (!apiKey) {
    const error = new Error("Firebase Auth is not configured") as FirebaseError;
    error.firebaseCode = "AUTH_NOT_CONFIGURED";
    throw error;
  }
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/${method}?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
  if (!response.ok) {
    const error = new Error(payload.error?.message || "Firebase Auth request failed") as FirebaseError;
    error.firebaseCode = firebaseErrorCodeFromMessage(payload.error?.message);
    throw error;
  }
  return payload as T;
}


function publicUser(user: NonNullable<Awaited<ReturnType<typeof getUserByOpenId>>>) {
  return { id: user.id, openId: user.openId, name: user.name, email: user.email, loginMethod: user.loginMethod ?? "email/password", emailVerified: user.emailVerified, lastSignedIn: user.lastSignedIn.toISOString() };
}

async function resolveEmail(identifier: string): Promise<string | null> {
  if (identifier.includes("@")) return identifier.trim().toLowerCase();
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const row = await db.select({ email: users.email }).from(profiles).innerJoin(users, eq(users.id, profiles.userId)).where(eq(profiles.username, identifier.toLowerCase())).limit(1);
  return row[0]?.email?.toLowerCase() ?? null;
}

async function getOrCreateUser(
  uid: string,
  email: string,
  name?: string | null,
  loginMethod = "email/password",
  emailVerified = false,
) {
  let user = await getUserByOpenId(uid);
  if (user) {
    if (user.deletedAt) throw new Error("ACCOUNT_DELETED");
    const db = await getDb();
    if (db && user.emailVerified !== emailVerified) {
      await db.update(users).set({ emailVerified, updatedAt: new Date() }).where(eq(users.id, user.id));
      user = await getUserByOpenId(uid);
    }
    return user!;
  }
  const db = await getDb();
  if (!db) throw new Error("Database is unavailable");
  const deleted = await db.select({ id: users.id }).from(users).where(and(eq(users.email, email.toLowerCase()), isNotNull(users.deletedAt))).limit(1);
  if (deleted.length) throw new Error("ACCOUNT_DELETED");
  await db.insert(users).values({ openId: uid, name: name || null, email: email.toLowerCase(), loginMethod, emailVerified, lastSignedIn: new Date() });
  user = await getUserByOpenId(uid);
  if (!user) throw new Error("User mapping could not be saved");
  return user;
}


export function registerFirebaseAuthRoutes(app: Express) {
  app.post("/api/auth/register", async (req, res) => {
    if (await limited(req, res, "register", 6, 15 * 60_000)) return genericError(res, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    const username = typeof req.body?.username === "string" ? normalizeUsername(req.body.username) : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const admissionNumber = typeof req.body?.admissionNumber === "string" ? normalizeAdmissionNumber(req.body.admissionNumber) : "";
    const form = typeof req.body?.form === "string" ? normalizeForm(req.body.form) : "";
    if (!isValidUsername(username) || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return genericError(res, 400, "INVALID_INPUT", "Enter a valid username and email address.");
    }
    const passwordError = passwordPolicyMessage(password);
    if (passwordError) return genericError(res, 400, "PASSWORD_TOO_WEAK", passwordError);
    const admissionError = admissionNumberError(admissionNumber);
    if (admissionError) return genericError(res, 400, "INVALID_INPUT", admissionError);
    if (!isValidForm(form)) return genericError(res, 400, "INVALID_INPUT", "Choose a valid Form.");
    if (await limited(req, res, `register-account-${accountKey(email)}`, 4, 60 * 60_000)) return genericError(res, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    let firebase: FirebaseResponse | undefined;
    try {
      const db = await getDb();
      if (!db) throw new Error("Database is unavailable");
      const taken = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.username, username)).limit(1);
      if (taken.length) return genericError(res, 400, "INVALID_INPUT", "Registration could not be completed. Check your details.");
      const admissionTaken = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.admissionNumber, admissionNumber)).limit(1);
      if (admissionTaken.length) return genericError(res, 400, "INVALID_INPUT", "Registration could not be completed. Check your details.");
      const deleted = await db.select({ id: users.id }).from(users).where(and(eq(users.email, email), isNotNull(users.deletedAt))).limit(1);
      if (deleted.length) return genericError(res, 403, "ACCOUNT_DELETED", "This account cannot be recreated.");
      firebase = await firebasePost<FirebaseResponse>("accounts:signUp", { email, password, returnSecureToken: true });
      await db.transaction(async (tx) => {
        const [created] = await tx.insert(users).values({ openId: firebase!.localId, name: username, email, loginMethod: "email/password", emailVerified: false }).returning();
        await tx.insert(profiles).values({ userId: created.id, displayName: username, username, onboarded: false, admissionNumber, form });
      });
      try {
        await firebasePost("accounts:sendOobCode", { requestType: "VERIFY_EMAIL", idToken: firebase.idToken });
      } catch {
        // Account is created; sign-in will offer a verification resend.
      }
      res.status(201).json({ verificationRequired: true, message: "Account created. Check your email for a verification link." });
    } catch (error) {
      if (firebase?.idToken) {
        try { await firebasePost("accounts:delete", { idToken: firebase.idToken }); } catch { /* best-effort cleanup */ }
      }
      const code = (error as FirebaseError)?.firebaseCode;
      if (code === "EMAIL_EXISTS") return genericError(res, 409, "EMAIL_EXISTS", "An account already uses this email. Sign in or use Forgot password to recover it.");
      if (code === "INVALID_EMAIL") return genericError(res, 400, "INVALID_EMAIL", "Enter a valid email address.");
      if (code === "WEAK_PASSWORD" || code === "PASSWORD_POLICY_VIOLATION") return genericError(res, 400, "PASSWORD_TOO_WEAK", "Use at least 8 characters, including a lowercase letter, an uppercase letter, and a special symbol.");
      if (code === "OPERATION_NOT_ALLOWED") return genericError(res, 503, "AUTH_PROVIDER_DISABLED", "Email/password registration is not enabled yet. Please try again later.");
      if (code === "CONFIGURATION_NOT_FOUND" || code === "AUTH_NOT_CONFIGURED" || code === "API_KEY_INVALID" || code === "PROJECT_NOT_FOUND") {
        console.error("[Auth] Registration requires Firebase setup; provider code:", code);
        return genericError(res, 503, "AUTH_SETUP_REQUIRED", "Email/password authentication is not configured for the connected Firebase project. Enable the Email/Password provider and verify the app is using that project's Web API key.");
      }
      console.error("[Auth] Registration failed; provider code:", code || "database-or-network-error");
      genericError(res, 503, "AUTH_UNAVAILABLE", "Registration is temporarily unavailable. Try again later.");
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const identifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!identifier || identifier.length > 320 || !password || password.length > 256) return genericError(res, 400, "INVALID_INPUT", "Enter your username or email and password.");
    if (await limited(req, res, `login-account-${accountKey(identifier)}`, 10, 15 * 60_000) || await limited(req, res, "login-ip", 30, 15 * 60_000)) return genericError(res, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    try {
      const email = await resolveEmail(identifier);
      if (!email) return genericError(res, 401, "INVALID_CREDENTIALS", "Username/email or password is incorrect.");
      const result = await firebasePost<FirebaseResponse>("accounts:signInWithPassword", { email, password, returnSecureToken: true });
      const account = await firebasePost<{ users: Array<{ localId: string; email?: string; emailVerified?: boolean; displayName?: string }> }>("accounts:lookup", { idToken: result.idToken });
      const authAccount = account.users?.[0];
      if (!authAccount) return genericError(res, 401, "INVALID_CREDENTIALS", "Username/email or password is incorrect.");
      const accountEmail = (authAccount.email || result.email || email).toLowerCase();
      const emailVerified = !!authAccount.emailVerified;
      let user;
      try {
        user = await getOrCreateUser(authAccount.localId, accountEmail, authAccount.displayName, "email/password", emailVerified);
      } catch (error) {
        if ((error as Error)?.message === "ACCOUNT_DELETED") return genericError(res, 403, "ACCOUNT_DELETED", "This account has been deleted.");
        throw error;
      }
      // Compromised/locked accounts cannot sign in.
      if (user.compromisedAt || user.accountLocked) {
        void recordAuditEvent({ eventType: "auth.login", actorId: user.id, outcome: "denied", requestId: (req as { requestId?: string }).requestId ?? null, metadata: { reason: "account_locked" } });
        return genericError(res, 403, "ACCOUNT_LOCKED", "This account is locked. Contact support.");
      }
      // TOTP MFA check.
      const totpCode = typeof req.body?.totpCode === "string" ? req.body.totpCode.trim() : "";
      const dbForTotp = await getDb();
      if (dbForTotp) {
        const [u] = await dbForTotp.select({ totpSecret: users.totpSecret, totpEnabled: users.totpEnabled }).from(users).where(eq(users.id, user.id)).limit(1);
        if (u?.totpEnabled && u.totpSecret) {
          if (!totpCode) return genericError(res, 401, "TOTP_REQUIRED", "Enter your authenticator code.");
          const { verifyTotp } = await import("./totp");
          if (!verifyTotp(u.totpSecret, totpCode)) return genericError(res, 401, "INVALID_TOTP", "Invalid authenticator code.");
        }
      }
      // Phase 2 gate: no session until the address is proven. A fresh link is
      // sent at most three times an hour; a failed send never unlocks sign-in.
      if (!emailVerified) {
        if (!await limited(req, res, `verify-account-${accountKey(identifier)}`, 3, 60 * 60_000)) {
          try { await firebasePost("accounts:sendOobCode", { requestType: "VERIFY_EMAIL", idToken: result.idToken }); } catch { /* user can resend */ }
        }
        return genericError(
          res,
          403,
          "EMAIL_NOT_VERIFIED",
          "Verify your email before you sign in. Check your inbox for the verification link.",
        );
      }
      const sessionToken = await issueSession(req, res, user.id);
      res.json({ user: publicUser(user), sessionToken: req.headers["x-mangucodes-client"] === "native" ? sessionToken : undefined });
    } catch (error) {
      const code = (error as FirebaseError)?.firebaseCode;
      if (code === "EMAIL_NOT_FOUND" || code === "INVALID_EMAIL" || code === "INVALID_PASSWORD" || code === "INVALID_LOGIN_CREDENTIALS" || code === "USER_DISABLED") return genericError(res, 401, "INVALID_CREDENTIALS", "Username/email or password is incorrect.");
      if (code === "CONFIGURATION_NOT_FOUND" || code === "AUTH_NOT_CONFIGURED" || code === "API_KEY_INVALID" || code === "PROJECT_NOT_FOUND" || code === "OPERATION_NOT_ALLOWED") {
        console.error("[Auth] Email/password sign-in requires Firebase setup; provider code:", code);
        return genericError(res, 503, "AUTH_SETUP_REQUIRED", "Email/password authentication is not configured for the connected Firebase project. Enable the Email/Password provider and verify the app is using that project's Web API key.");
      }
      console.error("[Auth] Sign-in failed; provider code:", code || "network-or-runtime-error");
      genericError(res, 503, "AUTH_UNAVAILABLE", "Sign-in is temporarily unavailable. Try again later.");
    }
  });

  app.post("/api/auth/google", async (req, res) => {
    if (await limited(req, res, "google-login-ip", 30, 15 * 60_000)) return genericError(res, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    const googleIdToken = typeof req.body?.idToken === "string" ? req.body.idToken : "";
    if (googleIdToken.length < 100 || googleIdToken.length > 12_000) return genericError(res, 400, "INVALID_INPUT", "Google sign-in could not be completed. Try again.");
    try {
      const result = await firebasePost<FirebaseResponse>("accounts:signInWithIdp", {
        postBody: new URLSearchParams({ id_token: googleIdToken, providerId: "google.com" }).toString(),
        requestUri: "http://localhost",
        returnSecureToken: true,
      });
      if (!result.idToken || !result.localId || result.providerId !== "google.com") {
        return genericError(res, 401, "INVALID_CREDENTIALS", "Google sign-in could not be completed. Try again.");
      }
      const lookup = await firebasePost<{ users?: Array<{ localId: string; email?: string; emailVerified?: boolean; displayName?: string }> }>("accounts:lookup", { idToken: result.idToken });
      const firebaseUser = lookup.users?.[0];
      if (!firebaseUser || firebaseUser.localId !== result.localId || !firebaseUser.email || !firebaseUser.emailVerified) {
        return genericError(res, 401, "INVALID_CREDENTIALS", "Google sign-in could not be completed. Try again.");
      }
      let user;
      try {
        user = await getOrCreateUser(firebaseUser.localId, firebaseUser.email.toLowerCase(), firebaseUser.displayName, "Google", true);
      } catch (error) {
        if ((error as Error)?.message === "ACCOUNT_DELETED") return genericError(res, 403, "ACCOUNT_DELETED", "This account has been deleted.");
        throw error;
      }
      const sessionToken = await issueSession(req, res, user.id);
      res.json({ user: publicUser(user), sessionToken: req.headers["x-mangucodes-client"] === "native" ? sessionToken : undefined });
    } catch (error) {
      const code = (error as FirebaseError)?.firebaseCode;
      if (code === "INVALID_IDP_RESPONSE" || code === "INVALID_ID_TOKEN" || code === "EMAIL_EXISTS" || code === "FEDERATED_USER_ID_ALREADY_LINKED") {
        return genericError(res, 401, "INVALID_CREDENTIALS", "Google sign-in could not be completed. Try again.");
      }
      console.error("[Auth] Google sign-in failed; provider code:", code || "network-or-runtime-error");
      genericError(res, 503, "AUTH_UNAVAILABLE", "Google sign-in is temporarily unavailable. Try again later.");
    }
  });

  app.post("/api/auth/forgot-password", async (req, res) => {
    const identifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim().slice(0, 320) : "";
    if (!identifier) return genericError(res, 400, "INVALID_INPUT", "Enter your username or email.");
    if (await limited(req, res, `reset-account-${accountKey(identifier)}`, 3, 60 * 60_000) || await limited(req, res, "reset-ip", 15, 60 * 60_000)) return genericError(res, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    try {
      const email = await resolveEmail(identifier);
      if (email) await firebasePost("accounts:sendOobCode", { requestType: "PASSWORD_RESET", email });
    } catch { /* intentionally indistinguishable for unknown accounts */ }
    res.json({ message: "If an account matches those details, a password-reset email has been sent." });
  });

  app.post("/api/auth/verify-email", async (req, res) => {
    const oobCode = typeof req.body?.oobCode === "string" ? req.body.oobCode.trim() : (typeof req.query?.oobCode === "string" ? req.query.oobCode.trim() : "");
    if (!oobCode) return genericError(res, 400, "INVALID_INPUT", "Verification code is missing.");
    if (await limited(req, res, "verify-email-ip", 20, 15 * 60_000)) return genericError(res, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    try {
      const checked = await firebasePost<{ email?: string; requestType?: string }>("accounts:resetPassword", { oobCode });
      await firebasePost("accounts:update", { oobCode });
      const email = checked.email?.trim().toLowerCase();
      if (email) {
        const db = await getDb();
        if (db) await db.update(users).set({ emailVerified: true, updatedAt: new Date() }).where(and(eq(users.email, email), isNull(users.deletedAt)));
      }
      res.json({ verified: true });
    } catch (error) {
      const code = (error as { firebaseCode?: string })?.firebaseCode;
      if (code === "INVALID_OOB_CODE" || code === "EXPIRED_OOB_CODE") return genericError(res, 400, "INVALID_VERIFICATION", "This verification link is invalid or has expired.");
      console.error("[Auth] Email verification failed; provider code:", code || "runtime-error");
      genericError(res, 503, "AUTH_UNAVAILABLE", "Verification is temporarily unavailable. Try again later.");
    }
  });

  /**
   * Phase 2: resend the verification link. The answer is the same for a known
   * and an unknown address, so the endpoint cannot be used to find accounts.
   * Three requests an hour per account and ten per address are allowed.
   */
  app.post("/api/auth/resend-verification", async (req, res) => {
    const identifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim().slice(0, 320) : "";
    if (!identifier) return genericError(res, 400, "INVALID_INPUT", "Enter your username or email.");
    const accountLimited = await limited(req, res, `resend-verify-${accountKey(identifier)}`, 3, 60 * 60_000);
    const ipLimited = await limited(req, res, "resend-verify-ip", 10, 60 * 60_000);
    if (accountLimited || ipLimited) return genericError(res, 429, "RATE_LIMITED", "Too many attempts. Try again later.");
    try {
      const email = await resolveEmail(identifier);
      if (email) {
        const db = await getDb();
        const rows = db
          ? await db
              .select({ emailVerified: users.emailVerified })
              .from(users)
              .where(and(eq(users.email, email), isNull(users.deletedAt)))
              .limit(1)
          : [];
        if (rows[0] && !rows[0].emailVerified) {
          await firebasePost("accounts:sendOobCode", { requestType: "VERIFY_EMAIL", email });
        }
      }
    } catch {
      // Same answer for every case, including a provider failure.
    }
    res.json({ message: "If an account needs verification, a new link has been sent." });
  });

  app.post("/api/push/register", async (req, res) => {
    const token = bearerToken(req) || currentSessionCookie(req);
    if (!token) return res.status(401).json({ success: false });
    try {
      const result = await authenticateSession(token);
      if (!result) return res.status(401).json({ success: false });
      const pushToken = typeof req.body?.token === "string" ? req.body.token.trim() : "";
      const platform = typeof req.body?.platform === "string" ? req.body.platform.trim() : "unknown";
      if (pushToken.length < 10) return res.status(400).json({ success: false });
      const db = await getDb();
      if (!db) return res.status(503).json({ success: false });
      const { pushTokens } = await import("../../drizzle/schema");
      const { eq } = await import("drizzle-orm");
      const existing = await db.select().from(pushTokens).where(eq(pushTokens.token, pushToken)).limit(1);
      if (existing.length) {
        await db.update(pushTokens).set({ userId: result.user.id, platform, updatedAt: new Date() }).where(eq(pushTokens.token, pushToken));
      } else {
        await db.insert(pushTokens).values({ userId: result.user.id, token: pushToken, platform });
      }
      res.json({ success: true });
    } catch {
      res.status(503).json({ success: false });
    }
  });

  app.get("/api/auth/me", async (req, res) => {
    const token = bearerToken(req) || currentSessionCookie(req);
    if (!token) return res.status(401).json({ user: null });
    try {
      const result = await authenticateSession(token);
      if (!result) return res.status(401).json({ user: null });
      res.json({ user: publicUser(result.user) });
    } catch (error) {
      console.error("[Auth] Session lookup failed", error instanceof Error ? error.stack || error.message : error);
      res.status(503).json({ code: "AUTH_UNAVAILABLE", user: null });
    }
  });

  app.get("/api/auth/sessions", async (req, res) => {
    const token = bearerToken(req) || currentSessionCookie(req);
    if (!token) return res.status(401).json({ sessions: [] });
    try {
      const result = await authenticateSession(token);
      if (!result) return res.status(401).json({ sessions: [] });
      const sessions = await listSessions(result.user.id);
      res.json({ sessions });
    } catch {
      res.status(503).json({ code: "AUTH_UNAVAILABLE", sessions: [] });
    }
  });

  app.delete("/api/auth/sessions/:id", async (req, res) => {
    const token = bearerToken(req) || currentSessionCookie(req);
    if (!token) return res.status(401).json({ success: false });
    try {
      const result = await authenticateSession(token);
      if (!result) return res.status(401).json({ success: false });
      const ok = await revokeSessionById(result.user.id, Number(req.params.id));
      if (!ok) return res.status(404).json({ success: false });
      res.json({ success: true });
    } catch {
      res.status(503).json({ code: "AUTH_UNAVAILABLE" });
    }
  });

  app.post("/api/auth/logout-all", async (req, res) => {
    const token = bearerToken(req) || currentSessionCookie(req);
    if (!token) return res.status(401).json({ success: false });
    try {
      const result = await authenticateSession(token);
      if (!result) return res.status(401).json({ success: false });
      const count = await revokeAllForUser(result.user.id, result.tokenHash);
      void recordAuditEvent({ eventType: "auth.logout_all", actorId: result.user.id, outcome: "success", requestId: (req as { requestId?: string }).requestId ?? null, metadata: { revoked: count } });
      res.json({ success: true, revoked: count });
    } catch {
      res.status(503).json({ code: "AUTH_UNAVAILABLE" });
    }
  });

  app.post("/api/auth/password-changed", async (req, res) => {
    const token = bearerToken(req) || currentSessionCookie(req);
    if (!token) return res.status(401).json({ success: false });
    try {
      const result = await authenticateSession(token);
      if (!result) return res.status(401).json({ success: false });
      const count = await revokeAllSessionsOnPasswordChange(result.user.id);
      void recordAuditEvent({ eventType: "auth.password_changed", actorId: result.user.id, outcome: "success", requestId: (req as { requestId?: string }).requestId ?? null, metadata: { revoked: count } });
      res.clearCookie(getSessionCookieName(req), { ...getSessionCookieOptions(req), maxAge: 0 });
      clearCsrfCookies(req, res);
      res.json({ success: true, revoked: count });
    } catch {
      res.status(503).json({ code: "AUTH_UNAVAILABLE" });
    }
  });

  app.post("/api/auth/logout", async (req, res) => {
    const token = bearerToken(req) || currentSessionCookie(req);
    if (token) {
      try { await revokeSession(token); } catch { console.error("[Auth] Session revocation failed"); }
      void recordAuditEvent({ eventType: "auth.logout", outcome: "success", requestId: (req as { requestId?: string }).requestId ?? null });
    }
    res.clearCookie(getSessionCookieName(req), { ...getSessionCookieOptions(req), maxAge: 0 });
    clearCsrfCookies(req, res);
    res.json({ success: true });
  });
}

function bearerToken(req: Request): string | null {
  const value = req.headers.authorization;
  return value?.startsWith("Bearer ") ? value.slice(7).trim() || null : null;
}
