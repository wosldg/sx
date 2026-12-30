import { apiFetch } from "./client";

export interface ScoreStats {
  avg?: number | null;
  median?: number | null;
  max?: number | null;
  min?: number | null;
  bands?: Record<string, number>;
  note?: string;
}

export interface QuestionScoreRate {
  question_id: string;
  point_code?: string | null;
  question_type?: string | null;
  score_rate: number;
  error_count: number;
  earned?: number;
  full?: number;
}

export interface PointScoreRate {
  point_code: string;
  score_rate: number;
  question_count: number;
  earned?: number;
  full?: number;
}

export interface StudentRankingItem {
  student_id: string;
  name?: string;
  total_score: number;
}

export interface WeakPoint {
  point_code: string;
  /** 作业维度报告为得分率；班级汇总（旧口径）为错误次数 */
  score_rate?: number;
  question_count?: number;
  error_count?: number;
}

export interface AnalyticsPayload {
  // 作业维度（按 paper_id 聚合逐题批改数据）
  paper_id?: string;
  paper_title?: string;
  class_id?: string;
  submission_rate?: number;
  n_submissions?: number;
  n_members?: number;
  question_score_rates?: QuestionScoreRate[];
  point_score_rates?: PointScoreRate[];
  student_ranking?: StudentRankingItem[];
  // 班级汇总（旧口径：单图诊断 + 错题本）
  total_submissions?: number;
  diagnosed_submissions?: number;
  notebook_count?: number;
  // 共用
  error_type_distribution?: Record<string, number>;
  weak_points?: WeakPoint[];
  score_stats?: ScoreStats;
}

export interface AnalyticsReport {
  id: string;
  class_id?: string | null;
  title: string;
  payload: AnalyticsPayload;
  created_at: string;
}

export interface AnalyticsReportListResponse {
  total: number;
  items: AnalyticsReport[];
}

export function generateClassReport(payload: {
  class_id?: string;
  paper_id?: string;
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