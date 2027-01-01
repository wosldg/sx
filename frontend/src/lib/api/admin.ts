import { apiFetch, apiFetchResponse, ApiError } from "./client";

// ── Overview Stats ────────────────────────────────────────────

export interface AdminOverviewResponse {
  total_users: number;
  new_users_today: number;
  new_users_7d: number;
  new_users_30d: number;
  dau: number;
  wau: number;
  mau: number;
  completed_profiles: number;
  profile_completion_rate: number;
  career_paths_created_total: number;
  learning_started_total: number;
  learning_completed_total: number;
}

export async function getAdminOverview(): Promise<AdminOverviewResponse> {
  return apiFetch("/admin/stats/overview");
}

// ── Trends ────────────────────────────────────────────────────

export interface DailyTrendItem {
  date: string;
  new_users: number;
  active_users: number;
  paths_created: number;
  learning_started: number;
}

export interface AdminTrendsResponse {
  trends: DailyTrendItem[];
}

export async function getAdminTrends(days = 30): Promise<AdminTrendsResponse> {
  return apiFetch(`/admin/stats/trends?days=${days}`);
}

// ── User List ────────────────────────────────────────────────

export interface AdminUserUsageItem {
  id: string;
  username: string;
  email: string;
  created_at: string;
  last_login_at: string | null;
  last_active_at: string | null;
  profile_completed: boolean;
  career_paths_count: number;
  learning_started_count: number;
  disabled: boolean;
}

export interface AdminUserListResponse {
  total: number;
  page: number;
  page_size: number;
  data: AdminUserUsageItem[];
}

export async function getUserList(params: {
  page?: number;
  page_size?: number;
  keyword?: string;
  profile_completed?: boolean;
  active_status?: string;
}): Promise<AdminUserListResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.page_size) query.set("page_size", String(params.page_size));
  if (params.keyword) query.set("keyword", params.keyword);
  if (params.profile_completed !== undefined) query.set("profile_completed", String(params.profile_completed));
  if (params.active_status) query.set("active_status", params.active_status);
  return apiFetch(`/admin/users?${query.toString()}`);
}

// ── User Detail ───────────────────────────────────────────────

export interface UserRecentActivityLog {
  event_name: string;
  resource_type: string | null;
  resource_id: string | null;
  created_at: string;
}

export interface UserUsageDetailResponse {
  user_id: string;
  username: string;
  email: string;
  total_logins: number;
  profile_completed: boolean;
  career_paths_created: number;
  learning_started: number;
  learning_completed: number;
  project_started_count: number;
  recent_activities: UserRecentActivityLog[];
}

export async function getUserUsageDetail(userId: string): Promise<UserUsageDetailResponse> {
  return apiFetch(`/admin/users/${userId}/usage`);
}

// ── Update User Status ────────────────────────────────────────

export interface UpdateUserStatusResponse {
  user_id: string;
  disabled: boolean;
}

export async function updateUserStatus(
  userId: string,
  disabled: boolean,
): Promise<UpdateUserStatusResponse> {
  return apiFetch(`/admin/users/${userId}/status?disabled=${disabled}`, {
    method: "PATCH",
  });
}

// ── Job Heat Trend ──────────────────────────────────────────────

export interface JobTrendItem {
  date: string;
  by_job: Record<string, number>;
}

export interface JobRankItem {
  job_id: string;
  job_name: string;
  count: number;
}

export interface JobHeatResponse {
  trends: JobTrendItem[];
  ranking: JobRankItem[];
}

export async function getJobHeatTrends(days = 30): Promise<JobHeatResponse> {
  return apiFetch(`/admin/stats/job-trends?days=${days}`);
}

// ── Popular Learning Modules ────────────────────────────────────

export interface PopularModuleItem {
  unit_id: string;
  title: string;
  read_count: number;
}

export interface PopularModulesResponse {
  top_modules: PopularModuleItem[];
}

export async function getPopularModules(days = 30): Promise<PopularModulesResponse> {
  return apiFetch(`/admin/stats/popular-modules?days=${days}`);
}

// ── Learning Funnel ──────────────────────────────────────────

export interface LearningFunnelResponse {
  registered: number;
  profile_completed: number;
  learning_started: number;
  learning_completed: number;
  project_started: number;
}

export async function getLearningFunnel(): Promise<LearningFunnelResponse> {
  return apiFetch("/admin/stats/learning-funnel");
}

// ── Capability Distribution ──────────────────────────────────

export interface CapabilityDistItem {
  unit_id: string;
  title: string;
  avg_level: number;
  max_level: number;
  user_count: number;
}

export interface CapabilityDistResponse {
  capabilities: CapabilityDistItem[];
}

export async function getCapabilityDistribution(): Promise<CapabilityDistResponse> {
  return apiFetch("/admin/stats/capability-distribution");
}

// ── Quiz Stats ────────────────────────────────────────────────

