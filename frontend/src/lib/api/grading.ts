import { apiFetch } from "./client";

// ---------------------------------------------------------------------------
// 类型定义
// ---------------------------------------------------------------------------

export interface UploadOut {
  path: string;
  url: string;
}

export interface SubmitAnswer {
  text?: string;
  images?: string[];
}

export interface SubmitResult {
  submission_id: string;
  status: string;
}

export interface MyResultItem {
  question_id: string;
  order_index: number;
  stem: string;
  options: string[];
  answer?: string | null;
  solution?: string | null;
  question_type?: string | null;
  point_code?: string | null;
  full_score: number;
  score: number | null;
  error_type?: string | null;
  feedback?: string | null;
  student_answer?: string | null;
  student_images?: string[];
}

export interface MyResult {
  submitted: boolean;
  status: string | null;
  total_score: number | null;
  submitted_at?: string | null;
  note?: string;
  items: MyResultItem[];
}

export interface MyResultSummary {
  submission_id: string;
  paper_id: string;
  paper_title: string;
  status: string;
  total_score: number | null;
  submitted_at?: string | null;
}

export interface GradingAssignment {
  paper_id: string;
  title: string;
  total_score: number;
  status: string;
  deadline?: string | null;
  n_submissions: number;
  n_members: number;
  submission_rate: number;
  n_published: number;
  n_sampling_done: number;
  avg_score: number | null;
  sampling_ratio?: number | null;
  effective_sampling_ratio?: number;
}

export interface SamplingRatioOut {
  paper_id: string;
  class_id: string;
  sampling_ratio: number | null;
  effective_sampling_ratio: number;
}

export interface GradingQualityBucket {
  reviewed: number;
  changed: number;
  mae: number | null;
  bias: number | null;
}

export interface GradingQualityChangedSample {
  submission_id: string;
  paper_id: string;
  paper_title: string;
  student_name: string;
  order_index: number;
  question_type?: string | null;
  stem: string;
  full_score: number;
  ai_score: number | null;
  teacher_score: number | null;
  diff: number;
  error_type?: string | null;
  teacher_review?: string | null;
  teacher_comment?: string | null;
}

export interface GradingQualityReport {
  class_id?: string | null;
  paper_id?: string | null;
  generated_at: string;
  summary: {
    reviewed: number;
    changed: number;
    approved: number;
    rejected: number;
    manual_only: number;
    agreement_rate: number | null;
    mae: number | null;
    bias: number | null;
    max_abs_diff: number | null;
  };
  by_question_type: Array<GradingQualityBucket & { question_type: string }>;
  by_paper: Array<GradingQualityBucket & { paper_id: string; paper_title: string }>;
  changed_samples: GradingQualityChangedSample[];
}

export interface GradingSubmission {
  submission_id: string;
  student_id: string;
  student_name: string;
  status: string;
  total_score: number | null;
  sampling_done: boolean;
  submitted_at?: string | null;
  n_questions: number;
  n_pending_manual: number;
  n_sampled: number;
  n_reviewed: number;
}

export interface GradingItem {
  grade_id: string;
  question_id: string;
  order_index: number;
  stem: string;
  options: string[];
  answer?: string | null;
  solution?: string | null;
  question_type?: string | null;
  point_code?: string | null;
  full_score: number;
  student_answer?: string | null;
  student_images: string[];
  grade_status: "ai_graded" | "pending_manual" | string;
  ai_score: number | null;
  final_score: number | null;
  error_type?: string | null;
  feedback?: string | null;
  ai_review?: string | null;
  ai_review_comment?: string | null;
  sampled: boolean;
  teacher_review?: string | null;
  teacher_score: number | null;
  teacher_comment?: string | null;
}

export interface GradingSubmissionDetail {
  submission_id: string;
  paper_id: string;
  student_id: string;
  student_name: string;
  status: string;
  total_score: number | null;
  sampling_done: boolean;
  submitted_at?: string | null;
  items: GradingItem[];
}

