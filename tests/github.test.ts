import { createHash } from "node:crypto";
import type { Express, Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../server/db", () => ({ getDb: vi.fn() }));

import { getDb } from "../server/db";
import {
  createGithubAuthorizationUrl,
  createGithubPkcePair,
  decryptGithubSecret,
  encryptGithubSecret,
  getAccessibleGithubRepository,
  getGithubConnectionStatus,
  hashGithubState,
  redactPrivateGithubProject,
  registerGithubRoutes,
  startGithubConnect,
  unlinkGithubAccount,
} from "../server/_core/github";

const encryptionKey = Buffer.alloc(32, 7);
const encryptionKeyBase64 = encryptionKey.toString("base64");

type FakeDb = {
  select: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
};

function mockDb(selectResults: unknown[][]): FakeDb {
  let nextResult = 0;
  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => selectResults[nextResult++] ?? []),
        })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(async () => ({ rowCount: 1 })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(async () => undefined),
    })),
  };
}

function fakeResponse() {
  const response = {
    setHeader: vi.fn(),
    status: vi.fn(function status() { return response; }),
    send: vi.fn(function send() { return response; }),
    redirect: vi.fn(function redirect() { return response; }),
  };
  return response;
}

async function routeHandlers() {
  const handlers: Record<string, (req: Request, res: Response) => Promise<void>> = {};
  const app = {
    get: vi.fn((path: string, handler: (req: Request, res: Response) => Promise<void>) => {
      handlers[path] = handler;
      return app;
    }),
  };
  await registerGithubRoutes(app as unknown as Express);
  return handlers;
}

function stubGithubEnvironment() {
  vi.stubEnv("GITHUB_APP_CLIENT_ID", "test-client-id");
  vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv("GITHUB_APP_SLUG", "mangucodes-test");
  vi.stubEnv("GITHUB_OAUTH_CALLBACK_URL", "https://mangucodes.example.test/api/github/oauth/callback");
  vi.stubEnv("GITHUB_TOKEN_ENCRYPTION_KEY", encryptionKeyBase64);
  vi.stubEnv("EXPO_WEB_PREVIEW_URL", "https://8328-preview.example.test");
  vi.stubEnv("EXPO_PACKAGER_PROXY_URL", "");
}

