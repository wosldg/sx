"use client";

import { create } from "zustand";

import * as authApi from "@/lib/api/auth";
import { configureAuth } from "@/lib/api/client";
import type { AuthUser, TokenResponse } from "@/types/auth";

const REFRESH_TOKEN_KEY = "starpath.refreshToken";

export type HomeRoute = "/teacher/questions" | "/student/tutoring" | "/admin/knowledge";

export function homeRouteFor(user: Pick<AuthUser, "role">): HomeRoute {
  if (user.role === "admin") return "/admin/knowledge";
  if (user.role === "teacher") return "/teacher/questions";
  return "/student/tutoring";
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  hydrated: boolean;
  loading: boolean;
  error: string | null;
  login(email: string, password: string): Promise<HomeRoute>;
  register(
    email: string,
    username: string,
    password: string,
    role?: "teacher" | "student",
  ): Promise<HomeRoute>;
  hydrate(): Promise<void>;
  logout(): void;
}

let sessionGeneration = 0;
let hydrationFlight: Promise<void> | null = null;

function storage(): Storage | null {
  return typeof window === "undefined" ? null : window.sessionStorage;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "请求失败，请稍后重试";
}

function persistRefreshToken(refreshToken: string | null): void {
  const sessionStorage = storage();
  if (!sessionStorage) return;
  if (refreshToken) {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } else {
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  }
}

function authenticatedState(tokens: TokenResponse) {
  return {
    user: tokens.user,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    error: null,
  };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  refreshToken: null,
  hydrated: false,
  loading: false,
  error: null,

  login: async (email, password) => {
    const generation = ++sessionGeneration;
    set({ loading: true, error: null });
    try {
      const tokens = await authApi.login(email, password);
      if (generation !== sessionGeneration) {
        throw new Error("登录请求已失效");
      }
      persistRefreshToken(tokens.refresh_token);
      set({
        ...authenticatedState(tokens),
        loading: false,
        hydrated: true,
      });
      return homeRouteFor(tokens.user);
    } catch (error) {
      if (generation === sessionGeneration) {
        persistRefreshToken(null);
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          loading: false,
          error: errorMessage(error),
        });
      }
      throw error;
    }
  },

  register: async (email, username, password, role = "student") => {
    const generation = ++sessionGeneration;
    set({ loading: true, error: null });
    try {
      const tokens = await authApi.register(email, username, password, role);
      if (generation !== sessionGeneration) {
        throw new Error("注册请求已失效");
      }
      persistRefreshToken(tokens.refresh_token);
      set({
        ...authenticatedState(tokens),
        loading: false,
        hydrated: true,
      });
      return homeRouteFor(tokens.user);
    } catch (error) {
      if (generation === sessionGeneration) {
        persistRefreshToken(null);
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          loading: false,
          error: errorMessage(error),
        });
      }
      throw error;
    }
  },

  hydrate: () => {
    if (get().hydrated) return Promise.resolve();
    if (hydrationFlight) return hydrationFlight;

    const refreshToken = storage()?.getItem(REFRESH_TOKEN_KEY) ?? null;
    if (!refreshToken) {
      set({ hydrated: true, loading: false });
      return Promise.resolve();
    }

    const generation = ++sessionGeneration;
    set({ loading: true, error: null });
    const flight = authApi
      .refresh(refreshToken)
      .then((tokens) => {
        if (generation !== sessionGeneration) return;
        persistRefreshToken(tokens.refresh_token);
        set({
          ...authenticatedState(tokens),
          hydrated: true,
          loading: false,
        });
      })
      .catch(() => {
        if (generation !== sessionGeneration) return;
        persistRefreshToken(null);
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          hydrated: true,
          loading: false,
          error: null,
        });
      })
      .finally(() => {
        if (hydrationFlight === flight) hydrationFlight = null;
      });
    hydrationFlight = flight;
    return flight;
  },

  logout: () => {
    sessionGeneration += 1;
    persistRefreshToken(null);
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      hydrated: true,
      loading: false,
      error: null,
    });
  },
}));

if (typeof window !== "undefined") {
  configureAuth({
    getAccessToken: () => useAuthStore.getState().accessToken,
    refreshAccessToken: async () => {
      const generation = sessionGeneration;
      const refreshToken = useAuthStore.getState().refreshToken;
      if (!refreshToken) return null;
      try {
        const tokens = await authApi.refresh(refreshToken);
        if (generation !== sessionGeneration) return null;
        persistRefreshToken(tokens.refresh_token);
        useAuthStore.setState(authenticatedState(tokens));
        return tokens.access_token;
      } catch {
        if (generation === sessionGeneration) {
          useAuthStore.getState().logout();
        }
        return null;
      }
    },
  });
}
