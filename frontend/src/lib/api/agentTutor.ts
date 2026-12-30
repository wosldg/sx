/**
 * 智能辅导多智能体服务层
 * 封装 /tutor/agent/* 端点（普通请求走 apiFetch，SSE 走原生 fetch）
 */
import { apiFetch, apiFetchResponse } from "./client";
import { useAuthStore } from "@/stores/auth-store";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";

/** 后端统一响应信封 {success, message, data} */
export interface ApiEnvelope<T> {
  success: boolean;
  message?: string;
  data?: T;
}

export interface AgentQueryRequest {
  question: string;
  mode?: string;
  has_image?: boolean;
  knowledge_point_id?: string;
  answer_mode?: string;
  skill_type?: string | null;
  student_id?: string;
  /** 使用角色：student / teacher（教师端影响讲解视角与提示词） */
  audience?: string;
  /** 教师端任务：variant（变式命题） */
  teacher_task?: string;
  conversation_context?: string;
}

export interface AgentQueryData {
  routed_agent?: string;
  intent?: string;
  result?: Record<string, unknown>;
}

/** SSE 事件（type: route | meta | token | result | done | error） */
export interface AgentSSEEvent {
  type: "route" | "meta" | "token" | "result" | "done" | "error";
  agent?: string;
  intent?: string;
  content?: string;
  knowledge_point?: string;
  state?: string;
  [key: string]: unknown;
}

export interface AgentStreamHandlers {
  onRoute?: (agent: string, intent: string) => void;
  onMeta?: (evt: AgentSSEEvent) => void;
  onToken?: (text: string) => void;
  onResult?: (evt: AgentSSEEvent) => void;
}

