import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch } from "@/lib/api/client";
import { useAuthStore } from "@/stores/auth-store";
import type { AuthUser } from "@/types/auth";

const user: AuthUser = {
  id: "user-1",
  email: "learner@example.com",
  username: "learner",
  profile_completed: true,
};

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem("starpath.refreshToken", "refresh-expired");
  useAuthStore.setState({
    user,
    accessToken: "access-expired",
    refreshToken: "refresh-expired",
    hydrated: true,
    loading: false,
    error: null,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  useAuthStore.getState().logout();
});

describe("auth client integration", () => {
  it("settles and logs out when the refresh endpoint returns 401", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const path = String(input);
      if (path.endsWith("/question/list")) {
        return Response.json(
          { detail: { message: "Access token expired" } },
          { status: 401 },
        );
      }
      if (path.endsWith("/auth/refresh")) {
        return Response.json(
          { detail: { message: "Refresh token expired" } },
          { status: 401 },
        );
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await Promise.race([
      apiFetch("/question/list").then(
        () => ({ status: "resolved" as const }),
        (error: unknown) => ({ status: "rejected" as const, error }),
      ),
      new Promise<{ status: "timeout" }>((resolve) => {
        setTimeout(() => resolve({ status: "timeout" }), 100);
      }),
    ]);

    expect(outcome.status).toBe("rejected");
    expect(outcome).toMatchObject({ error: expect.any(ApiError) });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useAuthStore.getState()).toMatchObject({
      user: null,
      accessToken: null,
      refreshToken: null,
      hydrated: true,
    });
    expect(sessionStorage.getItem("starpath.refreshToken")).toBeNull();
  });
});