export interface ReviewItemPayload {
  question_id: string;
  action?: "approve" | "reject";
  teacher_score?: number;
  teacher_comment?: string;
  error_type?: string;
}

export interface AssignmentStats {
  paper_id: string;
  paper_title: string;
  submission_rate: number;
  n_submissions: number;
  n_members: number;
  score_stats: {
    avg: number | null;
    median: number | null;
    max: number | null;
    min: number | null;
    bands: Record<string, number>;
  };
  question_score_rates: Array<{
    question_id: string;
    point_code?: string | null;
    question_type?: string | null;
    score_rate: number;
    error_count: number;
  }>;
  point_score_rates: Array<{
    point_code: string;
    score_rate: number;
    question_count: number;
  }>;
  error_type_distribution: Record<string, number>;
  student_ranking: Array<{ student_id: string; total_score: number }>;
  weak_points: Array<{ point_code: string; score_rate: number; question_count: number }>;
}

// ---------------------------------------------------------------------------
// 学生端
// ---------------------------------------------------------------------------

export function uploadAnswerImage(file: File): Promise<UploadOut> {
  const form = new FormData();
  form.append("file", file);
  return apiFetch("/student/uploads", { method: "POST", body: form });
}

export function submitPaper(
  paperId: string,
  answers: Record<string, SubmitAnswer>,
): Promise<SubmitResult> {
  return apiFetch(`/student/papers/${paperId}/submit`, {
    method: "POST",
    body: JSON.stringify({ answers }),
  });
}

export function getMyResult(paperId: string): Promise<MyResult> {
  return apiFetch(`/student/papers/${paperId}/my-result`);
}

export function listMyResults(): Promise<MyResultSummary[]> {
  return apiFetch("/student/results");
}

// ---------------------------------------------------------------------------
// 教师端批改工作台
// ---------------------------------------------------------------------------

export function listGradingAssignments(classId: string): Promise<GradingAssignment[]> {
  return apiFetch(`/grading/assignments?class_id=${encodeURIComponent(classId)}`);
}

export function listGradingSubmissions(paperId: string): Promise<GradingSubmission[]> {
  return apiFetch(`/grading/assignments/${paperId}/submissions`);
}

export function getGradingSubmission(submissionId: string): Promise<GradingSubmissionDetail> {
  return apiFetch(`/grading/submissions/${submissionId}`);
}

export function reviewSubmission(
  submissionId: string,
  items: ReviewItemPayload[],
): Promise<{ sampling_done: boolean; total_score: number }> {
  return apiFetch(`/grading/submissions/${submissionId}/review`, {
    method: "POST",
    body: JSON.stringify({ items }),
  });
}

export function regradeSubmission(submissionId: string): Promise<{ status: string }> {
  return apiFetch(`/grading/submissions/${submissionId}/regrade`, { method: "POST" });
}

export function publishAssignment(paperId: string): Promise<{ published: number }> {
  return apiFetch(`/grading/assignments/${paperId}/publish`, { method: "POST" });
}

export function getAssignmentStats(paperId: string): Promise<AssignmentStats> {
  return apiFetch(`/grading/assignments/${paperId}/stats`);
}

export function setSamplingRatio(
  paperId: string,
  classId: string,
  samplingRatio: number | null,
): Promise<SamplingRatioOut> {
  return apiFetch(`/grading/assignments/${paperId}/sampling-ratio`, {
    method: "PUT",
    body: JSON.stringify({ class_id: classId, sampling_ratio: samplingRatio }),
  });
}

export function getQualityReport(params: {
  class_id?: string;
  paper_id?: string;
}): Promise<GradingQualityReport> {
  const q = new URLSearchParams();
  if (params.class_id) q.set("class_id", params.class_id);
  if (params.paper_id) q.set("paper_id", params.paper_id);
  return apiFetch(`/grading/quality-report?${q.toString()}`);
}