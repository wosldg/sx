import { apiFetch } from "./client";

export interface AnalyticsReport {
  id: string;
  class_id?: string | null;
  title: string;
  payload: {
    total_submissions?: number;
    diagnosed_submissions?: number;
    notebook_count?: number;
    error_type_distribution?: Record<string, number>;
    weak_points?: Array<{ point_code: string; error_count: number }>;
    score_stats?: Record<string, unknown>;
  };
  created_at: string;
}

export interface AnalyticsReportListResponse {
  total: number;
  items: AnalyticsReport[];
}

export function generateClassReport(payload: {
  class_id?: string;
  title?: string;
}): Promise<AnalyticsReport> {
  return apiFetch("/analytics/class/report", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listClassReports(params?: {
  class_id?: string;
  limit?: number;
}): Promise<AnalyticsReportListResponse> {
  const query = new URLSearchParams();
  if (params?.class_id) query.set("class_id", params.class_id);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiFetch(`/analytics/class/report${suffix}`);
}
