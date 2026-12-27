import { apiFetch, apiFetchResponse } from "./client";

export interface QuestionGenerateRequest {
  point_codes: string[];
  difficulty: "L1" | "L2" | "L3" | "L4";
  question_type: "单选" | "多选" | "填空" | "解答" | "选做";
  count: number;
  scene?: string;
  kind?: "原创" | "变式" | "压轴";
}

export interface QuestionItem {
  id: string;
  stem: string;
  options: string[];
  answer?: string | null;
  solution?: string | null;
  question_type: string;
  difficulty: string;
  point_code?: string | null;
  source: string;
  review_status: string;
  predicted_difficulty?: string | null;
}

export interface QuestionListResponse {
  total: number;
  items: QuestionItem[];
}

export interface PaperItem {
  question_id: string;
  order_index: number;
  score: number;
  section?: string | null;
  stem?: string | null;
  question_type?: string | null;
  difficulty?: string | null;
}

export interface PaperOut {
  id: string;
  title: string;
  scene?: string | null;
  total_score: number;
  status: string;
  items: PaperItem[];
}

export interface PaperListResponse {
  total: number;
  items: PaperOut[];
}

export interface PaperGenerateRequest {
  title: string;
  scene?: string;
  mode?: "random" | "custom";
  point_codes?: string[];
  difficulty?: string;
  question_count?: number;
  total_score?: number;
  question_ids?: string[];
}

export function generateQuestions(payload: QuestionGenerateRequest): Promise<QuestionItem[]> {
  return apiFetch("/question/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listQuestions(params?: {
  review_status?: string;
  point_code?: string;
  limit?: number;
}): Promise<QuestionListResponse> {
  const query = new URLSearchParams();
  if (params?.review_status) query.set("review_status", params.review_status);
  if (params?.point_code) query.set("point_code", params.point_code);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiFetch(`/question/list${suffix}`);
}

export function reviewQuestion(
  questionId: string,
  decision: "approve" | "reject",
  comment?: string,
): Promise<QuestionItem> {
  return apiFetch(`/question/${questionId}/review`, {
    method: "POST",
    body: JSON.stringify({ decision, comment }),
  });
}

export function dedupQuestions(questionIds: string[] = []): Promise<{
  duplicate_groups: string[][];
  kept_ids: string[];
}> {
  return apiFetch("/question/dedup", {
    method: "POST",
    body: JSON.stringify({ question_ids: questionIds }),
  });
}

export function predictDifficulty(payload: {
  stem: string;
  options?: string[];
  solution?: string;
  question_type?: string;
}): Promise<{ difficulty: string; confidence: number; model: string }> {
  return apiFetch("/question/difficulty-predict", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function generatePaper(payload: PaperGenerateRequest): Promise<PaperOut> {
  return apiFetch("/papers/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listPapers(limit = 20): Promise<PaperListResponse> {
  return apiFetch(`/papers?limit=${limit}`);
}

export function publishPaper(paperId: string): Promise<PaperOut> {
  return apiFetch(`/papers/${paperId}/publish`, { method: "POST" });
}

export async function exportPaper(paperId: string): Promise<{ filename: string; content: string }> {
  const response = await apiFetchResponse(`/papers/${paperId}/export`);
  const content = await response.text();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="?([^";]+)"?/);
  return { filename: match?.[1] ?? `paper_${paperId}.md`, content };
}
