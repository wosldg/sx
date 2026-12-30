import { apiFetch } from "./client";

export type WorkbenchEntity = "records" | "knowledge" | "reports" | "settings";

export interface RawRecord {
  id: string;
  period: string;
  data_type: "成绩" | "作业" | "出勤" | string;
  student_name: string;
  class_name: string;
  point_code: string;
  knowledge_name: string;
  theme: string;
  score_rate: number | null;
  attendance_rate: number | null;
  note: string;
  source: string;
  recorded_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface KnowledgeStat {
  id: string;
  period: string;
  point_code: string;
  knowledge_name: string;
  theme: string;
  mastery: number | null;
  prev_mastery: number | null;
  delta: number | null;
  weak_level: string;
  remedy_advice: string;
  remedy_status: string;
  source: string;
  updated_label: string;
}

export interface WorkbenchReport {
  id: string;
  title: string;
  period: string;
  compare_period: string;
  class_name: string;
  class_avg: number | null;
  prev_avg: number | null;
  improvement: number | null;
  weak_count: number;
  improved_count: number;
  tier_summary: string;
  body: string;
  author: string;
  generated_at: string;
  source: string;
}

export interface WorkbenchSetting {
  id: string;
  config_name: string;
  teacher_name: string;
  class_name: string;
  current_period: string;
  compare_period: string;
  weak_line: number;
  watch_line: number;
  extend_line: number;
  basic_line: number;
  attendance_warn_line: number;
  note: string;
  demo_state: string;
  updated_label: string;
}

export interface WorkbenchBootstrap {
  records: RawRecord[];
  knowledge: KnowledgeStat[];
  reports: WorkbenchReport[];
  settings: WorkbenchSetting[];
}

export interface WorkbenchSeedPayload {
  settings: Partial<WorkbenchSetting>;
  records: Array<Partial<RawRecord>>;
  knowledge: Array<Partial<KnowledgeStat>>;
  reports: Array<Partial<WorkbenchReport>>;
}

const BASE = "/analytics/workbench";

export function bootstrapWorkbench(): Promise<WorkbenchBootstrap> {
  return apiFetch(`${BASE}/bootstrap`);
}

export function createWorkbenchItems<T extends WorkbenchEntity>(
  entity: T,
  payload: Record<string, unknown> | Array<Record<string, unknown>>,
): Promise<{ total: number; items: Array<Record<string, unknown>> }> {
  return apiFetch(`${BASE}/${entity}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateWorkbenchItem(
  entity: WorkbenchEntity,
  id: string,
  patch: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return apiFetch(`${BASE}/${entity}/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function deleteWorkbenchItem(
  entity: WorkbenchEntity,
  id: string,
): Promise<{ deleted: number }> {
  return apiFetch(`${BASE}/${entity}/${id}`, { method: "DELETE" });
}

export function purgeDemoData(): Promise<{ deleted: number }> {
  return apiFetch(`${BASE}/demo/purge`, { method: "DELETE" });
}

export function seedDemoData(payload: WorkbenchSeedPayload): Promise<{
  seeded: boolean;
  counts: Record<string, number>;
}> {
  return apiFetch(`${BASE}/seed`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
