import * as Api from "@/lib/_core/api";
import { Platform } from "react-native";
import * as Auth from "@/lib/_core/auth";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

async function registerPushToken() {
  if (Platform.OS === "web") return;
  try {
    const Notifications = await import("expo-notifications");
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== "granted") return;
    const tokenData = await Notifications.getExpoPushTokenAsync();
    const token = tokenData?.data;
    if (token) await Api.registerPushToken(token, Platform.OS);
  } catch {
    // Push registration is best-effort.
  }
}

export type AuthState = {
  user: Auth.User | null;
  loading: boolean;
  error: Error | null;
  isAuthenticated: boolean;
  refresh: () => Promise<boolean>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  // Start from the cached user on web so a signed-in person never sees a guest
  // screen while the session check runs. The check still decides the result.
  const [user, setUser] = useState<Auth.User | null>(() => Auth.readUserInfoSync());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const refreshGeneration = useRef(0);
  const signedInUser = useRef<Auth.User | null>(user);

  const refresh = useCallback(async () => {
    const requestGeneration = ++refreshGeneration.current;
    try {
      setLoading(true);
      setError(null);
      const apiUser = await Api.getMe();
      if (requestGeneration !== refreshGeneration.current) return false;
      if (!apiUser) {
        // Clear cached data only when a signed-in user becomes signed out.
        // Clearing on every guest check wipes queries that are still loading.
        const wasSignedIn = signedInUser.current !== null;
        signedInUser.current = null;
        setUser(null);
        await Auth.clearUserInfo();
        await Auth.removeSessionToken();
        if (wasSignedIn) queryClient.clear();
        return false;
      }
      const userInfo: Auth.User = { ...apiUser, lastSignedIn: new Date(apiUser.lastSignedIn) };
      signedInUser.current = userInfo;
      setUser(userInfo);
      await Auth.setUserInfo(userInfo);
      void registerPushToken();
      return true;
    } catch (err) {
      if (requestGeneration !== refreshGeneration.current) return false;
      const authError = err instanceof Error ? err : new Error("Failed to verify your session");
      const wasSignedIn = signedInUser.current !== null;
      signedInUser.current = null;
      setError(authError);
      setUser(null);
      if (wasSignedIn) queryClient.clear();
      return false;
    } finally {
      if (requestGeneration === refreshGeneration.current) setLoading(false);
    }
  }, [queryClient]);

  const logout = useCallback(async () => {
    refreshGeneration.current += 1;
    try {
      await Api.logout();
    } catch {
      // Local logout proceeds even when the server cannot be reached.
    } finally {
      await Auth.removeSessionToken();
      await Auth.clearUserInfo();
      signedInUser.current = null;
      queryClient.clear();
      setUser(null);
      setLoading(false);
      setError(null);
    }
  }, [queryClient]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<AuthState>(() => ({
    user,
    loading,
    error,
    isAuthenticated: Boolean(user),
    refresh,
    logout,
  }), [user, loading, error, refresh, logout]);

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
