"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import {
  Bot, BookOpen, CheckCircle2, Copy, Eraser, History,
  ImagePlus, Lightbulb, Loader2, Menu, Network, Pencil, Plus, RefreshCw, Search,
  Send, Target, ThumbsDown, ThumbsUp, Trash2, Video, X, XCircle, Zap,
} from "lucide-react";

import * as agentTutorApi from "@/lib/api/agentTutor";
import type { AgentQueryData, ErrorBookItem, VideoSceneTask } from "@/lib/api/agentTutor";
import * as correctionApi from "@/lib/api/correction";
import { addCompletedKp, addWeakKp, getTutorSync, recordTutorSession } from "@/lib/utils/tutorSync";
import { useAuthStore } from "@/stores/auth-store";
import CodeBlock from "@/components/tutoring/CodeBlock";
import MermaidDiagram from "@/components/tutoring/MermaidDiagram";
import KnowledgeGraphCard from "@/components/tutoring/KnowledgeGraphCard";
import type { GraphMastery } from "@/components/tutoring/KnowledgeGraphCard";
import LearningStatusCard from "@/components/tutoring/LearningStatusCard";
import ErrorBookPanel from "@/components/tutoring/ErrorBookPanel";

type AnswerMode = "direct" | "guide" | "video";
type StageKey = "识别" | "讲解" | "举例" | "练习" | "总结";
type SkillKey = "image" | "diagram" | "whiteboard" | "kg";

const STAGES: StageKey[] = ["识别", "讲解", "举例", "练习", "总结"];
// 后端状态机返回英文枚举，映射为中文阶段
const STAGE_EN: Record<string, StageKey> = { identify: "识别", explain: "讲解", example: "举例", practice: "练习", summary: "总结" };

/** Agent 名称 → 中文徽标文案 */
const AGENT_LABELS: Record<string, string> = {
  knowledge: "知识点辅导 Agent",
  code: "代码练习 Agent",
  multimodal: "多模态生成 Agent",
  analysis: "学情分析 Agent",
  photo: "拍照答疑 Agent",
  tutoring: "智能辅导 Agent",
};

interface GraphNodeLite {
  name: string;
  difficulty?: number;
  description?: string;
}

interface VideoScript {
  title: string;
  duration_seconds: number;
  scenes: Array<{ index: number; duration: number; visual: string; narration: string; key_points: string[] }>;
}

interface Msg {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  created_at: number;
  agent?: string;
  stage?: StageKey;
  topic?: string;
  guideEntry?: boolean;
  actions?: boolean;
  errorBook?: boolean;
  /** 知识图谱技能：本条气泡附带知识图谱卡片 */
  kg?: { primary: string; primaryDescription?: string; prerequisites: GraphNodeLite[]; related: GraphNodeLite[] };
  /** 解题白板技能：分步解题引导（任务说明 + 学生作答 + 逐步骤 AI 校验；reference 仅用于判分不展示） */
  wbSolution?: { steps: Array<{ title: string; content: string; prompt?: string; reference?: string }>; answer: string };
  /** 视频教学模式：微讲解视频脚本（场景+旁白+要点） */
  videoScript?: VideoScript;
  /** 视频教学：可灵文生视频任务（每场景一条，前端轮询状态 + 顺序播放） */
  videoTasks?: VideoSceneTask[];
  /** 视频教学：HyperFrames 本地渲染任务（脚本→HTML→MP4，前端轮询状态） */
  videoRender?: { task_id: string; status: string; video_url?: string; error?: string; topic?: string };
  /** 失败兜底：标记本条为错误气泡（红色样式），并携带可重试参数（同参重发） */
  error?: boolean;
  retry?: { type: "agent" | "video"; question: string; skillType?: string };
  /** SSE 流式输出中（气泡尾部显示流式光标） */
  streaming?: boolean;
}

/** 解题白板分步条目（AI 逐步骤校验） */
interface WbStep {
  id: string;
  text: string;
  isCorrect: boolean | null;
  feedback: string;
  suggestion: string;
}

interface Session {
  id: string;
  title: string;
  messages: Msg[];
  created: number;
}

const HKEY = "tutor_sessions_v1";

const loadSessions = (): Session[] => {
  try { return JSON.parse(localStorage.getItem(HKEY) || "[]"); } catch { return []; }
};

// 欢迎页示例问题：点击自动发送，分别命中 4 大能力链路（讲解/示意图/分步解题/知识图谱）
const presetQuestions = [
  { label: "讲解函数单调性", query: "讲解函数单调性" },
  { label: "生成导数知识流程图", query: "生成导数知识流程图" },
  { label: "分步解题：已知 f(x)=2x+1，求 f(3)", query: "已知 f(x)=2x+1，求 f(3)，请分步解题" },
  { label: "梳理圆锥曲线的知识图谱", query: "梳理圆锥曲线的知识图谱" },
];

/** 技能标签：点击按钮 → 输入框上方出现胶囊标签 + 占位符切换，发送时携带 skill_type 强制后端走对应能力链路 */
const SKILL_META: Record<SkillKey, { label: string; icon: React.ReactNode; placeholder: string; skillType: string }> = {
  image: { label: "图片答疑", icon: <ImagePlus size={13} />, placeholder: "上传题目图片或输入问题，我来帮你解答", skillType: "image" },
  diagram: { label: "生成示意图", icon: <Network size={13} />, placeholder: "描述你想要的示意图内容，例如：导数知识流程图", skillType: "diagram" },
  whiteboard: { label: "解题白板", icon: <Lightbulb size={13} />, placeholder: "输入题目，开启交互式分步解题", skillType: "whiteboard" },
  kg: { label: "知识图谱", icon: <BookOpen size={13} />, placeholder: "输入知识点，生成对应的知识依赖图谱", skillType: "knowledge_graph" },
};

const footerSkills: Array<{ label: string; icon: React.ReactNode; action: SkillKey | "errorbook" }> = [
  { label: "图片答疑", icon: <ImagePlus size={13} />, action: "image" },
  { label: "生成示意图", icon: <Network size={13} />, action: "diagram" },
  { label: "解题白板", icon: <Lightbulb size={13} />, action: "whiteboard" },
  { label: "知识图谱", icon: <BookOpen size={13} />, action: "kg" },
  { label: "我的错题本", icon: <BookOpen size={13} />, action: "errorbook" },
];

const answerModes: { key: AnswerMode; label: string }[] = [
  { key: "direct", label: "直接讲解" }, { key: "guide", label: "引导模式" }, { key: "video", label: "视频教学" },
];

/** 会话列表相对时间：当天 HH:mm / 昨天 / M月D日 */
const relTime = (ts: number): string => {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "昨天";
  return d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
};

const downloadMd = (name: string, text: string) => {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
};

// ============ 气泡内容渲染（模块级，无状态） ============

/** LaTeX 公式渲染：兼容 $$...$$/\\[...\\] 独立公式（块级）+ $...$/\\(...\\) 行内公式，KaTeX 渲染，失败降级为原文 */
function renderMath(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  // 兼容 LLM 输出的转义 \$：统一还原为 $ 后再匹配
  const src = text.replace(/\\\$/g, "$");
  // 注意：\( ... \) 分支必须允许内容含反斜杠（如 \( \frac{x}{y} \)），OCR/LLM 常用此定界符
  const regex = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g;
  let last = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(src)) !== null) {
    if (m.index > last) out.push(<span key={`${keyPrefix}-t${idx}`}>{src.slice(last, m.index)}</span>);
    const isDisplay = m[1] !== undefined || m[2] !== undefined;
    const tex = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").trim();
    let html: string;
    try {
      html = katex.renderToString(tex, { displayMode: isDisplay, throwOnError: false, strict: false });
    } catch {
      html = tex;
    }
    out.push(
      isDisplay
        ? <div key={`${keyPrefix}-d${idx}`} className="my-1.5 overflow-x-auto py-0.5" dangerouslySetInnerHTML={{ __html: html }} />
        : <span key={`${keyPrefix}-i${idx}`} dangerouslySetInnerHTML={{ __html: html }} />,
    );
    last = m.index + m[0].length;
    idx += 1;
  }
  if (last < src.length) out.push(<span key={`${keyPrefix}-t${idx}`}>{src.slice(last)}</span>);
  return out;
}

/** 行内解析：**加粗**（主题色高亮，内部公式照常渲染）+ `行内代码` + $LaTeX$ 公式 + 知识点术语浅色底 */
function renderInline(text: string, topic?: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const boldParts = text.split(/\*\*(.+?)\*\*/g);
  boldParts.forEach((p, i) => {
    if (i % 2 === 1) {
      // 加粗段内的公式同样走 KaTeX，避免显示原始 LaTeX
      out.push(<strong key={`b${i}`} className="font-bold text-[#5a9e8e]">{renderMath(p, `b${i}`)}</strong>);
    } else if (p) {
      const codeParts = p.split(/`([^`]+)`/g);
      // 反引号未配对时，最后一段其实是普通文本而非代码
      const oddBacktick = (p.match(/`/g) || []).length % 2 === 1;
      codeParts.forEach((cp, ci) => {
        const isCode = ci % 2 === 1 && !(oddBacktick && ci === codeParts.length - 1);
        if (isCode) {
          // 代码段内容若整体是公式（LLM 常用反引号包裹公式），仍按公式渲染
          if (/^\s*\$[^$]+\$\s*$/.test(cp)) {
            out.push(<React.Fragment key={`c${i}-${ci}`}>{renderMath(cp, `c${i}-${ci}`)}</React.Fragment>);
          } else {
            out.push(<code key={`c${i}-${ci}`} className="rounded bg-[#edf2ee] px-1 py-px font-mono text-xs text-[#25584B]">{cp}</code>);
          }
        } else if (cp) {
          // 知识点术语高亮：仅短术语（2-8 字）避免大面积着色
          if (topic && topic.length >= 2 && topic.length <= 8 && cp.includes(topic)) {
            const segs = cp.split(topic);
            segs.forEach((sg, si) => {
              if (sg) out.push(<React.Fragment key={`s${i}-${ci}-${si}`}>{renderMath(sg, `s${i}-${ci}-${si}`)}</React.Fragment>);
              if (si < segs.length - 1) out.push(<span key={`t${i}-${ci}-${si}`} className="rounded bg-[#5a9e8e22] px-[3px] font-semibold text-[#25584B]">{topic}</span>);
            });
          } else {
            out.push(<React.Fragment key={`p${i}-${ci}`}>{renderMath(cp, `p${i}-${ci}`)}</React.Fragment>);
          }
        }
      });
    }
  });
  return out;
}