/** 非流式智能辅导查询 */
export function agentQuery(body: AgentQueryRequest): Promise<ApiEnvelope<AgentQueryData>> {
  return apiFetch<ApiEnvelope<AgentQueryData>>("/tutor/agent/query", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * SSE 流式智能辅导：原生 fetch 拼 URL + Authorization Bearer（从 auth store 读取），
 * 解析 data: 行逐事件回调。
 */
export async function agentStream(
  body: AgentQueryRequest,
  handlers: AgentStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const token = useAuthStore.getState().accessToken || "";
  const response = await fetch(`${API_BASE.replace(/\/$/, "")}/tutor/agent/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    credentials: "omit",
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) throw new Error(`stream http ${response.status}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handleEvent = (raw: string) => {
    let evt: AgentSSEEvent | null = null;
    try {
      evt = JSON.parse(raw) as AgentSSEEvent;
    } catch {
      return; // skip malformed lines
    }
    if (!evt || typeof evt !== "object") return;
    if (evt.type === "route") handlers.onRoute?.(evt.agent || "", evt.intent || "");
    else if (evt.type === "meta") handlers.onMeta?.(evt);
    else if (evt.type === "token") handlers.onToken?.(String(evt.content || ""));
    else if (evt.type === "result") handlers.onResult?.(evt);
    else if (evt.type === "done") return;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      const evtRaw = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = evtRaw.split("\n").find((l) => l.startsWith("data: "));
      if (line) handleEvent(line.slice(6).trim());
    }
  }
  // 冲刷末尾未闭合的事件块
  const tail = buffer.trim();
  if (tail.startsWith("data: ")) handleEvent(tail.slice(6).trim());
}

/** 学情分析 */
export function getAnalysis(studentId: string): Promise<ApiEnvelope<Record<string, unknown>>> {
  return apiFetch<ApiEnvelope<Record<string, unknown>>>(`/tutor/agent/analysis/${studentId}`);
}

/** 代码练习 */
export function codeExercise(body: {
  question: string;
  sub_intent?: string;
  knowledge_point?: string;
  code_snippet?: string;
  difficulty?: string;
}): Promise<ApiEnvelope<Record<string, unknown>>> {
  return apiFetch<ApiEnvelope<Record<string, unknown>>>("/tutor/agent/code-exercise", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** 多模态生成（示意图 / 视频脚本） */
export function multimodalGenerate(body: {
  topic: string;
  diagram_type?: string;
  content?: string;
  question?: string;
}): Promise<ApiEnvelope<Record<string, unknown>>> {
  return apiFetch<ApiEnvelope<Record<string, unknown>>>("/tutor/agent/multimodal-generate", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** 白板步骤校验 */
export interface WhiteboardValidateResult {
  is_correct?: boolean;
  feedback?: string;
  suggestion?: string;
}

export function whiteboardValidate(body: {
  session_id: string;
  step_index: number;
  step_content: string;
  expected_answer?: string;
}): Promise<ApiEnvelope<WhiteboardValidateResult>> {
  return apiFetch<ApiEnvelope<WhiteboardValidateResult>>("/tutor/agent/whiteboard-validate", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

// ============ 视频教学（可灵文生视频） ============

/** 单场景视频任务（后端提交可灵后的任务项 + 前端轮询状态） */
export interface VideoSceneTask {
  scene_index: number;
  task_id: string;
  prompt: string;
  narration?: string;
  duration?: number;
  error?: string;
  /** 前端状态：processing / succeeded / failed */
  status?: string;
  video_url?: string;
}

export interface VideoGenerateData {
  video_script?: {
    title: string;
    duration_seconds: number;
    scenes: Array<{ index: number; duration: number; visual: string; narration: string; key_points: string[] }>;
  };
  tasks: VideoSceneTask[];
  kling_configured: boolean;
}

export function videoGenerate(body: { topic: string; question?: string }): Promise<ApiEnvelope<VideoGenerateData>> {
  return apiFetch<ApiEnvelope<VideoGenerateData>>("/tutor/agent/video-generate", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function videoStatus(taskId: string): Promise<ApiEnvelope<{ task_status: string; video_url?: string; task_status_msg?: string }>> {
  return apiFetch<ApiEnvelope<{ task_status: string; video_url?: string; task_status_msg?: string }>>(`/tutor/agent/video-status/${taskId}`);
}

// ============ 视频教学（HyperFrames 本地渲染） ============

export interface VideoRenderInfo {
  task_id: string;
  /** scripting / composing / rendering / done / failed */
  status: string;
  video_url?: string;
  error?: string;
  topic?: string;
}

export function videoRender(body: { topic: string; question?: string }): Promise<ApiEnvelope<{ task_id: string; status: string }>> {
  return apiFetch<ApiEnvelope<{ task_id: string; status: string }>>("/tutor/agent/video-render", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function videoRenderStatus(taskId: string): Promise<ApiEnvelope<VideoRenderInfo>> {
  return apiFetch<ApiEnvelope<VideoRenderInfo>>(`/tutor/agent/video-render/${taskId}`);
}

/** 带鉴权拉取视频文件并转为 blob URL（<video> 标签无法携带 Authorization 头） */
export async function videoFileBlobUrl(videoPath: string): Promise<string> {
  const name = videoPath.split("/").pop() || videoPath;
  const response = await apiFetchResponse(`/tutor/agent/video-file/${name}`, {}, { retries: 1 });
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

// ============ 错题本 ============

export interface ErrorBookItem {
  id?: string | number;
  topic: string;
  question?: string;
  student_answer?: string;
  correct_answer?: string;
  error_type?: string;
  source?: string;
  /** 是否已通过「去做错题」答对并标记为已掌握 */
  mastered?: boolean;
  created_at?: string;
}

export function listErrorBook(): Promise<ApiEnvelope<{ errors: ErrorBookItem[] }>> {
  return apiFetch<ApiEnvelope<{ errors: ErrorBookItem[] }>>("/tutor/agent/error-book");
}

export function addErrorBook(body: {
  topic: string;
  question?: string;
  student_answer?: string;
  correct_answer?: string;
  error_type?: string;
  source?: string;
}): Promise<ApiEnvelope<unknown>> {
  return apiFetch<ApiEnvelope<unknown>>("/tutor/agent/error-book", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function deleteErrorBook(id: string | number): Promise<ApiEnvelope<unknown>> {
  return apiFetch<ApiEnvelope<unknown>>(`/tutor/agent/error-book/${id}`, {
    method: "DELETE",
  });
}
