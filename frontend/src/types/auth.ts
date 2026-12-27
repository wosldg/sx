export interface AuthUser {
  id: string;
  email: string;
  username: string;
  profile_completed: boolean;
  role?: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  user: AuthUser;
}
