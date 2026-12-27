import { apiFetch } from "./client";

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

export function generateLessonPlan(payload: {
  topic: string;
  lesson_type: "新授课" | "习题课" | "试卷讲评课" | "高三复习课";
  point_codes?: string[];
}): Promise<LessonPlan> {
  return apiFetch("/lesson-plans/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listLessonPlans(limit = 20): Promise<LessonPlanListResponse> {
  return apiFetch(`/lesson-plans?limit=${limit}`);
}