beforeEach(() => {
  stubGithubEnvironment();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GitHub security helpers", () => {
  it("encrypts credentials with authenticated encryption and rejects tampering", () => {
    const first = encryptGithubSecret("provider-secret", encryptionKey);
    const second = encryptGithubSecret("provider-secret", encryptionKey);
    expect(first).not.toBe(second);
    expect(decryptGithubSecret(first, encryptionKey)).toBe("provider-secret");
    const parts = first.split(".");
    parts[2] = `${parts[2]?.slice(0, -1)}${parts[2]?.endsWith("A") ? "B" : "A"}`;
    expect(() => decryptGithubSecret(parts.join("."), encryptionKey)).toThrow();
  });

  it("creates an S256 PKCE pair and requests no broad repository OAuth scopes", () => {
    const { verifier, challenge } = createGithubPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const url = new URL(createGithubAuthorizationUrl("random-one-use-state-value-123456", challenge));
    expect(url.searchParams.get("scope")).toBe("read:user read:org");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(challenge);
    expect(url.searchParams.get("scope")).not.toContain("repo");
    expect(hashGithubState("same-state")).toBe(hashGithubState("same-state"));
  });

  it("rejects untrusted web return origins before persisting a flow", async () => {
    const db = mockDb([]);
    vi.mocked(getDb).mockResolvedValue(db as never);
    await expect(startGithubConnect(2, { headers: { origin: "https://attacker.example.test" } } as Request, "web"))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("redacts private, internal, and unverified legacy GitHub links from non-owners", () => {
    const privateProject = {
      id: 1,
      userId: 7,
      repoUrl: "https://github.com/secret-owner/private-repo",
      githubRepoVisibility: "private",
      githubRepoId: "123",
      githubInstallationId: "456",
      githubRepoSource: "personal",
      githubRepoOwner: "secret-owner",
      githubRepoName: "private-repo",
      githubRepoDescription: "confidential project",
      githubRepoLanguage: "TypeScript",
      githubRepoHtmlUrl: "https://github.com/secret-owner/private-repo",
    };
    const forOwner = redactPrivateGithubProject(privateProject, 7);
    expect(forOwner.githubRepoId).toBe("123");
    const forOtherUser = redactPrivateGithubProject(privateProject, 9);
    expect(forOtherUser).toMatchObject({
      repoUrl: null,
      githubRepoId: null,
      githubInstallationId: null,
      githubRepoSource: null,
      githubRepoOwner: null,
      githubRepoName: null,
      githubRepoDescription: null,
      githubRepoLanguage: null,
      githubRepoHtmlUrl: null,
    });

    const internalProject = { ...privateProject, githubRepoVisibility: "internal" };
    expect(redactPrivateGithubProject(internalProject, null).repoUrl).toBeNull();
    const legacyProject = { ...privateProject, repoUrl: "https://github.com/legacy/private-link", githubRepoVisibility: null };
    expect(redactPrivateGithubProject(legacyProject, null).repoUrl).toBeNull();
  });
});

describe("GitHub callback authorization", () => {
  it("consumes OAuth state once and refuses callback replay", async () => {
    const state = "random-one-use-state-value-123456";
    let consumed = false;
    const stateRow = {
      id: 1,
      stateHash: hashGithubState(state),
      userId: 7,
      purpose: "connect",
      encryptedCodeVerifier: encryptGithubSecret("pkce-verifier", encryptionKey),
      returnUrl: "https://8328-preview.example.test/settings",
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
      createdAt: new Date(),
    };
    const db: FakeDb = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(async () => consumed ? [] : [stateRow]),
          })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async () => {
            if (consumed) return { rowCount: 0 };
            consumed = true;
            return { rowCount: 1 };
          }),
        })),
      })),
      insert: vi.fn(() => ({ values: vi.fn(async () => undefined) })),
    };
    vi.mocked(getDb).mockResolvedValue(db as never);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("login/oauth/access_token")) {
        return new Response(JSON.stringify({ access_token: "ghu-temporary-access-token", refresh_token: "ghr-refresh-token", expires_in: 3600, refresh_token_expires_in: 86_400 }), { status: 200 });
      }
      if (url === "https://api.github.com/user") {
        return new Response(JSON.stringify({ id: 711, login: "herman" }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const handlers = await routeHandlers();
    const callback = handlers["/api/github/oauth/callback"];
    if (!callback) throw new Error("OAuth callback handler was not registered.");
    const firstResponse = fakeResponse();
    await callback({ query: { state, code: "authorization-code-123456" } } as unknown as Request, firstResponse as unknown as Response);
    expect(firstResponse.redirect).toHaveBeenCalledWith(303, "https://8328-preview.example.test/settings?github=connected");
    expect(db.insert).toHaveBeenCalledTimes(1);

    const replayResponse = fakeResponse();
    await callback({ query: { state, code: "authorization-code-123456" } } as unknown as Request, replayResponse as unknown as Response);
    expect(replayResponse.status).toHaveBeenCalledWith(400);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not trust installation_id unless the linked GitHub user token confirms its account and type", async () => {
    const state = "random-install-state-value-123456789";
    const stateRow = {
      id: 2,
      stateHash: hashGithubState(state),
      userId: 7,
      purpose: "personal_install",
      encryptedCodeVerifier: null,
      returnUrl: "https://8328-preview.example.test/settings?github=installed&githubScope=personal",
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
      createdAt: new Date(),
    };
    const connection = {
      id: 1,
      userId: 7,
      githubUserId: "711",
      login: "herman",
      avatarUrl: null,
      encryptedAccessToken: encryptGithubSecret("ghu-user-token", encryptionKey),
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    let consumed = false;
    let selectCount = 0;
    const db: FakeDb = {
      select: vi.fn(() => {
        const call = selectCount++;
        const result = call === 0 && !consumed ? [stateRow] : call === 1 ? [connection] : [];
        return { from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(async () => result) })) })) };
      }),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async () => {
            consumed = true;
            return { rowCount: 1 };
          }),
        })),
      })),
      insert: vi.fn(() => ({ values: vi.fn(async () => undefined) })),
    };
    vi.mocked(getDb).mockResolvedValue(db as never);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      installations: [{ id: 999, account: { id: 9999, login: "not-herman", type: "Organization" } }],
      total_count: 1,
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const handlers = await routeHandlers();
    const callback = handlers["/api/github/install/callback"];
    if (!callback) throw new Error("Installation callback handler was not registered.");
    const response = fakeResponse();
    await callback({ query: { state, installation_id: "999", setup_action: "install" } } as unknown as Request, response as unknown as Response);
    expect(response.redirect).toHaveBeenCalledWith(303, "https://8328-preview.example.test/settings?github=approval_pending&githubScope=personal");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("GitHub repository access isolation", () => {
  it("keeps access and refresh tokens out of status responses", async () => {
    const connection = {
      id: 1,
      userId: 7,
      githubUserId: "711",
      login: "herman",
      avatarUrl: null,
      encryptedAccessToken: encryptGithubSecret("ghu-user-token", encryptionKey),
      encryptedRefreshToken: encryptGithubSecret("ghr-refresh-token", encryptionKey),
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const db = mockDb([[connection]]);
    vi.mocked(getDb).mockResolvedValue(db as never);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ installations: [], total_count: 0 }), { status: 200 })));

    const status = await getGithubConnectionStatus(7);
    expect(status).toMatchObject({ connected: true, githubLogin: "herman" });
    expect(JSON.stringify(status)).not.toContain("ghu-user-token");
    expect(JSON.stringify(status)).not.toContain("ghr-refresh-token");
  });

  it("revokes the provider authorization and deletes local connection and private associations on unlink", async () => {
    const connection = {
      id: 1,
      userId: 7,
      githubUserId: "711",
      login: "herman",
      avatarUrl: null,
      encryptedAccessToken: encryptGithubSecret("ghu-user-token", encryptionKey),
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const db = {
      select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(async () => [connection]) })) })) })),
      delete: vi.fn(() => ({ where: vi.fn(async () => ({ rowCount: 1 })) })),
      update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(async () => ({ rowCount: 2 })) })) })),
    };
    vi.mocked(getDb).mockResolvedValue(db as never);
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await unlinkGithubAccount(7);
    expect(result).toEqual({ disconnected: true, providerRevoked: true });
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain("ghu-user-token");
  });

  it("refuses a repository ID that is not in the user's GitHub-authorized installation list", async () => {
    const connection = {
      id: 1,
      userId: 7,
      githubUserId: "711",
      login: "herman",
      avatarUrl: null,
      encryptedAccessToken: encryptGithubSecret("ghu-user-token", encryptionKey),
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const db = mockDb([[connection]]);
    vi.mocked(getDb).mockResolvedValue(db as never);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/user/installations?")) {
        return new Response(JSON.stringify({
          installations: [{ id: 456, account: { id: 711, login: "herman", type: "User" } }],
          total_count: 1,
        }), { status: 200 });
      }
      if (url.includes("/user/installations/456/repositories")) {
        return new Response(JSON.stringify({
          total_count: 1,
          repositories: [{ id: 999, name: "allowed", full_name: "herman/allowed", owner: { login: "herman" }, description: null, language: "TypeScript", private: true, visibility: "private", html_url: "https://github.com/herman/allowed", permissions: { pull: true } }],
        }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getAccessibleGithubRepository(7, "personal", "456", "123456"))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getAccessibleGithubRepository(8, "personal", "456", "999"))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});
