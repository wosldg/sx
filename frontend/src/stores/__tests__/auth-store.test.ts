import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthUser, TokenResponse } from "@/types/auth";

const { api, configureAuth, configured } = vi.hoisted(() => {
  const configured: { adapter?: {
    getAccessToken(): string | null;
    refreshAccessToken(): Promise<string | null>;
  } } = {};
  return {
    api: {
      login: vi.fn(),
      register: vi.fn(),
      refresh: vi.fn(),
      getMe: vi.fn(),
    },
    configured,
    configureAuth: vi.fn((adapter) => {
      configured.adapter = adapter;
    }),
  };
});

vi.mock("@/lib/api/auth", () => api);
vi.mock("@/lib/api/client", () => ({ configureAuth }));

import { homeRouteFor, useAuthStore } from "@/stores/auth-store";

const student: AuthUser = {
  id: "user-1",
  email: "student@example.com",
  username: "student",
  profile_completed: true,
  role: "student",
};

const teacher: AuthUser = { ...student, id: "user-2", role: "teacher" };
const admin: AuthUser = { ...student, id: "user-3", role: "admin" };

function tokenResponse(user: AuthUser, suffix = "1"): TokenResponse {
  return {
    access_token: `access-${suffix}`,
    refresh_token: `refresh-${suffix}`,
    token_type: "bearer",
    user,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  useAuthStore.setState({
    user: null,
    accessToken: null,
    refreshToken: null,
    hydrated: false,
    loading: false,
    error: null,
  });
});

describe("homeRouteFor", () => {
  it("routes by role", () => {
    expect(homeRouteFor(student)).toBe("/student/tutoring");
    expect(homeRouteFor(teacher)).toBe("/teacher/questions");
    expect(homeRouteFor(admin)).toBe("/admin/knowledge");
  });
});

describe("useAuthStore", () => {
  it("stores tokens after login and routes by role", async () => {
    api.login.mockResolvedValueOnce(tokenResponse(teacher));
    await expect(
      useAuthStore.getState().login("teacher@example.com", "password123"),
    ).resolves.toBe("/teacher/questions");
    expect(useAuthStore.getState()).toMatchObject({
      user: teacher,
      accessToken: "access-1",
      refreshToken: "refresh-1",
    });
    expect(sessionStorage.getItem("starpath.refreshToken")).toBe("refresh-1");
  });

  it("exposes backend login errors and clears loading", async () => {
    api.login.mockRejectedValue(new Error("邮箱或密码错误"));
    await expect(
      useAuthStore.getState().login("bad@example.com", "wrong"),
    ).rejects.toThrow("邮箱或密码错误");
    expect(useAuthStore.getState()).toMatchObject({
      user: null,
      loading: false,
      error: "邮箱或密码错误",
    });
  });

  it("logout clears memory and persisted refresh state", () => {
    sessionStorage.setItem("starpath.refreshToken", "refresh-1");
    useAuthStore.setState({
      user: student,
      accessToken: "access-1",
      refreshToken: "refresh-1",
      hydrated: true,
      loading: true,
      error: "previous error",
    });

    useAuthStore.getState().logout();

    expect(useAuthStore.getState()).toMatchObject({
      user: null,
      accessToken: null,
      refreshToken: null,
      hydrated: true,
      loading: false,
      error: null,
    });
    expect(sessionStorage.getItem("starpath.refreshToken")).toBeNull();
  });

  it("hydrates a session by rotating the persisted refresh token", async () => {
    sessionStorage.setItem("starpath.refreshToken", "refresh-old");
    api.refresh.mockResolvedValue(tokenResponse(student, "fresh"));

    await useAuthStore.getState().hydrate();

    expect(api.refresh).toHaveBeenCalledWith("refresh-old");
    expect(useAuthStore.getState()).toMatchObject({
      user: student,
      accessToken: "access-fresh",
      refreshToken: "refresh-fresh",
      hydrated: true,
    });
  });

  it("configures the API adapter to refresh the current session", async () => {
    const adapter = configured.adapter!;
    useAuthStore.setState({ refreshToken: "refresh-current" });
    api.refresh.mockResolvedValue(tokenResponse(student, "rotated"));
    await expect(adapter.refreshAccessToken()).resolves.toBe("access-rotated");
    expect(useAuthStore.getState().refreshToken).toBe("refresh-rotated");
  });
});
