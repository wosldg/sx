import { apiFetch } from "@/lib/api/client";
import type { AuthUser, TokenResponse } from "@/types/auth";

export function register(
  email: string,
  username: string,
  password: string,
  role: "teacher" | "student" = "student",
): Promise<TokenResponse> {
  return apiFetch("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, username, password, role }),
  });
}

export function login(
  email: string,
  password: string,
): Promise<TokenResponse> {
  return apiFetch("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function refresh(refreshToken: string): Promise<TokenResponse> {
  return apiFetch(
    "/auth/refresh",
    {
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
    { retryAuth: false },
  );
}

export function getMe(): Promise<AuthUser> {
  return apiFetch("/auth/me");
}