/** 超长段落按句号自动拆成短段（每段约 48 字内），避免整屏密排文字墙 */
function splitLongLine(line: string): string[] {
  const t = line.trim();
  if (t.length <= 60) return [line];
  const sents = t.match(/[^。！？；…]+[。！？；…]+|[^。！？；…]+$/g) || [t];
  const chunks: string[] = [];
  let cur = "";
  for (const s of sents) {
    if (cur && cur.length + s.length > 48) { chunks.push(cur); cur = s; }
    else cur += s;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function renderTextLines(lines: string[], topic?: string) {
  const out: React.ReactNode[] = [];
  lines.forEach((line, i) => {
    if (/^#{1,4}\s/.test(line)) {
      const isH4 = /^####\s/.test(line);
      // 标题内的公式同样走 KaTeX 渲染
      out.push(<div key={i} className={`font-bold text-[#5a9e8e] ${isH4 ? "text-sm" : "text-[15px]"} mb-1.5 mt-3`}>{renderInline(line.replace(/^#+\s/, ""), topic)}</div>); return;
    }
    if (/^[-*]\s/.test(line)) { out.push(<div key={i} className="mb-1 pl-3 text-[13px] leading-[2] text-[#4a6a62]">· {renderInline(line.replace(/^[-*]\s/, ""), topic)}</div>); return; }
    if (/^\d+\.\s/.test(line)) { out.push(<div key={i} className="mb-1 pl-3 text-[13px] leading-[2] text-[#4a6a62]">{renderInline(line, topic)}</div>); return; }
    if (line.trim() === "") { out.push(<div key={i} className="h-3" />); return; }
    splitLongLine(line).forEach((chunk, j) => {
      out.push(<div key={`${i}-${j}`} className="mb-1.5 text-[13px] leading-[2] text-[#25584B]">{renderInline(chunk, topic)}</div>);
    });
  });
  return out;
}

/** 按 ``` 围栏切分：mermaid → 真实 SVG 渲染；其他代码 → CodeBlock（行号+高亮+复制/运行）；文本 → 行式渲染 */
function renderContent(text: string, role: string, stage?: StageKey, topic?: string) {
  if (role === "user") return text;
  const segs: React.ReactNode[] = [];
  const parts = text.split("```");
  parts.forEach((part, pi) => {
    if (pi % 2 === 1) {
      const nl = part.indexOf("\n");
      const lang = nl >= 0 ? part.slice(0, nl).trim() : "";
      const code = (nl >= 0 ? part.slice(nl + 1) : part).replace(/\n$/, "");
      if (lang === "mermaid") segs.push(<MermaidDiagram key={`mm${pi}`} code={code} />);
      else segs.push(<CodeBlock key={`cb${pi}`} code={code} lang={lang} showRun={stage === "练习"} />);
    } else if (part.trim()) {
      segs.push(<React.Fragment key={`t${pi}`}>{renderTextLines(part.split("\n"), topic)}</React.Fragment>);
    }
  });
  return segs;
}

// ============ 气泡内子卡片 ============

/** 解题白板技能：结构化分步解题卡片（气泡内渲染，逐步骤 AI 校验绿/红高亮 + 提示） */
function WbSolutionCard({ solution }: { solution: { steps: Array<{ title: string; content: string; prompt?: string; reference?: string }>; answer: string } }) {
  type CheckState = { status: "checking" | "ok" | "fail"; feedback: string; suggestion: string };
  const [checks, setChecks] = useState<Record<number, CheckState>>({});
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const check = async (i: number) => {
    const ans = (answers[i] || "").trim();
    if (!ans) return;
    setChecks((p) => ({ ...p, [i]: { status: "checking", feedback: "", suggestion: "" } }));
    try {
      const d = await agentTutorApi.whiteboardValidate({ session_id: `wb-${Date.now()}`, step_index: i, step_content: ans, expected_answer: solution.steps[i].reference || "" });
      const r = d.data || {};
      setChecks((p) => ({ ...p, [i]: { status: r.is_correct ? "ok" : "fail", feedback: r.feedback || "", suggestion: r.suggestion || "" } }));
    } catch {
      setChecks((p) => ({ ...p, [i]: { status: "fail", feedback: "校验请求失败，请重试", suggestion: "" } }));
    }
  };
  const allOk = solution.steps.length > 0 && solution.steps.every((_, i) => checks[i]?.status === "ok");
  return (
    <div className="mb-1.5 rounded-xl border border-[#5a9e8e40] p-3" style={{ background: "linear-gradient(90deg,#5a9e8e12 0%,#fff 100%)" }}>
      <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-[#25584B]">
        <Pencil size={14} className="text-[#5a9e8e]" /> 分步解题 · 共 {solution.steps.length} 步 · 完成每步作答后点击「AI 校验」
      </div>
      <div className="flex flex-col gap-2">
        {solution.steps.map((s, i) => {
          const c = checks[i];
          const bg = c?.status === "ok" ? "bg-[#e8f5e9] border-[#66bb6a]" : c?.status === "fail" ? "bg-[#fff5f5] border-[#d46b5a]" : "bg-white border-[#f0f4ef]";
          const task = s.prompt || s.content;
          return (
            <div key={i} className={`rounded-[10px] border p-2.5 ${bg}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 text-xs leading-[1.7] text-[#25584B]">
                  <div className="mb-0.5 flex items-center gap-1 font-semibold text-[#5a9e8e]">
                    <span>{renderMath(s.title, `wbt${i}`)}</span>
                    {c?.status === "ok" && <CheckCircle2 size={13} className="text-[#2e7d32]" />}
                    {c?.status === "fail" && <XCircle size={13} className="text-[#d46b5a]" />}
                  </div>
                  <div className="whitespace-pre-wrap">{renderMath(task, `wbp${i}`)}</div>
                </div>
                <button onClick={() => void check(i)} disabled={!((answers[i] || "").trim()) || c?.status === "checking"} className="flex h-[22px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#5a9e8e] bg-white px-2 text-[11px] text-[#5a9e8e] disabled:opacity-60">
                  {c?.status === "checking" ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle2 size={11} />} AI 校验
                </button>
              </div>
              <textarea value={answers[i] || ""} onChange={(e) => setAnswers((p) => ({ ...p, [i]: e.target.value }))} placeholder="写下你这一步的作答…" rows={2} className="mt-1.5 w-full resize-none rounded-lg border border-[#f0f4ef] bg-white px-2.5 py-1.5 text-xs text-[#25584B] outline-none focus:border-[#5a9e8e]" />
              {c?.status === "fail" && (c.feedback || c.suggestion) && (
                <div className="mt-1.5 rounded-lg bg-[#ffecec] px-2 py-1.5 text-[11px] leading-[1.6] text-[#8b3a2f]">
                  {c.feedback && <div>💡 <b>问题：</b>{renderMath(c.feedback, `wbf${i}`)}</div>}
                  {c.suggestion && <div className="mt-0.5">🔧 <b>建议：</b>{renderMath(c.suggestion, `wbs${i}`)}</div>}
                </div>
              )}
              {c?.status === "ok" && <div className="mt-1 text-[11px] text-[#2e7d32]">✅ 这一步正确，可继续下一步</div>}
            </div>
          );
        })}
      </div>
      {allOk && solution.answer && (
        <div className="mt-2 rounded-lg bg-[#5a9e8e10] px-2.5 py-1.5 text-xs text-[#25584B]">🎯 <b>最终答案：</b>{renderMath(solution.answer, "wba")}</div>
      )}
    </div>
  );
}

/** 视频教学：HyperFrames 本地渲染卡片（生成中进度 / 完成后播放 MP4） */
function VideoRenderCard({ info }: { info: { task_id: string; status: string; video_url?: string; error?: string; topic?: string } }) {
  const STAGES: Array<[string, string]> = [["scripting", "① 生成脚本"], ["composing", "② 设计画面"], ["rendering", "③ 渲染视频"]];
  const stageIdx = STAGES.findIndex(([k]) => k === info.status);
  // <video> 无法带 Authorization 头，用带鉴权的 fetch 拉取后转 blob URL
  const [blobUrl, setBlobUrl] = useState("");
  useEffect(() => {
    let obj: string | null = null;
    let cancelled = false;
    if (info.status === "done" && info.video_url) {
      agentTutorApi.videoFileBlobUrl(info.video_url)
        .then((u) => { if (!cancelled) { obj = u; setBlobUrl(u); } })
        .catch(() => {});
    }
    return () => { cancelled = true; if (obj) URL.revokeObjectURL(obj); };
  }, [info.status, info.video_url]);
  return (
    <div className="mb-1.5 rounded-xl border border-[#5a9e8e40] p-3" style={{ background: "linear-gradient(90deg,#5a9e8e12 0%,#fff 100%)" }}>
      <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-[#25584B]">
        <Video size={14} className="text-[#5a9e8e]" />
        {info.status === "done" ? <>微讲解视频 · {info.topic || "已生成"}</> : info.status === "failed" ? <>视频生成失败</> : <>微讲解视频生成中…</>}
        {info.status !== "done" && info.status !== "failed" && <Loader2 size={13} className="animate-spin text-[#5a9e8e]" />}
      </div>
      {info.status === "done" && info.video_url ? (
        blobUrl ? (
          <video src={blobUrl} controls className="max-h-[360px] w-full rounded-[10px] border border-[#f0f4ef] bg-black" />
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-[10px] border border-[#f0f4ef] bg-[#f5f7f3] py-8 text-xs text-[#4a6a62]"><Loader2 size={14} className="animate-spin text-[#5a9e8e]" /> 视频加载中…</div>
        )
      ) : info.status === "failed" ? (
        <div className="rounded-md bg-[#d46b5a10] px-2.5 py-2 text-xs text-[#d46b5a]">{info.error || "渲染失败，请稍后重试"}</div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {STAGES.map(([k, label], i) => (
            <div key={k} className="flex items-center gap-2 rounded-[10px] border border-[#f0f4ef] bg-white px-2.5 py-1.5 text-xs text-[#4a6a62]">
              {i < stageIdx ? <CheckCircle2 size={14} className="text-[#2e7d32]" /> : i === stageIdx ? <Loader2 size={14} className="animate-spin text-[#5a9e8e]" /> : <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#e3ece6]" />}
              <span className={i <= stageIdx ? "font-semibold text-[#5a9e8e]" : ""}>{label}</span>
              {i === stageIdx && k === "rendering" && <span className="text-[#9db8b0]">（逐帧渲染，约 1-3 分钟）</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============ 通用弹窗外壳 ============

function ModalShell({ title, onClose, children, width = 560 }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4" onClick={onClose}>
      <div className="flex max-h-[86vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-xl" style={{ maxWidth: width }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[#f0f4ef] px-5 py-3">
          <span className="text-sm font-bold text-[#25584B]">{title}</span>
          <button onClick={onClose} className="cursor-pointer border-none bg-none text-[#9db8b0] hover:text-[#25584B]"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

// ============ 页面主体 ============

export default function SmartTutoringPage() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const messagesRef = useRef<Msg[]>([]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [answerMode, setAnswerMode] = useState<AnswerMode>("direct");
  // 当前激活的技能标签（同一时间只激活一个，切换自动替换，× 关闭回到普通对话）
  const [activeSkill, setActiveSkill] = useState<SkillKey | null>(null);
  const [stageIdx, setStageIdx] = useState(0);
  const [sessions, setSessions] = useState<Session[]>(loadSessions);
  // 会话历史侧边栏（左侧可折叠）
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sessionSearch, setSessionSearch] = useState("");
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const currentSessionIdRef = useRef<string | null>(null);
  const setCurrentSession = (id: string | null) => { currentSessionIdRef.current = id; setCurrentSessionId(id); };
  // AI 点赞/点踩（按消息 id 记录投票态，本地状态）
  const [feedbackMap, setFeedbackMap] = useState<Record<string, "like" | "dislike">>({});
  // 引导模式（苏格拉底式分步弹窗，走 /query answer_mode=guide）
  const [guideModal, setGuideModal] = useState<{ open: boolean; question: string; steps: Array<{ step_id: number; question: string }>; answers: string[]; sessionId: string; current: number; wrong: number; loading: boolean; totalSteps: number; feedback: string; feedbackOk: boolean }>({ open: false, question: "", steps: [], answers: [], sessionId: "", current: 0, wrong: 0, loading: false, totalSteps: 5, feedback: "", feedbackOk: true });
  const [guideInput, setGuideInput] = useState("");
  const [guideAwaitingTopic, setGuideAwaitingTopic] = useState(false);
  // 解题白板弹窗：分步输入 + AI 逐步骤校验 + 手绘草稿
  const [wbOpen, setWbOpen] = useState(false);
  const [wbSteps, setWbSteps] = useState<WbStep[]>([]);
  const [wbInput, setWbInput] = useState("");
  const [wbChecking, setWbChecking] = useState(false);
  // 错题本
  const [errors, setErrors] = useState<ErrorBookItem[]>([]);
  const [showErrorBook, setShowErrorBook] = useState(false);
  const [errorFilter, setErrorFilter] = useState("");
  // 本地掌握度（来自 tutorSync：completedKps/weakKps）
  const [masteryMap, setMasteryMap] = useState<Record<string, GraphMastery>>({});
  // 上传面板 / 图片答疑
  const [uploadPanelOpen, setUploadPanelOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const pendingRedoRef = useRef<{ errorId: string; topic: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const topicRef = useRef("");
  const sessionStartRef = useRef(Date.now());
  const user = useAuthStore((s) => s.user);
  const studentId = user?.id || "demo_student";
  // 实时学情悬浮卡：1s tick 驱动学习时长刷新
  const [statusOpen, setStatusOpen] = useState(true);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // 轻量 toast
  const [toastMsg, setToastMsg] = useState("");
  const toast = useCallback((t: string) => { setToastMsg(t); window.setTimeout(() => setToastMsg(""), 2200); }, []);
  // 响应式布局：窗口宽度 < 1200px 时侧边栏自动收起
  const [winW, setWinW] = useState(() => (typeof window === "undefined" ? 1400 : window.innerWidth));
  useEffect(() => {
    const onResize = () => setWinW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => { if (winW < 1200) setSidebarOpen(false); }, [winW]);

  /** 本地掌握度刷新（完成知识点=mastered / 薄弱点=learning） */
  const refreshMastery = useCallback(() => {
    const t = getTutorSync();
    const map: Record<string, GraphMastery> = {};
    t.completedKps.forEach((k) => { map[k] = "mastered"; });
    t.weakKps.forEach((w) => { if (!map[w.name]) map[w.name] = "learning"; });
    setMasteryMap(map);
  }, []);

  const fetchErrors = useCallback(async () => {
    try {
      const res = await agentTutorApi.listErrorBook();
      setErrors(res.data?.errors || []);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { fetchErrors(); refreshMastery(); }, [fetchErrors, refreshMastery]);
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }, [messages, loading]);

  /** 持久化当前会话（按 currentSessionId upsert，localStorage 刷新不丢失） */
  const persistMessages = useCallback((msgs: Msg[]) => {
    let id = currentSessionIdRef.current;
    if (!id) { id = `s-${Date.now()}`; currentSessionIdRef.current = id; setCurrentSessionId(id); sessionStartRef.current = Date.now(); }
    setSessions((prev) => {
      const title = msgs.find((m) => m.role === "user")?.content?.slice(0, 20) || "新会话";
      const existing = prev.find((s) => s.id === id);
      const next = existing
        ? prev.map((s) => (s.id === id ? { ...s, messages: msgs } : s))
        : [{ id, title, messages: msgs, created: Date.now() }, ...prev];
      const capped = next.slice(0, 30);
      try { localStorage.setItem(HKEY, JSON.stringify(capped)); } catch { /* 存储满时忽略 */ }
      return capped;
    });
  }, []);

  // 消息变化即持久化当前会话
  useEffect(() => {
    if (messages.length === 0) return;
    if (!messages.some((m) => m.role === "user")) return;
    persistMessages(messages);
  }, [messages, persistMessages]);

  const push = useCallback((m: Msg | Msg[]) => setMessages((prev) => [...prev, ...(Array.isArray(m) ? m : [m])]), []);

  /** 新建会话：当前会话已持久化，清空进入空白对话 */
  const newSession = () => {
    setCurrentSession(null);
    setMessages([]);
    setInput("");
    setActiveSkill(null);
    setStageIdx(0);
    setGuideAwaitingTopic(false);
    sessionStartRef.current = Date.now();
  };

  const deleteSession = (id: string) => {
    if (!window.confirm("删除后无法恢复，确定要删除这条历史会话吗？")) return;
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      try { localStorage.setItem(HKEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
    if (currentSessionIdRef.current === id) { setCurrentSession(null); setMessages([]); }
    toast("会话已删除");
  };

  const clearAllSessions = () => {
    if (sessions.length === 0) { toast("暂无会话可清空"); return; }
    if (!window.confirm(`将删除全部 ${sessions.length} 条历史会话，且无法恢复。确定继续吗？`)) return;
    setSessions([]);
    try { localStorage.setItem(HKEY, "[]"); } catch { /* ignore */ }
    setCurrentSession(null);
    setMessages([]);
    setSessionSearch("");
    toast("已清空全部会话");
  };

  /** 切换会话：回填该会话消息并设为当前会话 */
  const loadSession = (s: Session) => {
    setCurrentSession(s.id);
    setMessages(s.messages.map((m) => ({ ...m })));
    setSidebarOpen(false);
    setStageIdx(0);
    sessionStartRef.current = Date.now();
  };

  // ============ 核心请求链路 ============

  /** 流式/非流式完成后的阶段联动（本地记录版） */
  const afterAgentResponse = (stage: StageKey | undefined, topic: string) => {
    if (stage) setStageIdx(STAGES.indexOf(stage));
    if (stage === "总结") {
      addCompletedKp(topic);
      refreshMastery();
      recordTutorSession({
        id: currentSessionIdRef.current || `s-${Date.now()}`,
        title: messagesRef.current.find((m) => m.role === "user")?.content?.slice(0, 20) || "新会话",
        date: Date.now(),
        durationMin: Math.max(1, Math.round((Date.now() - sessionStartRef.current) / 60000)),
        kps: Array.from(new Set(messagesRef.current.filter((m) => m.role === "assistant" && m.topic).map((m) => m.topic!))),
        errorCount: errors.length,
      });
      push({ id: `rv-${Date.now()}`, role: "system", content: "本阶段讲解已完成，知识点已记入学习记录。", created_at: Date.now() });
    }
  };

  /** 从 agent query result 中解析知识图谱卡片数据 */
  const parseKg = (r: Record<string, unknown>, fallbackTopic: string) => {
    const toNodes = (v: unknown): GraphNodeLite[] => {
      if (!Array.isArray(v)) return [];
      return v.map((x) => (typeof x === "string" ? { name: x } : { name: String(x?.name || ""), difficulty: typeof x?.difficulty === "number" ? x.difficulty : undefined, description: x?.description ? String(x.description) : undefined })).filter((n) => n.name);
    };
    const prerequisites = toNodes(r.prerequisites);
    const related = toNodes(r.related);
    const primary = String(r.knowledge_point || r.primary || r.topic || fallbackTopic || "");
    if (!primary || (prerequisites.length === 0 && related.length === 0)) return undefined;
    return { primary, primaryDescription: r.description ? String(r.description) : undefined, prerequisites, related };
  };

  /** 非流式请求（技能链路：示意图/白板/知识图谱/图片答疑需要结构化数据，保持整段返回） */
  const askAgentBlocking = async (raw: string, skillType: string, aMsgId: string) => {
    try {
      const d = await agentTutorApi.agentQuery({ question: raw, answer_mode: "direct", skill_type: skillType || null, student_id: studentId, has_image: skillType === "image" || undefined });
      if (d.success) {
        const dd = (d.data || {}) as NonNullable<AgentQueryData> & Record<string, unknown>;
        const r = (dd.result || {}) as Record<string, unknown>;
        let content = String(r.content || r.answer || dd.answer || "");
        // 多模态路由返回 mermaid_code（示意图代码），包成 mermaid 围栏交给 MermaidDiagram 渲染
        const mermaidCode = String(r.mermaid_code || "").trim();
        if (!content && mermaidCode) content = `已生成示意图（Mermaid 渲染）：\n\n\`\`\`mermaid\n${mermaidCode}\n\`\`\``;
        const agent = d.data?.routed_agent;
        const stageStr = String(r.state || "");
        const stage = STAGE_EN[stageStr] || STAGES.find((s) => stageStr.includes(s));
        const isKg = skillType === "knowledge_graph" || d.data?.intent === "knowledge_graph";
        const topic = isKg ? String(r.knowledge_point || raw) : String(r.knowledge_point || d.data?.intent || raw);
        topicRef.current = topic;
        const kg = isKg ? parseKg(r, topic) : undefined;
        // 解题白板技能：结构化分步解题（前端渲染步骤卡片 + 逐步骤 AI 校验）
        const wbSolution = Array.isArray(r.steps) && r.steps.length > 0
          ? { steps: (r.steps as Array<Record<string, unknown>>).map((s) => ({ title: String(s.title || `步骤`), content: String(s.content || ""), prompt: String(s.prompt || s.content || ""), reference: String(s.reference || "") })), answer: String(r.answer || "") }
          : undefined;
        push({ id: aMsgId, role: "assistant", content, created_at: Date.now(), agent, stage, topic, actions: true, kg, wbSolution });
        afterAgentResponse(stage, topic);
      } else {
        push({ id: aMsgId, role: "assistant", content: "AI 暂时无法回答，请稍后再试", created_at: Date.now(), actions: true, error: true, retry: { type: "agent", question: raw, skillType } });
      }
    } catch {
      push({ id: aMsgId, role: "assistant", content: "网络异常，AI 暂时无法回答，请稍后再试", created_at: Date.now(), actions: true, error: true, retry: { type: "agent", question: raw, skillType } });
    } finally {
      setLoading(false);
    }
  };

  /** SSE 流式请求（普通问答：逐 token 增量渲染，route 事件显示「已路由到 XX Agent」徽标） */
  const askAgentStream = async (raw: string, aMsgId: string) => {
    let streamMeta: { knowledge_point?: string; state?: string } | null = null;
    let pushed = false;
    let content = "";
    let lastFlush = 0;
    const ensureBubble = (patch?: Partial<Msg>) => {
      if (pushed) {
        if (patch) setMessages((prev) => prev.map((m) => (m.id === aMsgId ? { ...m, ...patch } : m)));
        return;
      }
      pushed = true;
      push({ id: aMsgId, role: "assistant", content: "", created_at: Date.now(), streaming: true, ...patch });
    };
    // 节流刷新气泡内容（50ms 一批，避免高频 setState 抖动）
    const flushContent = (force = false) => {
      const t = Date.now();
      if (!force && t - lastFlush < 50) return;
      lastFlush = t;
      const snapshot = content;
      setMessages((prev) => prev.map((m) => (m.id === aMsgId ? { ...m, content: snapshot } : m)));
    };
    try {
      await agentTutorApi.agentStream(
        { question: raw, answer_mode: "direct", student_id: studentId },
        {
          onRoute: (agent, intent) => { ensureBubble({ agent: agent || intent }); },
          onMeta: (evt) => {
            streamMeta = { knowledge_point: evt.knowledge_point, state: evt.state };
            const stage = STAGE_EN[evt.state || ""];
            const topic = evt.knowledge_point || raw;
            topicRef.current = topic;
            ensureBubble({ stage, topic });
            if (stage) setStageIdx(STAGES.indexOf(stage));
          },
          onToken: (text) => {
            content += text;
            ensureBubble();
            flushContent();
          },
          onResult: (evt) => {
            // 技能链路（白板/知识图谱/示意图等）整段结构化返回：渲染步骤卡片/图谱卡片/mermaid
            const r = ((evt as Record<string, unknown>).content || {}) as Record<string, unknown>;
            let rc = String(r.content || r.answer || "");
            const mermaidCode = String(r.mermaid_code || "").trim();
            if (!rc && mermaidCode) rc = `已生成示意图（Mermaid 渲染）：\n\n\`\`\`mermaid\n${mermaidCode}\n\`\`\``;
            const wbSolution = Array.isArray(r.steps) && r.steps.length > 0
              ? { steps: (r.steps as Array<Record<string, unknown>>).map((s) => ({ title: String(s.title || "步骤"), content: String(s.content || ""), prompt: String(s.prompt || s.content || ""), reference: String(s.reference || "") })), answer: String(r.answer || "") }
              : undefined;
            const topic = String(r.knowledge_point || raw);
            topicRef.current = topic;
            const kg = (Array.isArray(r.prerequisites) || Array.isArray(r.related)) ? parseKg(r, topic) : undefined;
            content = rc;
            ensureBubble();
            setMessages((prev) => prev.map((m) => (m.id === aMsgId ? { ...m, content: rc, streaming: false, actions: true, topic, wbSolution, kg } : m)));
          },
        },
      );
      // 流式结束：定稿气泡（清流式标记 + 启用操作按钮 + 阶段联动）
      const meta = streamMeta as { knowledge_point?: string; state?: string } | null;
      const stage = STAGE_EN[meta?.state || ""] || undefined;
      const topic = meta?.knowledge_point || raw;
      if (!content.trim()) {
        setMessages((prev) => prev.map((m) => (m.id === aMsgId
          ? { ...m, content: "AI 暂时无法回答，请稍后再试", streaming: false, actions: true, error: true, retry: { type: "agent", question: raw } }
          : m)));
      } else {
        flushContent(true);
        setMessages((prev) => prev.map((m) => (m.id === aMsgId ? { ...m, content, stage, topic, streaming: false, actions: true } : m)));
        afterAgentResponse(stage, topic);
      }
    } catch {
      if (!pushed) {
        push({ id: aMsgId, role: "assistant", content: "网络异常，AI 暂时无法回答，请稍后再试", created_at: Date.now(), actions: true, error: true, retry: { type: "agent", question: raw } });
      } else {
        setMessages((prev) => prev.map((m) => (m.id === aMsgId ? { ...m, streaming: false, actions: true, error: true, retry: { type: "agent", question: raw } } : m)));
      }
    } finally {
      setLoading(false);
    }
  };

  const askAgent = async (raw: string, skillType?: string) => {
    const aMsgId = `a-${Date.now()}`;
    setLoading(true);
    // 技能链路保持非流式（需要 mermaid_code/steps 等结构化字段）；普通问答走 SSE 流式渲染
    if (skillType) await askAgentBlocking(raw, skillType, aMsgId);
    else await askAgentStream(raw, aMsgId);
  };

  /** 视频教学：HyperFrames 本地渲染（脚本→场景HTML→MP4），前端轮询状态后播放 */
  const generateVideo = async (text: string) => {
    const aMsgId = `a-${Date.now()}`;
    setLoading(true);
    try {
      const res = await agentTutorApi.videoRender({ topic: text, question: text });
      const d = (res.data || {}) as { task_id?: string; status?: string };
      topicRef.current = text;
      if (d.task_id) {
        push({ id: aMsgId, role: "assistant", content: `已为「${text}」启动微讲解视频生成（本机渲染：脚本 → 画面设计 → 逐帧合成，全程约 2-4 分钟），生成期间可继续对话：`, created_at: Date.now(), agent: "multimodal", stage: "讲解", topic: text, videoRender: { task_id: d.task_id, status: d.status || "scripting", topic: text }, actions: true });
        pollVideoRender(aMsgId, d.task_id);
      } else {
        push({ id: aMsgId, role: "assistant", content: "视频生成失败，请稍后再试", created_at: Date.now(), actions: true, error: true, retry: { type: "video", question: text } });
      }
    } catch {
      push({ id: aMsgId, role: "assistant", content: "视频生成失败，请稍后再试", created_at: Date.now(), actions: true, error: true, retry: { type: "video", question: text } });
    } finally {
      setLoading(false);
    }
  };

  /** 轮询 HyperFrames 渲染任务（10s/次，最长 10 分钟），更新对应气泡的 videoRender */
  const pollVideoRender = (msgId: string, taskId: string) => {
    let polls = 0;
    const timer = setInterval(async () => {
      polls += 1;
      const msg = messagesRef.current.find((m) => m.id === msgId);
      if (!msg?.videoRender || polls > 60) { clearInterval(timer); return; }
      try {
        const d = await agentTutorApi.videoRenderStatus(taskId);
        const r = (d.data || {}) as { status?: string; video_url?: string; error?: string };
        if (r.status && r.status !== msg.videoRender.status) {
          setMessages((prev) => prev.map((m) => (m.id === msgId && m.videoRender ? { ...m, videoRender: { ...m.videoRender, status: r.status!, video_url: r.video_url || m.videoRender.video_url, error: r.error } } : m)));
          if (r.status === "done") { clearInterval(timer); toast("视频生成完成，可以开始播放"); }
          if (r.status === "failed") { clearInterval(timer); toast("视频生成失败：" + (r.error || "请稍后重试")); }
        }
      } catch { /* 网络抖动忽略，下轮重试 */ }
    }, 10000);
  };

  const send = async (question?: string, mode?: AnswerMode) => {
    const raw = (question ?? input).trim();
    if (!raw || loading) return;
    const qm = mode ?? answerMode;
    setInput("");
    push({ id: `u-${Date.now()}`, role: "user", content: raw, created_at: Date.now() });
    // 引导模式：一律进入苏格拉底引导会话（分步提问 + 作答评估），不做直接讲解
    if (qm === "guide") {
      startGuide(raw);
      return;
    }
    if (qm === "video") { generateVideo(raw); return; }
    // 技能模式：携带 skill_type 强制后端走对应能力链路
    const skillType = activeSkill ? SKILL_META[activeSkill].skillType : undefined;
    await askAgent(raw, skillType);
  };

  // ============ 消息操作 ============

  const copyMsg = (m: Msg) => {
    navigator.clipboard?.writeText(m.content).then(() => toast("已复制到剪贴板"), () => toast("复制失败"));
  };
  const lastAssistant = () => messages.filter((m) => m.role === "assistant").slice(-1)[0];
  const followUp = (action: string) => {
    const m = lastAssistant();
    const t = m?.topic || topicRef.current || "这个知识点";
    const map: Record<string, string> = {
      "重新生成": `请重新完整讲解「${t}」`,
      "举个例子": `请为「${t}」举一个具体、贴近生活的例子`,
      "再出一题": `请针对「${t}」再出一道练习题并给出解析`,
    };
    if (action === "复制内容") { if (m) copyMsg(m); return; }
    if (action === "收录错题本") {
      void addErrorBook(t, m?.content?.slice(0, 120));
      push({ id: `eb-${Date.now()}`, role: "system", content: `已将「${t}」收录到错题本。`, created_at: Date.now(), errorBook: true });
      return;
    }
    void send(map[action], answerMode);
  };

  const addErrorBook = useCallback(async (topic: string, question?: string) => {
    if (!topic) return;
    try {
      const res = await agentTutorApi.addErrorBook({ topic, question: question || "", student_answer: "", correct_answer: "", error_type: "concept", source: "tutor" });
      if (res.success) {
        addWeakKp(topic);
        refreshMastery();
        await fetchErrors();
        toast(`「${topic}」已收录错题本`);
      } else {
        toast("收录错题本失败");
      }
    } catch { toast("收录错题本失败，请检查后端服务"); }
  }, [fetchErrors, refreshMastery, toast]);

  const handleVote = (id: string, type: "like" | "dislike") => {
    const cur = feedbackMap[id];
    const next = cur === type ? null : type;
    setFeedbackMap((p) => { const n = { ...p }; if (next) n[id] = next; else delete n[id]; return n; });
    if (next === "like") toast("感谢你的认可 👍");
    else if (next === "dislike") toast("已收到反馈，我们会持续优化");
    else toast("已取消反馈");
  };

  /** 失败重试：移除失败气泡后同参重发 */
  const handleRetry = (m: Msg) => {
    const r = m.retry;
    if (!r) return;
    setMessages((prev) => prev.filter((x) => x.id !== m.id));
    if (r.type === "agent") void askAgent(r.question, r.skillType);
    else void generateVideo(r.question);
  };

  // ============ 苏格拉底引导模式（走 /query answer_mode=guide） ============

  const startGuide = async (question: string) => {
    try {
      const d = await agentTutorApi.agentQuery({ question, answer_mode: "guide", student_id: studentId });
      const r = (d.data?.result || {}) as Record<string, unknown>;
      const prompt = String(r.prompt || r.first_question || r.content || r.answer || "请先思考一下这个问题…");
      setGuideModal({
        open: true, question,
        steps: [{ step_id: Number(r.current_step || 1), question: prompt }],
        answers: [], sessionId: String(r.session_id || `g-${Date.now()}`), current: 0, wrong: 0, loading: false,
        totalSteps: Number(r.total_steps || 5), feedback: "", feedbackOk: true,
      });
      push({ id: `g-${Date.now()}`, role: "system", content: "已开启苏格拉底引导会话，请在弹窗中逐步作答，连错 3 次将自动切换为直接讲解。", created_at: Date.now(), guideEntry: true });
    } catch { toast("引导会话创建失败"); }
  };

  const submitGuide = async () => {
    const { sessionId, steps, answers, current, question, wrong } = guideModal;
    const ans = guideInput.trim();
    if (!ans) { toast("请先写下你的思考"); return; }
    setGuideModal((g) => ({ ...g, loading: true }));
    try {
      const context = JSON.stringify({
        question, session_id: sessionId,
        history: steps.map((s, i) => ({ step: s.step_id, prompt: s.question, answer: answers[i] ?? (i === current ? ans : undefined) })),
      });
      const d = await agentTutorApi.agentQuery({ question: ans, answer_mode: "guide", student_id: studentId, conversation_context: context });
      const r = (d.data?.result || {}) as Record<string, unknown>;
      // 会话丢失（如后端重启）：关闭弹窗并提示重新开始
      if (r.error) {
        setGuideModal((g) => ({ ...g, open: false, loading: false }));
        toast("引导会话已失效，请重新开启引导");
        return;
      }
      // 缺失 is_correct 字段时按「进入下一步」处理；真实判断可能藏在 feedback 的嵌套 JSON 里，优先解析
      let isCorrect: boolean | undefined = typeof r.is_correct === "boolean" ? r.is_correct : undefined;
      let feedbackText = String(r.feedback || "");
      const fenceMatch = feedbackText.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (fenceMatch) {
        try {
          const inner = JSON.parse(fenceMatch[1]) as Record<string, unknown>;
          if (typeof inner.is_correct === "boolean") isCorrect = inner.is_correct;
          if (inner.feedback) feedbackText = String(inner.feedback);
        } catch { /* 保留原始 feedback */ }
      }
      push({ id: `gs-${Date.now()}`, role: "user", content: ans, created_at: Date.now() });
      setGuideModal((g) => ({ ...g, answers: [...g.answers.slice(0, current), ans, ...g.answers.slice(current + 1)] }));
      if (isCorrect === false) {
        addWeakKp(question.slice(0, 30));
        refreshMastery();
        const nextWrong = wrong + 1;
        const wrongText = feedbackText || String(r.content || "思路还差一点，换个角度再想想。");
        setGuideModal((g) => ({ ...g, wrong: nextWrong, loading: false, feedback: wrongText, feedbackOk: false }));
        push({ id: `ga-${Date.now()}`, role: "assistant", content: wrongText, created_at: Date.now() });
        if (nextWrong >= 3) {
          // 苏格拉底降级过渡：提示 → 关闭引导 → 切换直接讲解 → 1.5s 后自动重发原题
          setGuideModal((g) => ({ ...g, open: false }));
          setAnswerMode("direct");
          toast("连续 3 次未答对，已切换为直接讲解模式");
          setTimeout(() => void send(question, "direct"), 1500);
        }
      } else {
        const finished = r.finished === true || r.completed === true || r.done === true;
        const nextStep = r.next_step as Record<string, unknown> | undefined;
        // 下一步引导问题只取后端 next_step.prompt，避免把评估反馈等文本混入问题框
        const nextPrompt = String(nextStep?.prompt ?? "");
        if (!finished && nextPrompt && nextPrompt !== steps[current]?.question) {
          setGuideModal((g) => ({ ...g, steps: [...g.steps, { step_id: Number(nextStep?.step_id ?? g.steps.length + 1), question: nextPrompt }], current: g.current + 1, wrong: 0, loading: false, feedback: `✅ ${feedbackText || "回答正确！"}`, feedbackOk: true }));
          push({ id: `ga-${Date.now()}`, role: "assistant", content: `✅ ${feedbackText || "回答正确！"}\n\n${nextPrompt}`, created_at: Date.now() });
        } else {
          setGuideModal((g) => ({ ...g, open: false }));
          push({ id: `ga-${Date.now()}`, role: "assistant", content: `✅ ${feedbackText || "回答正确！引导完成，思路已经很清晰了。"}`, created_at: Date.now() });
          addCompletedKp(question.slice(0, 30));
          refreshMastery();
          toast("苏格拉底引导完成");
        }
      }
      setGuideInput("");
    } catch {
      setGuideModal((g) => ({ ...g, loading: false }));
      toast("提交失败，请重试");
    }
  };

  const onModeChange = (m: AnswerMode) => {
    setAnswerMode(m);
    if (m === "guide") {
      setGuideAwaitingTopic(true);
      push({ id: `gm-${Date.now()}`, role: "system", content: "引导模式已开启：请输入想学习的知识点，我将开始苏格拉底式阶梯提问（答对才推进，连错 3 次自动转为直接讲解）。", created_at: Date.now(), guideEntry: true });
    } else if (m === "video") {
      setGuideAwaitingTopic(false);
      push({ id: `vm-${Date.now()}`, role: "system", content: "视频教学已开启：请输入知识点，我将生成微讲解视频脚本（分场景画面 + 旁白 + 要点）。", created_at: Date.now() });
    } else {
      setGuideAwaitingTopic(false);
    }
  };

  // ============ 错题重做闭环 ============

  const redoError = async (e: ErrorBookItem) => {
    setShowErrorBook(false);
    pendingRedoRef.current = { errorId: String(e.id), topic: e.topic };
    push({ id: `rd-${Date.now()}`, role: "system", content: `开始重做「${e.topic}」：请回答下面的练习题，作答后点击输入框旁的「验证答案」。答对该题后会自动从错题本移除。`, created_at: Date.now() });
    setAnswerMode("direct");
    await send(`请出一道「${e.topic}」的练习题（题目+参考答案+解析）`, "direct");
  };

  const verifyRedo = async () => {
    const p = pendingRedoRef.current;
    if (!p || verifying) return;
    const msgs = messagesRef.current;
    const userAns = [...msgs].reverse().find((m) => m.role === "user")?.content || "";
    if (!userAns.trim()) { toast("请先作答，再点「验证答案」"); return; }
    const qMsg = [...msgs].reverse().find((m) => m.role === "assistant" && (m.content || "").includes("练习"));
    setVerifying(true);
    try {
      const d = await agentTutorApi.whiteboardValidate({ session_id: `redo-${Date.now()}`, step_index: 0, step_content: userAns, expected_answer: (qMsg?.content || "").slice(0, 800) });
      const r = d.data || {};
      if (r.is_correct) {
        if (p.errorId && p.errorId !== "undefined") await agentTutorApi.deleteErrorBook(p.errorId).catch(() => undefined);
        addCompletedKp(p.topic);
        refreshMastery();
        fetchErrors();
        pendingRedoRef.current = null;
        push({ id: `ok-${Date.now()}`, role: "system", content: `✅ 「${p.topic}」回答正确！该错题已从错题本移除。`, created_at: Date.now(), errorBook: true });
        toast("回答正确，错题已移除");
      } else {
        push({ id: `ng-${Date.now()}`, role: "assistant", content: `❌ 这次回答还不正确。\n${r.feedback || "请参考解析重新思考。"}\n${r.suggestion ? "建议：" + r.suggestion : ""}\n再试一次，作答后点「验证答案」。`, created_at: Date.now() });
      }
    } catch {
      toast("校验失败，请重试");
    } finally {
      setVerifying(false);
    }
  };

  const deleteError = async (e: ErrorBookItem) => {
    if (!window.confirm("确定删除这道错题吗？")) return;
    try {
      if (e.id != null) await agentTutorApi.deleteErrorBook(e.id);
      await fetchErrors();
      toast("错题已删除");
    } catch { toast("删除失败，请重试"); }
  };

  // ============ 解题白板弹窗 ============

  const startWhiteboard = () => { setWbSteps([]); setWbInput(""); setWbOpen(true); };
  const wbPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const wbDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true; lastPointRef.current = wbPos(e); e.currentTarget.setPointerCapture(e.pointerId);
  };
  const wbMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext("2d")!;
    const p = wbPos(e);
    ctx.strokeStyle = "#5a9e8e"; ctx.lineWidth = 3; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(lastPointRef.current!.x, lastPointRef.current!.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    lastPointRef.current = p;
  };
  const wbUp = () => { drawingRef.current = false; };

  const addWbStep = () => {
    const t = wbInput.trim();
    if (!t) return;
    setWbSteps((prev) => [...prev, { id: `s-${Date.now()}`, text: t, isCorrect: null, feedback: "", suggestion: "" }]);
    setWbInput("");
  };
  const delWbStep = (id: string) => setWbSteps((prev) => prev.filter((s) => s.id !== id));
  /** 单步骤校验：调用 whiteboard-validate，后端返回 {is_correct, feedback, suggestion} */
  const checkStep = async (idx: number) => {
    const steps = wbSteps;
    if (!steps[idx] || !steps[idx].text.trim()) { toast("步骤内容为空"); return; }
    setWbChecking(true);
    try {
      const d = await agentTutorApi.whiteboardValidate({ session_id: `wb-${Date.now()}`, step_index: idx, step_content: steps[idx].text, expected_answer: "" });
      const r = d.data || {};
      setWbSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, isCorrect: !!r.is_correct, feedback: r.feedback || "", suggestion: r.suggestion || "" } : s)));
      if (r.is_correct) toast(`步骤 ${idx + 1} 校验通过 ✅`);
      else toast(`步骤 ${idx + 1} 需要修改：${(r.feedback || "").slice(0, 30)}`);
    } catch {
      toast("校验请求失败，请检查网络");
    } finally { setWbChecking(false); }
  };
  /** 一键校验所有未校验的步骤 */
  const checkAllSteps = async () => {
    for (let i = 0; i < wbSteps.length; i++) {
      if (wbSteps[i].isCorrect === null) await checkStep(i);
    }
  };

  // ============ 图片答疑（复用 sx OCR 接口 /ocr/math-recognize） ============

  const handleImgUpload = async (file: File) => {
    push({ id: `uimg-${Date.now()}`, role: "user", content: `📤 上传图片：${file.name}（${(file.size / 1024).toFixed(1)} KB）`, created_at: Date.now() });
    setLoading(true);
    try {
      const rec = await correctionApi.recognizeMathImage(file);
      const q = (rec.recognized_text || rec.latex || "").trim();
      if (q) {
        // 图片答疑链路：识别到的题目内容作为问题主体，自动走知识点讲解/解题链路
        push({ id: `aimg-${Date.now()}`, role: "assistant", content: `已识别题目内容：\n\n> ${q}\n\n正在针对题目内容为你解答…`, created_at: Date.now(), topic: topicRef.current });
        await askAgent(q, activeSkill === "image" ? "image" : undefined);
      } else {
        push({ id: `aimg-${Date.now()}`, role: "assistant", content: "图片未能识别出题目内容。请换一张清晰的图片，或直接用文字描述题目。", created_at: Date.now() });
      }
    } catch {
      push({ id: `aimg-${Date.now()}`, role: "assistant", content: "图片识别失败，请检查网络或改用文字描述题目。", created_at: Date.now() });
    } finally {
      setLoading(false);
      setUploadPanelOpen(false);
    }
  };

  /** Ctrl+V 粘贴图片 —— 自动走 handleImgUpload */
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const it of Array.from(items)) {
      if (it.type.startsWith("image/")) {
        e.preventDefault();
        const f = it.getAsFile();
        if (f) void handleImgUpload(f);
        return;
      }
    }
  };

  // ============ 派生数据 ============

  const filteredErrors = errorFilter ? errors.filter((e) => e.topic === errorFilter) : errors;
  const errorTopics = Array.from(new Set(errors.map((e) => e.topic)));
  const filteredSessions = sessionSearch.trim()
    ? sessions.filter((s) => s.title.toLowerCase().includes(sessionSearch.trim().toLowerCase()))
    : sessions;
  // 实时学情派生数据：已覆盖知识点（去重）+ 预估掌握度（阶段进度 45% 权重 + 覆盖知识点掌握度 55% 权重）
  const coveredKps = Array.from(new Set(messages.filter((m) => m.role === "assistant" && m.topic).map((m) => m.topic!)));
  const estMastery = Math.min(95, Math.round(
    (stageIdx / (STAGES.length - 1)) * 45 +
    (coveredKps.length ? coveredKps.reduce((s, k) => s + (masteryMap[k] === "mastered" ? 100 : masteryMap[k] === "learning" ? 60 : 35), 0) / coveredKps.length * 0.55 : 0),
  ));

  const exportErrorsMd = () => {
    const list = errorFilter ? filteredErrors : errors;
    const md = `# 我的错题本\n\n导出时间：${new Date().toLocaleString("zh-CN")}\n\n---\n\n${list.map((e, i) => `## ${i + 1}. ${e.topic}\n\n- 题目：${e.question || "（无）"}\n- 录入时间：${e.created_at || "—"}\n`).join("\n") || "（暂无错题）"}\n`;
    downloadMd(`我的错题本_${Date.now()}.md`, md);
    toast(`已导出 ${list.length} 道错题`);
  };

  // 点击5节点进度条 → 滚动定位到对应阶段消息并高亮
  const scrollToStage = (stage: StageKey) => {
    const idx = STAGES.indexOf(stage);
    if (idx < 0) return;
    setStageIdx(idx);
    const target = messages.find((m) => m.role === "assistant" && m.stage === stage);
    if (target) {
      const el = document.getElementById(`msg-${target.id}`);
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.style.transition = "background 0.3s"; el.style.background = "#5a9e8e10"; setTimeout(() => { el.style.background = ""; }, 1500); }
    }
  };

  const autoResize = () => { const t = textareaRef.current; if (!t) return; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 164) + "px"; };
  useEffect(() => { autoResize(); }, [input]);
  const onKeyDown = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } };

  // 全局快捷键：Ctrl+N 新建会话 / Ctrl+1/2/3 切换辅导模式 / Ctrl+B 打开错题本
  const shortcutRef = useRef<{ newSession: () => void; onModeChange: (m: AnswerMode) => void; openErrorBook: () => void }>({ newSession: () => { }, onModeChange: () => { }, openErrorBook: () => { } });
  useEffect(() => {
    shortcutRef.current = { newSession, onModeChange, openErrorBook: () => { fetchErrors(); setShowErrorBook(true); } };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "n") { e.preventDefault(); shortcutRef.current.newSession(); }
      else if (k === "1") { e.preventDefault(); shortcutRef.current.onModeChange("direct"); }
      else if (k === "2") { e.preventDefault(); shortcutRef.current.onModeChange("guide"); }
      else if (k === "3") { e.preventDefault(); shortcutRef.current.onModeChange("video"); }
      else if (k === "b") { e.preventDefault(); shortcutRef.current.openErrorBook(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const btnBase = "rounded-xl border border-[#f0f4ef] bg-white px-2.5 py-1 text-xs text-[#5a7a72] cursor-pointer";
  const voteStyle = (active: boolean) => `inline-flex cursor-pointer items-center gap-1 rounded-[10px] border px-2.5 py-1 text-xs transition-all ${active ? "border-[#5a9e8e] bg-[#5a9e8e14] text-[#5a9e8e]" : "border-[#f0f4ef] bg-white text-[#8a9a94]"}`;
  const loadingLabel = activeSkill === "diagram" ? "示意图生成中…" : activeSkill === "kg" ? "知识图谱生成中…" : activeSkill === "whiteboard" ? "解题方案生成中…" : activeSkill === "image" ? "题目解答生成中…" : "AI 正在生成中…";

  return (
    <div className="relative flex h-[calc(100vh-120px)] overflow-hidden rounded-xl bg-[#f5f7f3]">
      <style>{`@keyframes msg-in { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: translateY(0) } }
        .msg-in { animation: msg-in .3s ease both; }
        @keyframes tutorCursorBlink { 0%, 49% { opacity: 1 } 50%, 100% { opacity: 0 } }`}</style>

      {/* 左侧可折叠会话历史侧边栏（新建会话 + 搜索 + 列表 + 删除 + 清空） */}
      <aside className={`shrink-0 overflow-hidden bg-white transition-all duration-300 ${sidebarOpen ? "w-[240px] border-r border-[#f0f4ef]" : "w-0"}`}>
        <div className="flex h-full w-[240px] flex-col">
          <div className="border-b border-[#f0f4ef] p-3">
            <div className="mb-2.5 flex items-center gap-1.5 px-0.5 text-[13px] font-bold text-[#25584B]"><History size={14} className="text-[#5a9e8e]" /> 历史会话</div>
            <button onClick={newSession} className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border-none bg-[#5a9e8e] py-2 text-[13px] font-semibold text-white hover:bg-[#4a8e7e]"><Plus size={14} /> 新建会话</button>
            <div className="relative mt-2">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#b0b8b4]" />
              <input value={sessionSearch} onChange={(e) => setSessionSearch(e.target.value)} placeholder="搜索会话标题…" className="w-full box-border rounded-[10px] border border-[#f0f4ef] bg-[#f5f7f3] py-1.5 pl-7 pr-2.5 text-xs text-[#25584B] outline-none focus:border-[#5a9e8e]" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {sessions.length === 0 && <div className="py-5 text-center text-xs text-[#9db8b0]">暂无历史会话</div>}
            {sessions.length > 0 && filteredSessions.length === 0 && <div className="py-5 text-center text-xs text-[#9db8b0]">未找到匹配「{sessionSearch}」的会话</div>}
            {filteredSessions.map((s) => {
              const active = s.id === currentSessionId;
              return (
                <div key={s.id} onClick={() => loadSession(s)} className={`group relative mb-1.5 cursor-pointer rounded-[10px] border p-2.5 transition-all ${active ? "border-[#5a9e8e66] bg-[#5a9e8e14]" : "border-[#f0f4ef] bg-[#f5f7f3] hover:border-[#5a9e8e40]"}`} style={{ borderLeftWidth: 3, borderLeftColor: active ? "#5a9e8e" : "transparent" }}>
                  <div className="truncate pr-5 text-xs text-[#25584B]" style={{ fontWeight: active ? 600 : 400 }}>{s.title}</div>
                  <div className="mt-0.5 text-[10px] text-[#9db8b0]">{relTime(s.created)} · {s.messages.length} 条</div>
                  <button onClick={(e) => { e.stopPropagation(); deleteSession(s.id); }} title="删除会话" className="absolute right-1.5 top-1.5 cursor-pointer border-none bg-none text-[#b0b8b4] opacity-0 transition-opacity hover:text-[#d46b5a] group-hover:opacity-100"><Trash2 size={12} /></button>
                </div>
              );
            })}
          </div>
          <div className="border-t border-[#f0f4ef] p-2">
            <button onClick={clearAllSessions} className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-[#ffd6d6] bg-[#fff5f5] py-1.5 text-xs text-[#d46b5a]"><Trash2 size={12} /> 清空所有会话</button>
          </div>
        </div>
      </aside>

      {/* 右侧主区域（header + main + footer 纵向排列） */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f4ef] bg-white/95 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <button onClick={() => setSidebarOpen((v) => !v)} title={sidebarOpen ? "收起会话列表" : "展开会话列表"} className="cursor-pointer border-none bg-none text-[#25584B]"><Menu size={18} /></button>
            <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#5a9e8e] to-[#7ECFBF]"><Bot size={20} className="text-white" /></div>
            <h1 className="text-lg font-bold leading-tight text-[#25584B]">智能辅导</h1>
          </div>
          <div className="flex overflow-hidden rounded-lg border border-[#f0f4ef]">
            {answerModes.map((m) => (
              <button key={m.key} onClick={() => onModeChange(m.key)} className={`cursor-pointer border-none px-3 py-1.5 text-[13px] transition-all ${answerMode === m.key ? "bg-[#5a9e8e] text-white" : "bg-white text-[#666]"}`}>{m.label}</button>
            ))}
          </div>
        </header>

        <main ref={scrollRef} className="flex-1 overflow-y-auto bg-white px-4 py-5">
          <div className="mx-auto max-w-[1000px]">
            {/* 阶段进度条：识别 → 讲解 → 举例 → 练习 → 总结 */}
            <div className="mb-4 flex items-center rounded-xl bg-[#f5f7f3] px-3.5 py-2.5">
              {STAGES.map((s, i) => (
                <React.Fragment key={s}>
                  <div onClick={() => scrollToStage(s)} className={`flex flex-1 cursor-pointer items-center gap-1.5 ${i <= stageIdx ? "opacity-100" : "opacity-45"}`}>
                    <div className={`flex h-[22px] w-[22px] items-center justify-center rounded-full text-[11px] font-semibold ${i < stageIdx ? "bg-[#5a9e8e] text-white" : ""}`} style={{ background: i < stageIdx ? undefined : "#fff", border: `2px solid ${i === stageIdx ? "#5a9e8e" : "#f0f4ef"}`, color: i <= stageIdx ? "#fff" : "#9db8b0" }}>{i < stageIdx ? "✓" : i + 1}</div>
                    <span className={`text-xs ${i === stageIdx ? "font-semibold text-[#5a9e8e]" : "text-[#7a8a84]"}`}>{s}</span></div>
                  {i < STAGES.length - 1 && <div className={`h-0.5 flex-1 rounded ${i < stageIdx ? "bg-[#5a9e8e]" : "bg-[#f0f4ef]"}`} />}
                </React.Fragment>
              ))}
            </div>
            {messages.length === 0 && !loading ? (
              <div className="flex min-h-[42vh] flex-col items-center justify-center gap-6">
                <div className="flex h-16 w-16 items-center justify-center rounded-[18px] bg-gradient-to-br from-[#5a9e8e] to-[#7ECFBF] shadow-[0_8px_24px_rgba(90,158,142,0.25)]"><Bot size={30} className="text-white" /></div>
                <div className="text-center">
                  <h2 className="text-2xl font-bold text-[#25584B]">你好，我是你的 AI 辅导助手</h2>
                  <p className="mt-1 max-w-[420px] text-sm text-[#7A9A92]">我可以陪你讲解高中数学知识点、练习题目、生成示意图和梳理知识路径</p>
                </div>
                <div className="grid w-full max-w-[480px] grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {presetQuestions.map((q) => (
                    <button key={q.label} onClick={() => void send(q.query)} className="cursor-pointer rounded-3xl border border-[#5a9e8e26] bg-white px-4 py-2.5 text-left text-sm text-[#25584B] shadow-[0_2px_8px_rgba(90,158,142,0.08)] hover:border-[#5a9e8e66]">{q.label}</button>
                  ))}
                </div>
                <div className="flex max-w-[480px] flex-wrap justify-center gap-2">
                  {footerSkills.filter((s) => s.action !== "errorbook").map((s) => (
                    <span key={s.label} className="rounded-xl border border-[#f0f4ef] bg-[#f5f7f3] px-3 py-1 text-xs text-[#5a7a72]">{s.label}</span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4 pb-4">
                {messages.map((m) => m.role === "system" ? (
                  <div key={m.id} className="msg-in flex flex-wrap items-center justify-center gap-2 self-center rounded-[10px] bg-[#5a9e8e14] px-3 py-1.5 text-center text-xs text-[#4a7a70]">
                    {m.errorBook ? <BookOpen size={13} className="text-[#5a9e8e]" /> : <Lightbulb size={13} className="text-[#5a9e8e]" />}{m.content}
                  </div>
                ) : (
                  <div key={m.id} id={`msg-${m.id}`} className="msg-in flex items-start gap-2.5" style={{ flexDirection: m.role === "user" ? "row-reverse" : "row" }}>
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${m.role === "user" ? "bg-[#5a9e8e] text-white" : "border border-[#f0f4ef] bg-white text-[#25584B]"}`}>{m.role === "user" ? "我" : "AI"}</div>
                    <div className={`group relative flex flex-col ${m.kg ? "max-w-full" : "max-w-[78%]"}`}>
                      {/* 路由徽标：已路由到 XX Agent */}
                      {m.agent && (
                        <span className="mb-1 self-start rounded-lg bg-[#5a9e8e1a] px-2 py-0.5 text-[11px] text-[#5a9e8e]">⚙️ 已路由到 {AGENT_LABELS[m.agent] || m.agent}</span>
                      )}
                      {m.wbSolution && <WbSolutionCard solution={m.wbSolution} />}
                      {m.kg && (
                        <KnowledgeGraphCard primary={m.kg.primary} primaryDescription={m.kg.primaryDescription} prerequisites={m.kg.prerequisites} related={m.kg.related} mastery={masteryMap} onExplain={(name) => void send(name)} />
                      )}
                      {m.videoRender && <VideoRenderCard info={m.videoRender} />}
                      {m.videoScript && (() => {
                        const vs = m.videoScript;
                        return (
                          <div className="mb-1.5 rounded-xl border border-[#5a9e8e40] p-3" style={{ background: "linear-gradient(90deg,#5a9e8e12 0%,#fff 100%)" }}>
                            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-[#25584B]">
                              <Video size={14} className="text-[#5a9e8e]" />
                              <span>{vs.title || `${m.topic || ""} 微讲解视频脚本`}</span>
                              <span className="text-[11px] font-normal text-[#9db8b0]">· 约 {vs.duration_seconds}s</span>
                            </div>
                            <div className="flex flex-col gap-2">
                              {vs.scenes.map((s) => (
                                <div key={s.index} className="rounded-[10px] border border-[#f0f4ef] bg-white p-2.5">
                                  <div className="mb-1 flex justify-between">
                                    <span className="text-xs font-semibold text-[#5a9e8e]">场景 {s.index}</span>
                                    <span className="text-[11px] text-[#9db8b0]">{s.duration}s</span>
                                  </div>
                                  <div className="mb-1 text-[11px] leading-[1.6] text-[#4a6a62]">🎬 <b>画面：</b>{renderMath(s.visual, `vs${s.index}`)}</div>
                                  <div className="rounded-md bg-[#5a9e8e10] px-2 py-1 text-xs leading-[1.7] text-[#25584B]">🎙️ {renderMath(s.narration, `vn${s.index}`)}</div>
                                  {s.key_points?.length > 0 && <div className="mt-1 text-[11px] text-[#5a7a72]">🔑 {s.key_points.map((k, ki) => <span key={ki}>{renderMath(k, `vk${s.index}-${ki}`)}{ki < (s.key_points?.length || 0) - 1 ? " / " : ""}</span>)}</div>}
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                      <div className={`rounded-2xl px-4 py-3 text-[13px] leading-[2] ${m.kg ? "max-w-[78%]" : ""} ${m.role === "user" ? "rounded-tr-sm bg-[#5a9e8e] text-white" : m.error ? "rounded-tl-sm border border-[#ffd6d6] bg-[#fff5f5] text-[#8b3a2f]" : "rounded-tl-sm border border-[#f0f4ef] bg-white text-[#25584B] shadow-[0_2px_8px_rgba(0,0,0,0.04)]"}`}>
                        {renderContent(m.content, m.role, m.stage, m.topic)}
                        {m.streaming && <span className="ml-0.5 inline-block h-3.5 w-[7px] rounded-[2px] bg-[#5a9e8e] align-text-bottom" style={{ animation: "tutorCursorBlink 0.9s steps(2) infinite" }} />}
                      </div>
                      <span className={`mt-1 text-[10px] text-[#9db8b0] ${m.role === "user" ? "text-right" : "text-left"}`}>{new Date(m.created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span>
                      {m.role === "assistant" && m.stage && <span className="mt-1 self-start rounded-lg bg-[#5a9e8e1a] px-2 py-0.5 text-[11px] text-[#5a9e8e]">{m.stage}</span>}
                      {m.role === "assistant" && m.actions && (
                        <>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {["复制内容", "重新生成", "举个例子", "再出一题", "收录错题本"].map((label) => (
                              <button key={label} onClick={() => followUp(label)} className={`${btnBase} flex items-center gap-1 ${label === "收录错题本" && errors.some((e) => e.topic === m.topic) ? "!border-[#5a9e8e] bg-[#5a9e8e10] text-[#5a9e8e]" : ""}`}>
                                {label === "复制内容" ? <Copy size={12} /> : label === "重新生成" ? <RefreshCw size={12} /> : label === "举个例子" ? <Lightbulb size={12} /> : label === "再出一题" ? <Target size={12} /> : <BookOpen size={12} />} {label}
                              </button>
                            ))}
                            {answerMode === "guide" && (
                              <button onClick={() => startGuide(m.topic || m.content.slice(0, 40))} className={`${btnBase} flex items-center gap-1 !border-[#5a9e8e] font-semibold text-[#5a9e8e]`}><Zap size={12} />开始苏格拉底引导</button>
                            )}
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <button onClick={() => handleVote(m.id, "like")} className={voteStyle(feedbackMap[m.id] === "like")}>{feedbackMap[m.id] === "like" ? <ThumbsUp size={12} /> : <ThumbsUp size={12} />} 赞</button>
                            <button onClick={() => handleVote(m.id, "dislike")} className={voteStyle(feedbackMap[m.id] === "dislike")}><ThumbsDown size={12} /> 踩</button>
                          </div>
                        </>
                      )}
                      {m.retry && (
                        <button onClick={() => handleRetry(m)} className="mt-2 inline-flex cursor-pointer items-center gap-1 self-start rounded-[10px] border border-[#5a9e8e66] bg-[#f5f7f3] px-3 py-1 text-xs text-[#5a9e8e]"><RefreshCw size={12} /> 重试</button>
                      )}
                      {m.role === "user" && (
                        <div className="mt-1.5 flex justify-end">
                          <button onClick={() => copyMsg(m)} className={voteStyle(false)}><Copy size={12} /> 复制</button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {loading && (
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#f0f4ef] bg-white text-sm font-semibold text-[#25584B]">AI</div>
                    <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-[#f0f4ef] bg-white px-4 py-3">
                      <Loader2 size={14} className="animate-spin text-[#5a9e8e]" />
                      <span className="text-xs text-[#7a8a84]">{loadingLabel}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>

        <footer className="sticky bottom-0 border-t border-[#f0f4ef] bg-white/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto max-w-[1000px]">
            <div className="mb-2.5 flex flex-wrap justify-center gap-2">
              {footerSkills.map((s) => {
                const active = activeSkill === s.action;
                return (
                  <button key={s.label} onClick={() => { if (s.action === "errorbook") { fetchErrors(); setShowErrorBook(true); } else setActiveSkill((prev) => (prev === s.action ? null : (s.action as SkillKey))); }} className={`flex cursor-pointer items-center gap-1 rounded-[20px] px-3 py-1 text-xs transition-all ${active ? "border border-[#5a9e8e] bg-[#5a9e8e14] font-semibold text-[#5a9e8e]" : "border border-transparent bg-[#f5f7f3] text-[#5a7a72]"}`}>{s.icon} {s.label}</button>
                );
              })}
            </div>
            {/* 技能胶囊标签（激活后输入框上方出现，× 关闭回到普通对话） */}
            {activeSkill && (
              <div className="mb-2 flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-2xl border border-[#5a9e8e66] bg-[#5a9e8e14] py-0.5 pl-3 pr-1.5 text-xs font-semibold text-[#25584B]">
                  {SKILL_META[activeSkill].icon}
                  {SKILL_META[activeSkill].label}
                  <button onClick={() => setActiveSkill(null)} title="关闭技能" className="flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-[#5a9e8e22] text-[11px] text-[#5a9e8e]">✕</button>
                </span>
                <span className="text-[11px] text-[#9db8b0]">技能模式已开启 · 结果将直接在对话中呈现</span>
              </div>
            )}
            <div className="relative">
              <div className="rounded-2xl border border-[#f0f4ef] bg-white px-2 pb-1 pt-1.5 shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <div className="flex items-end gap-2">
                  <button onClick={() => setUploadPanelOpen((v) => !v)} title="上传图片（拍照/截图答疑）" className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-lg ${uploadPanelOpen ? "border border-[#5a9e8e] text-[#5a9e8e]" : "border-none text-[#b0b8b4]"} bg-[#f5f7f3]`}>
                    <Plus size={18} />
                  </button>
                  <button onClick={startWhiteboard} title="解题白板" className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-[#f5f7f3] text-[#b0b8b4] hover:text-[#5a9e8e]"><Pencil size={16} /></button>
                  <textarea ref={textareaRef} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown} onPaste={handlePaste} placeholder={activeSkill ? SKILL_META[activeSkill].placeholder : "输入你的问题…（支持 Ctrl+V 粘贴图片）"} rows={1} className="max-h-[164px] flex-1 resize-none overflow-y-auto border-none bg-transparent px-1 py-2.5 text-[15px] leading-[1.6] text-[#1a1a1a] outline-none" />
                  {pendingRedoRef.current && (
                    <button onClick={verifyRedo} disabled={verifying} className="flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#2e7d32] bg-white px-3.5 text-sm text-[#2e7d32] disabled:opacity-60">
                      {verifying ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} 验证答案
                    </button>
                  )}
                  <button onClick={() => void send()} disabled={loading || !input.trim()} className="flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border-none bg-[#5a9e8e] px-4 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60">
                    <Send size={14} /> 发送
                  </button>
                </div>
                <div className="mt-1 flex justify-end gap-1.5 pr-1.5 text-[10px] tracking-wide text-[#bcc8c2]">
                  <span>Enter 发送</span><span className="text-[#d8e0dc]">·</span><span>Ctrl+N 新建会话</span><span className="text-[#d8e0dc]">·</span><span>Ctrl+1/2/3 切换模式</span><span className="text-[#d8e0dc]">·</span><span>Ctrl+B 错题本</span>
                </div>
              </div>
              {/* 上传面板（+ 号按钮弹出的下拉面板） */}
              {uploadPanelOpen && (
                <>
                  <div onClick={() => setUploadPanelOpen(false)} className="fixed inset-0 z-[5]" />
                  <div className="absolute bottom-12 left-0 z-10 flex w-[240px] flex-col gap-1 rounded-xl border border-[#f0f4ef] bg-white p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
                    <button onClick={() => imgInputRef.current?.click()} className="flex cursor-pointer items-center gap-2.5 rounded-lg border-none bg-[#f5f7f3] px-2.5 py-2 text-left text-[13px] text-[#25584B]">
                      <ImagePlus size={16} className="text-[#5a9e8e]" /> 上传题目图片（OCR 识别后答疑）
                    </button>
                    <div className="px-1.5 py-1 text-[10px] text-[#9db8b0]">也可直接 Ctrl+V 粘贴图片到输入框</div>
                  </div>
                </>
              )}
            </div>
          </div>
          <input ref={imgInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImgUpload(f); e.target.value = ""; }} />
        </footer>
      </div>

      {/* 实时学情悬浮卡（对话区右侧，可收起） */}
      <LearningStatusCard open={statusOpen} onToggle={setStatusOpen} durationMs={now - sessionStartRef.current} coveredKps={coveredKps} estMastery={estMastery} stage={STAGES[stageIdx]} />

      {/* 我的错题本面板 */}
      <ErrorBookPanel open={showErrorBook} onClose={() => setShowErrorBook(false)} errors={errors} filteredErrors={filteredErrors} errorFilter={errorFilter} onFilterChange={setErrorFilter} errorTopics={errorTopics} onExport={exportErrorsMd} onExplain={(e) => { setShowErrorBook(false); void send(e.topic); }} onRedo={(e) => void redoError(e)} onDelete={(e) => void deleteError(e)} />

      {/* 苏格拉底引导弹窗 */}
      {guideModal.open && (
        <ModalShell title="苏格拉底引导" onClose={() => setGuideModal((g) => ({ ...g, open: false }))}>
          <div className="mb-3 rounded-[10px] bg-[#f5f7f3] p-2">
            <div className="mb-1.5 flex justify-between text-xs text-[#5a7a72]">
              <span>第 {guideModal.current + 1} / {guideModal.totalSteps} 步 · 主题「{guideModal.question.slice(0, 20)}」</span>
              <span style={{ color: guideModal.wrong >= 2 ? "#d46b5a" : "#5a9e8e" }}>答错 {guideModal.wrong}/3</span>
            </div>
            <div className="flex gap-1">{Array.from({ length: guideModal.totalSteps }).map((_, i) => <div key={i} className="h-[5px] flex-1 rounded" style={{ background: i < guideModal.current ? "#5a9e8e" : i === guideModal.current ? "#5a9e8e66" : "#f0f4ef" }} />)}</div>
          </div>
          {guideModal.feedback && (
            <div className={`mb-3 rounded-xl border px-3.5 py-2.5 text-sm leading-[1.7] ${guideModal.feedbackOk ? "border-[#cfe8dd] bg-[#eef7f2] text-[#2f7a5f]" : "border-[#f3d5cf] bg-[#fdf3f0] text-[#b0553f]"}`}>
              {renderMath(guideModal.feedback, "gf")}
            </div>
          )}
          <div className="mb-3 rounded-xl border border-[#f0f4ef] bg-[#f5f7f3] px-3.5 py-3 text-sm leading-[1.7] text-[#25584B]">{renderMath(guideModal.steps[guideModal.current]?.question || "请先思考一下…", "gq")}</div>
          <textarea value={guideInput} onChange={(e) => setGuideInput(e.target.value)} placeholder="写下你的思考…" className="mb-2.5 h-20 w-full resize-none rounded-lg border border-[#f0f4ef] px-3 py-2 text-sm text-[#25584B] outline-none focus:border-[#5a9e8e]" />
          <div className="flex justify-end gap-2">
            <button onClick={() => setGuideModal((g) => ({ ...g, open: false }))} className="cursor-pointer rounded-xl border border-[#f0f4ef] bg-white px-3.5 py-1.5 text-sm text-[#5a7a72]">放弃引导</button>
            <button onClick={() => void submitGuide()} disabled={!guideInput.trim() || guideModal.loading} className="flex cursor-pointer items-center gap-1.5 rounded-xl border-none bg-[#5a9e8e] px-3.5 py-1.5 text-sm text-white disabled:opacity-60">
              {guideModal.loading && <Loader2 size={13} className="animate-spin" />} 提交回答
            </button>
          </div>
        </ModalShell>
      )}

      {/* 解题白板弹窗：分步输入 + AI 校验 + 手绘草稿 */}
      {wbOpen && (
        <ModalShell title="解题白板" onClose={() => setWbOpen(false)} width={820}>
          <div className="flex min-h-[380px] gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#25584B]">解题步骤（{wbSteps.length} 步）</span>
                <button onClick={() => void checkAllSteps()} disabled={wbSteps.length === 0 || wbChecking} className="flex cursor-pointer items-center gap-1 rounded-[10px] border border-[#5a9e8e] bg-white px-2.5 py-1 text-xs text-[#5a9e8e] disabled:opacity-50">
                  {wbChecking ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />} AI 校验全部步骤
                </button>
              </div>
              {wbSteps.length === 0 && (
                <div className="flex flex-1 items-center justify-center rounded-[10px] border border-dashed border-[#f0f4ef] text-xs text-[#9db8b0]">
                  暂无步骤 —— 在下方输入解题步骤，按顺序添加后点击「AI 校验」
                </div>
              )}
              <div className="flex max-h-[260px] flex-col gap-1.5 overflow-y-auto">
                {wbSteps.map((s, i) => (
                  <div key={s.id} className={`rounded-[10px] border p-2.5 ${s.isCorrect === true ? "border-[#66bb6a] bg-[#e8f5e9]" : s.isCorrect === false ? "border-[#d46b5a] bg-[#fff5f5]" : "border-[#f0f4ef] bg-white"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 text-[13px] leading-[1.7] text-[#25584B]">
                        <span className="font-semibold text-[#5a9e8e]">步骤 {i + 1}：</span><span className="whitespace-pre-wrap">{renderMath(s.text, `wbm${i}`)}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {s.isCorrect === null && <button onClick={() => void checkStep(i)} disabled={wbChecking} className="h-6 cursor-pointer rounded-lg border border-[#5a9e8e] bg-white px-2 text-[11px] text-[#5a9e8e] disabled:opacity-60">AI 校验</button>}
                        {s.isCorrect === true && <CheckCircle2 size={18} className="text-[#2e7d32]" />}
                        {s.isCorrect === false && <XCircle size={18} className="text-[#d46b5a]" />}
                        <button onClick={() => delWbStep(s.id)} className="cursor-pointer border-none bg-none text-[#b0b8b4]"><X size={13} /></button>
                      </div>
                    </div>
                    {s.isCorrect === false && (s.feedback || s.suggestion) && (
                      <div className="mt-1.5 rounded-lg bg-[#ffecec] px-2 py-1.5 text-[11px] leading-[1.6] text-[#8b3a2f]">
                        {s.feedback && <div>💡 <b>问题：</b>{renderMath(s.feedback, `wbf${i}`)}</div>}
                        {s.suggestion && <div className="mt-0.5">🔧 <b>建议：</b>{renderMath(s.suggestion, `wbs${i}`)}</div>}
                      </div>
                    )}
                    {s.isCorrect === true && <div className="mt-1 text-[11px] text-[#2e7d32]">✅ 步骤正确，可继续下一步</div>}
                  </div>
                ))}
              </div>
              <div className="flex items-end gap-1.5">
                <textarea value={wbInput} onChange={(e) => setWbInput(e.target.value)} placeholder="输入解题步骤内容…" rows={2} className="flex-1 resize-none rounded-lg border border-[#f0f4ef] px-2.5 py-1.5 text-[13px] text-[#25584B] outline-none focus:border-[#5a9e8e]" />
                <button onClick={addWbStep} disabled={!wbInput.trim()} className="h-[34px] cursor-pointer rounded-[10px] border-none bg-[#5a9e8e] px-3.5 text-sm text-white disabled:opacity-60">添加步骤</button>
              </div>
            </div>
            {/* 右：手绘白板（辅助草稿） */}
            <div className="flex w-[280px] shrink-0 flex-col gap-1.5">
              <div className="flex justify-between text-xs text-[#5a7a72]">
                <span>✏️ 手绘草稿区</span>
                <button onClick={() => { const c = canvasRef.current; if (c) c.getContext("2d")!.clearRect(0, 0, c.width, c.height); }} className="flex cursor-pointer items-center gap-1 border-none bg-none text-[#5a9e8e]"><Eraser size={12} /> 清空</button>
              </div>
              <canvas ref={canvasRef} width={280} height={320} onPointerDown={wbDown} onPointerMove={wbMove} onPointerUp={wbUp} onPointerLeave={wbUp} className="cursor-crosshair rounded-[10px] border border-[#f0f4ef] bg-white" style={{ width: 280, height: 320, touchAction: "none" }} />
            </div>
          </div>
        </ModalShell>
      )}

      {/* 轻量 toast */}
      {toastMsg && (
        <div className="fixed bottom-8 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-[#25584B] px-4 py-2 text-xs text-white shadow-lg">{toastMsg}</div>
      )}
    </div>
  );
}
