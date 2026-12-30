import { apiFetch, apiFetchResponse } from "./client";

export type Difficulty = "L1" | "L2" | "L3" | "L4";
export type QuestionType = "单选" | "多选" | "填空" | "解答" | "选做";
export type SourceMode = "fast" | "hybrid" | "new";

export interface QuestionGenerateRequest {
  point_codes: string[];
  difficulty: Difficulty;
  question_type: QuestionType;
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
  question_category?: string | null;
}

export interface QuestionListResponse {
  total: number;
  items: QuestionItem[];
}

export interface KnowledgePointStockItem {
  point_code: string;
  name: string;
  theme?: string | null;
  level?: string | null;
  book?: string | null;
  chapter?: string | null;
  section?: string | null;
  /** stock[难度][题型] = 可用题数 */
  stock: Record<string, Record<string, number>>;
  stock_total: number;
}

export interface KnowledgePointListResponse {
  total: number;
  items: KnowledgePointStockItem[];
}

export interface TextbookPoint {
  point_code: string;
  name: string;
  order_index: number;
  treatment?: string | null;
  depth?: string | null;
}

export interface TextbookSection {
  section: string;
  points: TextbookPoint[];
}

export interface TextbookChapter {
  chapter: string;
  point_count: number;
  sections: TextbookSection[];
}

export interface TextbookBook {
  book: string;
  point_count: number;
  chapters: TextbookChapter[];
}

export interface TextbookEdition {
  code: string;
  name: string;
  point_count: number;
}

export interface TextbookTree {
  editions: TextbookEdition[];
  edition: string | null;
  books: TextbookBook[];
}

export interface BlueprintItem {
  point_code: string;
  difficulty: Difficulty;
  question_type: QuestionType;
  count: number;
  score: number;
}

export interface FillReportItem {
  point_code: string;
  difficulty: string;
  question_type: string;
  requested: number;
  selected: number;
  missing: number;
  score: number;
}

export interface StructureIssue {
  code: string;
  message: string;
  detail?: Record<string, unknown>;
}

export interface StructureCheck {
  passed: boolean;
  tolerance?: number;
  issues: StructureIssue[];
  point_coverage?: {
    target: string[];
    covered: string[];
    missing: string[];
    ratio: number;
    target_count?: number;
    covered_count?: number;
    expected_count?: number;
  };
  difficulty?: {
    target_ratio: Record<string, number>;
    actual_counts: Record<string, number>;
    actual_ratio: Record<string, number>;
    deviations?: Record<string, number>;
  };
  type?: {
    target_ratio: Record<string, number>;
    actual_counts: Record<string, number>;
    actual_ratio: Record<string, number>;
    deviations?: Record<string, number>;
  };
  question_count?: { actual: number; target?: number | null };
  repaired?: number;
  repairs?: {
    action: string;
    reason: string;
    point_code?: string;
    from_difficulty?: string;
    to_difficulty?: string;
    from_type?: string;
    to_type?: string;
  }[];
  checked_at?: string;
}

