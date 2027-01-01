import { apiFetch, apiFetchResponse } from "./client";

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
  /** false=未提供可诊断的解题步骤，此时 errors 为空不代表无错误 */
  diagnosed?: boolean;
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
  /** 题型（单选/多选/填空/解答），与题库原题保持一致 */
  question_type?: string | null;
  /** 选择题选项（原样保存，可能带 A. 前缀） */
  options?: string[];
  point_code?: string | null;
  error_type?: string | null;
  diagnosis: Record<string, unknown>;
  tutoring_summary?: string | null;
  /** 是否已通过「去做错题」答对并标记为已掌握 */
  mastered?: boolean;
  /** 学生当时的作答内容（用于「导入错题本即诊断」） */
  student_answer?: string | null;
  mastered_at?: string | null;
  created_at: string;
}

export interface NotebookListResponse {
  total: number;
  items: NotebookItem[];
}

export interface NotebookCheckResponse {
  correct: boolean;
  mastered: boolean;
  feedback: string;
  correct_answer?: string | null;
  solution?: string | null;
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

/** 错题本「去做错题」：核对答案，答对后后端自动标记已掌握 */
export function checkNotebookAnswer(payload: {
  source: "notebook" | "agent";
  item_id: string;
  answer_text: string;
}): Promise<NotebookCheckResponse> {
  return apiFetch("/notebook/practice/check", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type NotebookExportFormat = "pdf" | "docx";
export type NotebookExportStatus = "all" | "pending" | "mastered";

/** 导出错题本为 PDF / Word，返回文件内容与文件名 */
export async function exportNotebook(options: {
  format: NotebookExportFormat;
  point_code?: string;
  error_type?: string;
  status?: NotebookExportStatus;
}): Promise<{ filename: string; blob: Blob }> {
  const query = new URLSearchParams();
  query.set("format", options.format);
  if (options.point_code) query.set("point_code", options.point_code);
  if (options.error_type) query.set("error_type", options.error_type);
  if (options.status) query.set("status", options.status);
  const response = await apiFetchResponse(`/notebook/export?${query.toString()}`);
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  let filename = "";
  const star = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (star?.[1]) {
    try {
      filename = decodeURIComponent(star[1].trim());
    } catch {
      filename = "";
    }
  }
  if (!filename) {
    const plain = disposition.match(/filename="?([^";]+)"?/);
    filename = plain?.[1] ?? `notebook.${options.format}`;
  }
  return { filename, blob };
}
