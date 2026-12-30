import { apiFetch, apiFetchResponse } from "./client";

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

// ── 薄弱考点定位（FR-12） ─────────────────────────────────────

export interface WeakPointItem {
  point_code: string;
  point_name?: string | null;
  theme?: string | null;
  submission_count: number;
  diagnosed_count: number;
  notebook_count: number;
  error_count: number;
  error_sample_count?: number;
  error_rate: number;
  top_error_types: string[];
}

export interface WeakPointsResponse {
  class_id: string;
  class_name: string;
  total_submissions: number;
  diagnosed_submissions: number;
  notebook_count: number;
  error_type_distribution: Record<string, number>;
  weak_points: WeakPointItem[];
  error_rate_definition?: string;
}

export function getClassWeakPoints(classId: string, topN = 10): Promise<WeakPointsResponse> {
  return apiFetch(`/analytics/class/${classId}/weak-points?top_n=${topN}`);
}

// ── 学生成绩分析 Excel 报表（教师端「学情分析」模块） ─────────────────

export interface GradeReportOptions {
  class_id?: string;
  student_count?: number;
  seed?: number;
  use_member_names?: boolean;
}

export interface GradeReportDownload {
  blob: Blob;
  filename: string;
}

function parseAttachmentFilename(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1]);
    } catch {
      // 回退到普通 filename
    }
  }
  const plain = /filename="([^"]+)"/i.exec(header);
  return plain?.[1] || fallback;
}

export async function downloadGradeReport(
  options: GradeReportOptions = {},
): Promise<GradeReportDownload> {
  const query = new URLSearchParams();
  if (options.class_id) query.set("class_id", options.class_id);
  if (options.student_count) query.set("student_count", String(options.student_count));
  if (options.seed) query.set("seed", String(options.seed));
  if (options.use_member_names !== undefined) {
    query.set("use_member_names", String(options.use_member_names));
  }
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const response = await apiFetchResponse(`/analytics/grade-report.xlsx${suffix}`);
  const blob = await response.blob();
  const fallback = `${options.class_id ? "班级" : "高一(1)班"}_学生成绩分析报表.xlsx`;
  return {
    blob,
    filename: parseAttachmentFilename(response.headers.get("Content-Disposition"), fallback),
  };
}