export interface QuizStatsResponse {
  total: number;
  passed: number;
  failed: number;
  pass_rate: number;
}

export async function getQuizStats(): Promise<QuizStatsResponse> {
  return apiFetch("/admin/stats/quiz-stats");
}

// ── Quiz Trend ────────────────────────────────────────────────

export interface DailyQuizItem {
  date: string;
  passed: number;
  failed: number;
}

export interface QuizTrendResponse {
  trends: DailyQuizItem[];
}

export async function getQuizTrend(days = 30): Promise<QuizTrendResponse> {
  return apiFetch(`/admin/stats/quiz-trend?days=${days}`);
}

// ── Knowledge Base Admin API ─────────────────────────────────

export interface KnowledgeItem {
  id: string;
  name: string;
  job_id: string;
  job_name: string;
  version: string;
  status: string;
  skills_count: number;
  updated_at: string;
}

export interface KnowledgeListResponse {
  data: KnowledgeItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface KnowledgeDetail {
  id: string;
  name: string;
  description: string | null;
  job_id: string;
  job_name: string;
  version: string;
  skills_data: unknown[];
  levels_data: Record<string, unknown>;
  meta_data: Record<string, unknown>;
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ImportResult {
  total_skills: number;
  total_modules: number;
  total_questions: number;
  warnings: string[];
  errors: string[];
}

/** Helper class for knowledge API calls. */
export const adminApi = {
  /** GET request with query params. */
  get<T>(path: string, params?: Record<string, string | number>): Promise<T> {
    if (params) {
      const query = new URLSearchParams(
        Object.entries(params).map(([k, v]) => [k, String(v)]),
      );
      return apiFetch(`${path}?${query.toString()}`);
    }
    return apiFetch(path);
  },

  /** Download file with auth token. */
  async download(path: string, filename: string) {
    const response = await apiFetchResponse(path, {}, { retryAuth: false });
    if (!response.ok) throw new Error('导出失败');
    const blob = await response.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(downloadUrl);
  },

  /** POST JSON body. */
  post<T>(path: string, body?: Record<string, any>): Promise<T> {
    return apiFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  },

  /** POST FormData (for file uploads). */
  postForm<T>(path: string, formData: FormData): Promise<T> {
    return apiFetchResponse(path, {
      method: "POST",
      body: formData,
    }).then((res) => res.json() as Promise<T>);
  },

  /** PUT JSON body. */
  put<T>(path: string, body?: Record<string, any>): Promise<T> {
    return apiFetch(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  },

  /** DELETE request. */
  async delete(path: string, options?: { params?: Record<string, string> }): Promise<void> {
    if (options?.params) {
      const query = new URLSearchParams(
        Object.entries(options.params).map(([k, v]) => [k, v]),
      );
      await apiFetch(path + "?" + query.toString(), { method: "DELETE" });
    } else {
      await apiFetch(path, { method: "DELETE" });
    }
  },
};

// ── User Capabilities ─────────────────────────────────────

export interface UserCapabilityItem {
  unit_id: string;
  title: string;
  inferred_level: number;
  inferred_confidence: number;
  verified_level: number | null;
}

export interface UserCapabilitiesResponse {
  capabilities: UserCapabilityItem[];
}

export async function getUserCapabilities(userId: string): Promise<UserCapabilitiesResponse> {
  return apiFetch(`/admin/users/${userId}/capabilities`);
}

// ── User Learning Events ───────────────────────────────────

export interface DailyEventItem {
  date: string;
  events: number;
  quiz_passed: number;
  quiz_failed: number;
  coding_passed: number;
  coding_failed: number;
}

export interface UserLearningEventsResponse {
  events: DailyEventItem[];
  heatmap_data: [string, string, number][];
}

export async function getUserLearningEvents(userId: string, days = 30): Promise<UserLearningEventsResponse> {
  return apiFetch(`/admin/users/${userId}/learning-events?days=${days}`);
}

// ── User Learning Progress ─────────────────────────────────

export interface ProjectProgressItem {
  project_id: string;
  job_id: string;
  progress_percent: number;
  status: string;
  last_event_at: string | null;
}

export interface UserLearningProgressResponse {
  projects: ProjectProgressItem[];
  total_events: number;
  first_event_at: string | null;
  last_event_at: string | null;
}

export async function getUserLearningProgress(userId: string): Promise<UserLearningProgressResponse> {
  return apiFetch(`/admin/users/${userId}/learning-progress`);
}

// ── User Spaced Reviews ────────────────────────────────────

export interface SpacedReviewItem {
  unit_id: string;
  title: string;
  step_index: number;
  next_review_at: string | null;
  status: string;
}

export interface UserSpacedReviewsResponse {
  reviews: SpacedReviewItem[];
  total_units: number;
  completed_units: number;
}

export async function getUserSpacedReviews(userId: string): Promise<UserSpacedReviewsResponse> {
  return apiFetch(`/admin/users/${userId}/spaced-reviews`);
}
