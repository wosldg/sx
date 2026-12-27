import { apiFetch } from "./client";

export interface RecognizeResponse {
  submission_id: string;
  status: string;
  latex: string;
  recognized_text: string;
  structured_steps: Array<{ index?: number; content?: string }>;
  note?: string;
}

export interface ErrorItem {
  step_index?: number | null;
  error_type: string;
  location?: string | null;
  reason?: string | null;
}

export interface DiagnoseResponse {
  submission_id?: string | null;
  error_count: number;
  errors: ErrorItem[];
  weak_points: string[];
  summary: string;
  notebook_id?: string | null;
}

export interface NotebookItem {
  id: string;
  user_id: string;
  submission_id?: string | null;
  question_text?: string | null;
  point_code?: string | null;
  error_type?: string | null;
  diagnosis: Record<string, unknown>;
  tutoring_summary?: string | null;
  created_at: string;
}

export interface NotebookListResponse {
  total: number;
  items: NotebookItem[];
}

export function recognizeMathImage(
  file: File,
  options?: { textHint?: string; classId?: string },
): Promise<RecognizeResponse> {
  const form = new FormData();
  form.append("file", file);
  if (options?.textHint) form.append("text_hint", options.textHint);
  if (options?.classId) form.append("class_id", options.classId);
  return apiFetch("/ocr/math-recognize", { method: "POST", body: form });
}

export function diagnose(payload: {
  submission_id?: string;
  steps_text?: string;
  standard_solution?: string;
  point_code?: string;
  question_text?: string;
}): Promise<DiagnoseResponse> {
  return apiFetch("/correction/diagnose", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function tutorChat(payload: {
  message: string;
  session_id?: string;
  submission_id?: string;
  context?: string;
}): Promise<{ session_id: string; answer: string }> {
  return apiFetch("/correction/tutor/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listNotebook(params?: {
  point_code?: string;
  error_type?: string;
  limit?: number;
}): Promise<NotebookListResponse> {
  const query = new URLSearchParams();
  if (params?.point_code) query.set("point_code", params.point_code);
  if (params?.error_type) query.set("error_type", params.error_type);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiFetch(`/notebook${suffix}`);
}
