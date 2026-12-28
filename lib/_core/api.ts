import { Platform } from "react-native";
import { getApiBaseUrl } from "@/constants/api";
import * as Auth from "./auth";
import { CSRF_HEADER_NAME, readCsrfToken } from "./csrfToken";

const OFFLINE = "We could not reach the ManguCodes server. Check your connection and try again.";

export function describeHttpStatus(status: number): string {
  if (status === 0) return OFFLINE;
  if (status === 400) return "The server did not accept that request. Check the details and try again.";
  if (status === 401) return "The username or password is wrong.";
  if (status === 403) return "You are not allowed to do that.";
  if (status === 404) return "The server does not have that feature yet.";
  if (status === 413) return "That file is too large to send.";
  if (status === 429) return "Too many attempts. Wait a minute, then try again.";
  if (status === 500 || status === 503) return "The server had a problem. Try again in a moment.";
  return `The server refused the request (HTTP ${status}).`;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    /** Correlation ID from the X-Request-Id response header. */
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiCall<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  if (Platform.OS !== "web") {
    headers["X-ManguCodes-Client"] = "native";
    const token = await Auth.getSessionToken();
    if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
  } else {
    const csrf = readCsrfToken();
    if (csrf && !headers[CSRF_HEADER_NAME]) headers[CSRF_HEADER_NAME] = csrf;
  }
  const baseUrl = getApiBaseUrl().replace(/\/$/, "");
  const endpointPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  let response: Response;
  try {
    response = await fetch(baseUrl ? `${baseUrl}${endpointPath}` : endpointPath, {
      ...options,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(OFFLINE, 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const requestId = response.headers?.get?.("x-request-id") ?? undefined;
    throw new ApiError(
      data?.message || describeHttpStatus(response.status),
      response.status,
      data?.code,
      requestId,
    );
  }
  return data as T;
}

export async function registerAccount(input: { username: string; email: string; password: string; admissionNumber: string; form: string }) {
  return apiCall<{ verificationRequired: boolean; message: string }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function loginAccount(input: { identifier: string; password: string }): Promise<Auth.User> {
  const result = await apiCall<{ user: Auth.User; sessionToken?: string }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (Platform.OS !== "web") {
    if (!result.sessionToken) throw new Error("Sign-in did not provide a secure session. Please try again.");
    try {
      await Auth.setSessionToken(result.sessionToken);
    } catch (error) {
      await revokeUnpersistedSession(result.sessionToken);
      throw error;
    }
  }
  const user = { ...result.user, lastSignedIn: new Date(result.user.lastSignedIn) };
  await Auth.setUserInfo(user);
  return user;
}

export async function loginWithGoogle(idToken: string): Promise<Auth.User> {
  const result = await apiCall<{ user: Auth.User; sessionToken?: string }>("/api/auth/google", {
    method: "POST",
    body: JSON.stringify({ idToken }),
  });
  if (Platform.OS !== "web") {
    if (!result.sessionToken) throw new Error("Sign-in did not provide a secure session. Please try again.");
    try {
      await Auth.setSessionToken(result.sessionToken);
    } catch (error) {
      await revokeUnpersistedSession(result.sessionToken);
      throw error;
    }
  }
  const user = { ...result.user, lastSignedIn: new Date(result.user.lastSignedIn) };
  await Auth.setUserInfo(user);
  return user;
}

export async function verifyEmail(oobCode: string): Promise<{ verified: boolean }> {
  return apiCall<{ verified: boolean }>("/api/auth/verify-email", {
    method: "POST",
    body: JSON.stringify({ oobCode }),
  });
}

export async function resendVerification(identifier: string) {
  return apiCall<{ message: string }>("/api/auth/resend-verification", {
    method: "POST",
    body: JSON.stringify({ identifier }),
  });
}

export async function requestPasswordReset(identifier: string) {
  return apiCall<{ message: string }>("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ identifier }),
  });
}

export async function logout(): Promise<void> {
  await apiCall<{ success: boolean }>("/api/auth/logout", { method: "POST" });
}

async function revokeUnpersistedSession(sessionToken: string): Promise<void> {
  try {
    await apiCall<{ success: boolean }>("/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
  } catch {
    // The token was not persisted; server-side expiration is the fallback.
  }
}

export async function getMe(): Promise<Auth.User | null> {
  try {
    const result = await apiCall<{ user?: Auth.User | null }>("/api/auth/me");
    return result.user ? { ...result.user, lastSignedIn: new Date(result.user.lastSignedIn) } : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}
