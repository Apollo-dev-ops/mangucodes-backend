import { afterEach, describe, expect, it, vi } from "vitest";

// The client API module is shared by the web build and the native app. These
// mocks keep the test in Node and free of Expo.
vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("@/constants/api", () => ({
  getApiBaseUrl: () => "https://api.example.test",
  SESSION_TOKEN_KEY: "mangucodes.session",
  USER_INFO_KEY: "mangucodes.user",
}));
vi.mock("@/lib/_core/auth", () => ({
  getSessionToken: async () => null,
  setSessionToken: async () => {},
  removeSessionToken: async () => {},
  getUserInfo: async () => null,
  readUserInfoSync: () => null,
  setUserInfo: async () => {},
  clearUserInfo: async () => {},
}));

import { ApiError, apiCall, describeHttpStatus } from "@/lib/_core/api";

const OFFLINE = "We could not reach the ManguCodes server. Check your connection and try again.";

function reply(status: number, body: unknown = null): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (body === null) throw new Error("no json body");
      return body;
    },
  } as unknown as Response;
}

function stubFetch(implementation: () => Promise<Response>) {
  const fn = vi.fn(implementation);
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("describeHttpStatus", () => {
  it("names a lost connection", () => {
    expect(describeHttpStatus(0)).toBe(OFFLINE);
  });

  it("names a rejected request for the codes a user can meet", () => {
    expect(describeHttpStatus(400)).toBe("The server did not accept that request. Check the details and try again.");
    expect(describeHttpStatus(401)).toBe("The username or password is wrong.");
    expect(describeHttpStatus(403)).toContain("not allowed");
    expect(describeHttpStatus(404)).toBe("The server does not have that feature yet.");
    expect(describeHttpStatus(413)).toBe("That file is too large to send.");
    expect(describeHttpStatus(429)).toBe("Too many attempts. Wait a minute, then try again.");
    expect(describeHttpStatus(500)).toBe("The server had a problem. Try again in a moment.");
    expect(describeHttpStatus(503)).toBe("The server had a problem. Try again in a moment.");
  });

  it("still names an unknown code instead of a generic failure", () => {
    expect(describeHttpStatus(418)).toBe("The server refused the request (HTTP 418).");
  });
});

describe("apiCall error text", () => {
  it("reports an unreachable server when the request never gets an answer", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });

    const error = await apiCall("/api/auth/login", { method: "POST" }).catch((caught) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toBe(OFFLINE);
  });

  it("keeps the server's own message when it sends one", async () => {
    stubFetch(async () => reply(500, { message: "The judge is busy." }));

    const error = await apiCall("/api/trpc/judge.submit").catch((caught) => caught);

    expect((error as ApiError).message).toBe("The judge is busy.");
    expect((error as ApiError).status).toBe(500);
  });

  it("describes the code when the server sends no message", async () => {
    stubFetch(async () => reply(401));

    const error = await apiCall("/api/auth/login", { method: "POST" }).catch((caught) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe("The username or password is wrong.");
    expect((error as ApiError).status).toBe(401);
  });

  it("describes a rate limit that the server does not explain", async () => {
    stubFetch(async () => reply(429));

    const error = await apiCall("/api/upload").catch((caught) => caught);

    expect((error as ApiError).message).toBe("Too many attempts. Wait a minute, then try again.");
  });

  it("returns the payload when the call succeeds", async () => {
    stubFetch(async () => reply(200, { user: { id: 1 } }));

    await expect(apiCall("/api/auth/me")).resolves.toEqual({ user: { id: 1 } });
  });
});