export interface PaperStructure {
  question_count?: number;
  mode?: string;
  source_mode?: string;
  per_score?: number;
  fill_report?: FillReportItem[];
  pending_ai?: string[];
  structure_check?: StructureCheck;
  structure_targets?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PaperItem {
  question_id: string;
  order_index: number;
  score: number;
  section?: string | null;
  stem?: string | null;
  question_type?: string | null;
  difficulty?: string | null;
  point_code?: string | null;
  answer?: string | null;
  solution?: string | null;
  source?: string | null;
  review_status?: string | null;
  question_category?: string | null;
  llm_review_status?: string | null;
  llm_review_comment?: string | null;
}

export interface PaperAssignment {
  class_id: string;
  class_name: string;
}

export interface PaperOut {
  id: string;
  title: string;
  scene?: string | null;
  total_score: number;
  status: string;
  structure?: PaperStructure;
  created_at?: string | null;
  deadline?: string | null;
  assigned_classes?: PaperAssignment[];
  items: PaperItem[];
}

export interface PaperListResponse {
  total: number;
  items: PaperOut[];
}

export interface StudentPaperItem {
  question_id: string;
  order_index: number;
  score: number;
  section?: string | null;
  stem?: string | null;
  options?: string[];
  question_type?: string | null;
  difficulty?: string | null;
  point_code?: string | null;
}

export interface StudentPaperOut {
  id: string;
  title: string;
  scene?: string | null;
  total_score: number;
  status: string;
  created_at?: string | null;
  deadline?: string | null;
  items: StudentPaperItem[];
}

export interface StudentPaperListResponse {
  total: number;
  items: StudentPaperOut[];
}

export interface PaperQuickGenerateRequest {
  title: string;
  scene?: string;
  point_codes: string[];
  question_count?: number;
  difficulty_ratio?: Record<string, number>;
  source_mode?: "new" | "hybrid" | "fast";
  /** 题型构成权重，如 {"单选": 8, "填空": 4, "解答": 4} */
  type_mix?: Record<string, number>;
  /** 题型×难度手工指定题数，如 {"解答": {"L1": 2}}；未填的格子自动分配 */
  type_diff_grid?: Record<string, Record<string, number>>;
  /** 各难度每题分值，如 {"L1": { score: 5 }} */
  level_config?: Record<string, { score?: number }>;
}

export interface PaperTaskOut {
  task_id: string;
  status: "pending" | "running" | "done" | "failed" | string;
  total: number;
  done: number;
  message?: string | null;
  paper_id?: string | null;
  error?: string | null;
}

export interface PaperGenerateRequest {
  title: string;
  scene?: string;
  mode?: "random" | "custom" | "blueprint";
  point_codes?: string[];
  difficulty?: string;
  question_count?: number;
  total_score?: number;
  question_ids?: string[];
  blueprint?: BlueprintItem[];
  source_mode?: SourceMode;
  edition?: string;
  book?: string;
  chapter?: string;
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

export function listKnowledgePoints(params?: {
  q?: string;
  theme?: string;
  edition?: string;
  book?: string;
  chapter?: string;
  limit?: number;
}): Promise<KnowledgePointListResponse> {
  const query = new URLSearchParams();
  if (params?.q) query.set("q", params.q);
  if (params?.theme) query.set("theme", params.theme);
  if (params?.edition) query.set("edition", params.edition);
  if (params?.book) query.set("book", params.book);
  if (params?.chapter) query.set("chapter", params.chapter);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiFetch(`/question/points${suffix}`);
}

export function getTextbookTree(edition?: string): Promise<TextbookTree> {
  const suffix = edition ? `?edition=${encodeURIComponent(edition)}` : "";
  return apiFetch(`/papers/textbook-tree${suffix}`);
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

export interface DedupMatch {
  kept_id: string;
  duplicate_id: string;
  total: number;
  stem: number;
  skeleton: number;
  solution: number | null;
  answer: number | null;
  options: number | null;
  exact: boolean;
  kept_stem: string;
  duplicate_stem: string;
}

export interface DedupResult {
  duplicate_groups: string[][];
  kept_ids: string[];
  threshold: number;
  matches: DedupMatch[];
}

export function dedupQuestions(questionIds: string[] = []): Promise<DedupResult> {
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

export function listPapers(limit = 50): Promise<PaperListResponse> {
  return apiFetch(`/papers?limit=${limit}`);
}

export function quickGeneratePaper(payload: PaperQuickGenerateRequest): Promise<PaperTaskOut> {
  return apiFetch("/papers/quick-generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getPaperTask(taskId: string): Promise<PaperTaskOut> {
  return apiFetch(`/papers/tasks/${taskId}`);
}

export function getPaper(paperId: string): Promise<PaperOut> {
  return apiFetch(`/papers/${paperId}`);
}

export function updatePaper(
  paperId: string,
  payload: { title?: string; scene?: string },
): Promise<PaperOut> {
  return apiFetch(`/papers/${paperId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deletePaper(paperId: string): Promise<void> {
  return apiFetch(`/papers/${paperId}`, { method: "DELETE" });
}

export function removePaperItem(paperId: string, questionId: string): Promise<PaperOut> {
  return apiFetch(`/papers/${paperId}/items/${questionId}`, { method: "DELETE" });
}

export interface PaperLlmReviewOut {
  reviewed: number;
  ok: number;
  needs_review: number;
  failed: number;
  approved: number;
}

export interface PaperSpotCheckSampleOut {
  items: PaperItem[];
  pending_count: number;
}

export interface PaperSpotCheckOut {
  passed: boolean;
  approved: number;
  remaining_pending: number;
}

export function llmReviewPaper(paperId: string): Promise<PaperLlmReviewOut> {
  return apiFetch(`/papers/${paperId}/llm-review`, { method: "POST" });
}

export function getSpotCheckSample(paperId: string, n = 3): Promise<PaperSpotCheckSampleOut> {
  return apiFetch(`/papers/${paperId}/spot-check-sample?n=${n}`);
}

export function applySpotCheck(
  paperId: string,
  passed: boolean,
  comment?: string,
): Promise<PaperSpotCheckOut> {
  return apiFetch(`/papers/${paperId}/spot-check`, {
    method: "POST",
    body: JSON.stringify({ passed, comment }),
  });
}

export function publishPaper(
  paperId: string,
  classIds?: string[],
  deadline?: string | null,
): Promise<PaperOut> {
  return apiFetch(`/papers/${paperId}/publish`, {
    method: "POST",
    body: JSON.stringify({ class_ids: classIds ?? [], deadline: deadline ?? null }),
  });
}

export function listStudentPapers(): Promise<StudentPaperListResponse> {
  return apiFetch("/student/papers");
}

export function getStudentPaper(paperId: string): Promise<StudentPaperOut> {
  return apiFetch(`/student/papers/${paperId}`);
}

export function checkPaperStructure(paperId: string, repair = true): Promise<PaperOut> {
  return apiFetch(`/papers/${paperId}/structure-check?repair=${repair ? "true" : "false"}`, {
    method: "POST",
  });
}

export async function exportPaperDocx(paperId: string): Promise<{ filename: string; blob: Blob }> {
  const response = await apiFetchResponse(`/papers/${paperId}/export/docx`);
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="?([^";]+)"?/);
  return { filename: match?.[1] ?? `paper_${paperId}.docx`, blob };
}

export async function exportPaper(paperId: string): Promise<{ filename: string; content: string }> {
  const response = await apiFetchResponse(`/papers/${paperId}/export`);
  const content = await response.text();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="?([^";]+)"?/);
  return { filename: match?.[1] ?? `paper_${paperId}.md`, content };
}
