import { apiFetch, apiFetchResponse } from "./client";

export interface LessonPlan {
  id: string;
  title: string;
  topic: string;
  lesson_type: string;
  content: Record<string, unknown>;
  full_text?: string | null;
  point_codes: string[];
  created_at: string;
}

export interface LessonPlanListResponse {
  total: number;
  items: LessonPlan[];
}

export interface GenerateLessonPlanPayload {
  topic: string;
  lesson_type: "新授课" | "习题课" | "试卷讲评课" | "高三复习课";
  point_codes?: string[];
  class_id?: string;
  // 以下为对话式提取的扩展可选字段：不传时后端保持原生成逻辑
  class_hours?: number;
  knowledge_points?: string[];
  class_level_description?: string;
  template_id?: string;
}

export function generateLessonPlan(payload: GenerateLessonPlanPayload): Promise<LessonPlan> {
  return apiFetch("/lesson-plans/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listLessonPlans(limit = 20): Promise<LessonPlanListResponse> {
  return apiFetch(`/lesson-plans?limit=${limit}`);
}

export interface KnowledgeOption {
  name: string;
  point_code: string;
  theme: string;
}

/** 围绕授课课题推荐相关知识点可选项。 */
export function listKnowledgeOptions(
  topic: string,
  limit = 8,
): Promise<{ topic: string; options: KnowledgeOption[] }> {
  return apiFetch(
    `/lesson-plans/knowledge-options?topic=${encodeURIComponent(topic)}&limit=${limit}`,
  );
}

export interface TemplateChapter {
  level: number;
  title: string;
}

export interface LessonPlanTemplate {
  id: string;
  name: string;
  format: string;
  subject?: string | null;
  description?: string | null;
  chapters: TemplateChapter[];
  source: "builtin" | "upload";
  is_builtin: boolean;
  can_delete: boolean;
  created_by?: string | null;
  created_at?: string | null;
}

export interface TemplateLibraryResponse {
  total: number;
  builtin_count: number;
  upload_count: number;
  items: LessonPlanTemplate[];
}

/** 模板库：内置模板 + 所有教师上传模板（共享浏览）。 */
export async function listLessonPlanTemplates(): Promise<LessonPlanTemplate[]> {
  const res = await apiFetch<TemplateLibraryResponse>("/lesson-plans/template-library");
  return res.items;
}

/** 上传学校模板（.docx/.md/.txt），解析章节框架后返回新模板。 */
export function uploadLessonPlanTemplate(
  file: File,
  description?: string,
): Promise<LessonPlanTemplate> {
  const form = new FormData();
  form.append("file", file);
  if (description) form.append("description", description);
  return apiFetch("/lesson-plans/template-library/upload", {
    method: "POST",
    body: form,
  });
}

/** 删除上传模板（内置模板/非本人后端会拒绝）。 */
export function deleteLessonPlanTemplate(id: string): Promise<void> {
  return apiFetch(`/lesson-plans/template-library/${id}`, { method: "DELETE" });
}

/** 删除教案（非创建者后端会拒绝）。 */
export function deleteLessonPlan(id: string): Promise<void> {
  return apiFetch(`/lesson-plans/${id}`, { method: "DELETE" });
}

/** 过滤文件名中的非法字符（\ / : * ? " < > |）与控制字符，避免下载失败。 */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .trim()
    .replace(/\.{1,}$/, "");
  return cleaned || "教案";
}

/** 导出教案为 Markdown 文件下载。 */
export async function exportLessonPlan(plan: LessonPlan): Promise<void> {
  const response = await apiFetchResponse(`/lesson-plans/${plan.id}/export`);
  if (!response.ok) throw new Error("教案导出失败");
  const text = await response.text();
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${sanitizeFilename(plan.title)}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
