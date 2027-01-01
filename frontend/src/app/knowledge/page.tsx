"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import {
  Bot, BookOpen, CheckCircle2, Copy, Download, History,
  ImagePlus, KeyRound, Lightbulb, Loader2, Menu, Network, Pencil, Plus, RefreshCw, Search,
  Send, Target, ThumbsDown, ThumbsUp, Trash2, Video, Volume2, Wrench, X, XCircle, Zap,
} from "lucide-react";

import * as agentTutorApi from "@/lib/api/agentTutor";
import type { AgentQueryData, ErrorBookItem, VideoSceneTask } from "@/lib/api/agentTutor";
import * as correctionApi from "@/lib/api/correction";
import type { StudyNotebookItem } from "@/lib/api/study-notebook";
import { addCompletedKp, addWeakKp, getTutorSync, recordTutorSession } from "@/lib/utils/tutorSync";
import { ERROR_TYPE_LABEL } from "@/lib/constants";
import { useAuthStore } from "@/stores/auth-store";
import DerivationLoader from "@/components/motion/DerivationLoader";
import Reveal from "@/components/motion/Reveal";
import CodeBlock from "@/components/tutoring/CodeBlock";
import MermaidDiagram from "@/components/tutoring/MermaidDiagram";
import KnowledgeGraphCard from "@/components/tutoring/KnowledgeGraphCard";
import type { GraphMastery } from "@/components/tutoring/KnowledgeGraphCard";
import LearningStatusCard from "@/components/tutoring/LearningStatusCard";
import NotebookImportModal from "@/components/tutoring/NotebookImportModal";

type AnswerMode = "direct" | "guide" | "video" | "variant";
type StageKey = "识别" | "讲解" | "举例" | "练习" | "总结";
type SkillKey = "diagnose" | "image" | "diagram" | "kg";
type Audience = "student" | "teacher";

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

/** 错题诊断结果（/correction/diagnose） */
interface DiagnosisData {
  summary?: string;
  diagnosed?: boolean;
  error_count?: number;
  errors?: Array<{
    step_index?: number | null;
    error_type?: string;
    location?: string | null;
    reason?: string | null;
  }>;
  weak_points?: string[];
  notebook_id?: string | null;
  question?: string;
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
  /** 错题诊断技能：结构化诊断结果卡片 */
  diagnosis?: DiagnosisData;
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
  retry?: { type: "agent" | "video"; question: string; skillType?: string; task?: "variant" };
  /** SSE 流式输出中（气泡尾部显示流式光标） */
  streaming?: boolean;
}

interface Session {
  id: string;
  title: string;
  messages: Msg[];
  created: number;
}

/** 模式记忆按使用角色隔离：教师端（教学讲解/变式命题/微课视频）与学生端（直接讲解/引导模式/视频教学）互不干扰 */
const modeStorageKey = (audience: Audience) => `tutor_answer_mode_v1_${audience}`;
/** 历史会话按「角色 + 用户」隔离存储：同一浏览器切换教师/学生或不同账号时不互相看到对方的会话 */
const sessionsStorageKey = (audience: Audience, userId: string) => `tutor_sessions_v1_${audience}_${userId}`;

const readSessions = (key: string): Session[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
};

// 欢迎页示例问题：点击自动发送，分别命中 4 大能力链路（讲解/示意图/分步解题/知识图谱）
const presetQuestions = [
  { label: "讲解函数单调性", query: "讲解函数单调性" },
  { label: "生成导数知识流程图", query: "生成导数知识流程图" },
  { label: "分步解题：已知 f(x)=2x+1，求 f(3)", query: "已知 f(x)=2x+1，求 f(3)，请分步解题" },
  { label: "梳理圆锥曲线的知识图谱", query: "梳理圆锥曲线的知识图谱" },
];

// 教师端（AI 教研助手）示例问题：分别指向教学讲解 / 变式命题 / 示意图 / 知识结构
const teacherPresetQuestions: Array<{ label: string; query: string; mode?: AnswerMode }> = [
  { label: "讲解函数单调性的教学要点", query: "函数单调性", mode: "direct" },
  { label: "为导数应用设计分层变式题组", query: "导数的应用", mode: "variant" },
  { label: "生成三角函数图像变换示意图", query: "生成三角函数图像变换示意图", mode: "direct" },
  { label: "梳理圆锥曲线的知识结构图谱", query: "梳理圆锥曲线的知识图谱", mode: "direct" },
];

/** 技能标签：点击按钮 → 输入框上方出现胶囊标签 + 占位符切换，发送时携带 skill_type 强制后端走对应能力链路 */
const SKILL_META: Record<SkillKey, { label: string; icon: React.ReactNode; placeholder: string; skillType: string }> = {
  diagnose: { label: "错题诊断", icon: <Target size={13} />, placeholder: "上传解题过程或输入步骤进行诊断", skillType: "diagnose" },
  image: { label: "图片答疑", icon: <ImagePlus size={13} />, placeholder: "上传题目图片或输入问题，我来帮你解答", skillType: "image" },
  diagram: { label: "生成示意图", icon: <Network size={13} />, placeholder: "描述你想要的示意图内容，例如：导数知识流程图", skillType: "diagram" },
  kg: { label: "知识图谱", icon: <BookOpen size={13} />, placeholder: "输入知识点，生成对应的知识依赖图谱", skillType: "knowledge_graph" },
};

const footerSkills: Array<{ label: string; icon: React.ReactNode; action: SkillKey | "import" }> = [
  { label: "错题诊断", icon: <Target size={13} />, action: "diagnose" },
  { label: "图片答疑", icon: <ImagePlus size={13} />, action: "image" },
  { label: "生成示意图", icon: <Network size={13} />, action: "diagram" },
  { label: "知识图谱", icon: <BookOpen size={13} />, action: "kg" },
  { label: "导入错题本", icon: <Download size={13} />, action: "import" },
];

// 教师端技能：聚焦备课教研（示意图 / 知识结构），不含学生向的错题诊断与错题本导入
const teacherFooterSkills: Array<{ label: string; icon: React.ReactNode; action: SkillKey }> = [
  { label: "生成示意图", icon: <Network size={13} />, action: "diagram" },
  { label: "知识图谱", icon: <BookOpen size={13} />, action: "kg" },
];

const answerModes: { key: AnswerMode; label: string }[] = [
  { key: "direct", label: "直接讲解" }, { key: "guide", label: "引导模式" }, { key: "video", label: "视频教学" },
];

// 教师端模式：教学讲解 / 变式命题 / 微课视频
const teacherAnswerModes: { key: AnswerMode; label: string }[] = [
  { key: "direct", label: "教学讲解" }, { key: "variant", label: "变式命题" }, { key: "video", label: "微课视频" },
];

// 教师端气泡操作：不含「收录错题本」，改为课堂实例与变式题
const teacherActions = ["复制内容", "重新生成", "课堂实例", "变式题"];

/** 会话列表相对时间：当天 HH:mm / 昨天 / M月D日 */
const relTime = (ts: number): string => {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "昨天";
  return d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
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
      out.push(<strong key={`b${i}`} className="font-bold text-[#335FA3]">{renderMath(p, `b${i}`)}</strong>);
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
            out.push(<code key={`c${i}-${ci}`} className="rounded bg-[#EAF1FB] px-1 py-px font-mono text-xs text-[#2B527F]">{cp}</code>);
          }
        } else if (cp) {
          // 知识点术语高亮：仅短术语（2-8 字）避免大面积着色
          if (topic && topic.length >= 2 && topic.length <= 8 && cp.includes(topic)) {
            const segs = cp.split(topic);
            segs.forEach((sg, si) => {
              if (sg) out.push(<React.Fragment key={`s${i}-${ci}-${si}`}>{renderMath(sg, `s${i}-${ci}-${si}`)}</React.Fragment>);
              if (si < segs.length - 1) out.push(<span key={`t${i}-${ci}-${si}`} className="rounded bg-[#3E72BE22] px-[3px] font-semibold text-[#2B527F]">{topic}</span>);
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
      out.push(<div key={i} className={`font-semibold text-[#335FA3] ${isH4 ? "text-sm" : "text-base"} mb-1.5 mt-3`}>{renderInline(line.replace(/^#+\s/, ""), topic)}</div>); return;
    }
    if (/^[-*]\s/.test(line)) { out.push(<div key={i} className="mb-1 pl-3 text-sm leading-[2] text-[#5B7496]">· {renderInline(line.replace(/^[-*]\s/, ""), topic)}</div>); return; }
    if (/^\d+\.\s/.test(line)) { out.push(<div key={i} className="mb-1 pl-3 text-sm leading-[2] text-[#5B7496]">{renderInline(line, topic)}</div>); return; }
    if (line.trim() === "") { out.push(<div key={i} className="h-3" />); return; }
    splitLongLine(line).forEach((chunk, j) => {
      out.push(<div key={`${i}-${j}`} className="mb-1.5 text-sm leading-[2] text-[#2B527F]">{renderInline(chunk, topic)}</div>);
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
    <div className="mb-1.5 rounded-xl border border-[#DCE7F5] bg-[#F7FAFE] p-3">
      <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[#2B527F]">
        <Pencil size={14} className="text-[#335FA3]" /> 分步解题 · 共 {solution.steps.length} 步 · 完成每步作答后点击「AI 校验」
      </div>
      <Reveal selector=":scope > div > div" stagger={0.035}>
      <div className="flex flex-col gap-2">
        {solution.steps.map((s, i) => {
          const c = checks[i];
          const bg = c?.status === "ok" ? "bg-[#E4F5EC] border-[#2E7D5B]" : c?.status === "fail" ? "bg-[#FBECEA] border-[#C4463E]" : "bg-white border-[#E1EAF6]";
          const task = s.prompt || s.content;
          return (
            <div key={i} className={`rounded-[10px] border p-2.5 ${bg}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 text-xs leading-[1.7] text-[#2B527F]">
                  <div className="mb-0.5 flex flex-wrap items-center gap-1 font-semibold text-[#335FA3]">
                    <span>{renderMath(s.title, `wbt${i}`)}</span>
                    {c?.status === "ok" && <span className="state-pill state-correct"><CheckCircle2 size={11} /> 正确</span>}
                    {c?.status === "fail" && <span className="state-pill state-wrong"><XCircle size={11} /> 有误</span>}
                    {c?.status === "checking" && <span className="state-pill bg-[#EAF1FB] text-[#335FA3]"><Loader2 size={11} className="animate-spin" /> 校验中</span>}
                  </div>
                  <div className="whitespace-pre-wrap">{renderMath(task, `wbp${i}`)}</div>
                </div>
                <button type="button" onClick={() => void check(i)} disabled={!((answers[i] || "").trim()) || c?.status === "checking"} className="flex h-[22px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#3E72BE] bg-white px-2 text-xs text-[#335FA3] transition-colors hover:bg-[#EAF1FB] disabled:opacity-60">
                  {c?.status === "checking" ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle2 size={11} />} AI 校验
                </button>
              </div>
              <textarea value={answers[i] || ""} onChange={(e) => setAnswers((p) => ({ ...p, [i]: e.target.value }))} aria-label={`第 ${i + 1} 步作答`} placeholder="写下你这一步的作答…" rows={2} className="mt-1.5 w-full resize-none field px-2.5 py-1.5 text-xs" />
              {c?.status === "fail" && (c.feedback || c.suggestion) && (
                <div className="mt-1.5 rounded-lg bg-[#FBECEA] px-2 py-1.5 text-xs leading-[1.6] text-[#C4463E]">
                  {c.feedback && (
                    <div className="flex items-start gap-1">
                      <Lightbulb size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span><b>问题：</b>{renderMath(c.feedback, `wbf${i}`)}</span>
                    </div>
                  )}
                  {c.suggestion && (
                    <div className="mt-0.5 flex items-start gap-1">
                      <Wrench size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span><b>建议：</b>{renderMath(c.suggestion, `wbs${i}`)}</span>
                    </div>
                  )}
                </div>
              )}
              {c?.status === "ok" && <div className="mt-1 flex items-center gap-1 text-xs text-[#2E7D5B]"><CheckCircle2 size={11} /> 这一步正确，可继续下一步</div>}
            </div>
          );
        })}
      </div>
      </Reveal>
      {allOk && solution.answer && (
        <div className="mt-2 flex items-center gap-1 rounded-lg bg-[#3E72BE10] px-2.5 py-1.5 text-xs text-[#2B527F]"><Target size={13} aria-hidden="true" /> <b>最终答案：</b>{renderMath(solution.answer, "wba")}</div>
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
    <div className="mb-1.5 rounded-xl border border-[#DCE7F5] bg-[#F7FAFE] p-3">
      <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[#2B527F]">
        <Video size={14} className="text-[#335FA3]" />
        {info.status === "done" ? <>微讲解视频 · {info.topic || "已生成"}</> : info.status === "failed" ? <>视频生成失败</> : <>微讲解视频生成中…</>}
        {info.status !== "done" && info.status !== "failed" && <Loader2 size={13} className="animate-spin text-[#335FA3]" />}
      </div>
      {info.status === "done" && info.video_url ? (
        blobUrl ? (
          <video src={blobUrl} controls className="max-h-[360px] w-full rounded-[10px] border border-[#E1EAF6] bg-black" />
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-[10px] border border-[#E1EAF6] bg-[#F7FAFE] py-8 text-xs text-[#5B7496]"><Loader2 size={14} className="animate-spin text-[#335FA3]" /> 视频加载中…</div>
        )
      ) : info.status === "failed" ? (
        <div className="rounded-md bg-[#C4463E10] px-2.5 py-2 text-xs text-[#C4463E]">{info.error || "渲染失败，请稍后重试"}</div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {STAGES.map(([k, label], i) => (
            <div key={k} className="flex items-center gap-2 rounded-[10px] border border-[#E1EAF6] bg-white px-2.5 py-1.5 text-xs text-[#5B7496]">
              {i < stageIdx ? <CheckCircle2 size={14} className="text-[#2E7D5B]" /> : i === stageIdx ? <Loader2 size={14} className="animate-spin text-[#335FA3]" /> : <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#E1EAF6]" />}
              <span className={i <= stageIdx ? "font-semibold text-[#335FA3]" : ""}>{label}</span>
              {i === stageIdx && k === "rendering" && <span className="text-[#6B7E96]">（逐帧渲染，约 1-3 分钟）</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 错题诊断技能：结构化分步诊断卡片（气泡内渲染，展示错因/位置/原因/薄弱点） */
function DiagnosisCard({ data }: { data: DiagnosisData }) {
  const errors = data.errors || [];
  const undiagnosed = data.diagnosed === false;
  return (
    <div className="mb-1.5 rounded-xl border border-[#DCE7F5] bg-[#F7FAFE] p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-[#2B527F]">
        <Target size={14} className="text-[#335FA3]" /> 错题诊断
        {undiagnosed ? (
          <span className="rounded-full bg-[#F7FAFE] px-2 py-0.5 text-xs font-normal text-[#6B7E96]">未提供可诊断步骤</span>
        ) : (
          <span className={`rounded-full px-2 py-0.5 text-xs font-normal ${errors.length ? "bg-[#FBECEA] text-[#C4463E]" : "bg-[#E4F5EC] text-[#2E7D5B]"}`}>
            {errors.length ? `发现 ${errors.length} 处问题` : "未发现明显错误"}
          </span>
        )}
        {data.notebook_id && <span className="ml-auto text-xs font-normal text-[#5B7496]">已收录错题本</span>}
      </div>
      {data.question && (
        <div className="mb-2 rounded-lg border border-[#E1EAF6] bg-white px-2.5 py-1.5 text-xs leading-[1.8] text-[#2B527F]">
          <span className="text-[#5B7496]">题目：</span>{renderMath(data.question, "dq")}
        </div>
      )}
      {data.summary && (
        <div className="mb-2 whitespace-pre-wrap text-xs leading-[1.9] text-[#2B527F]">{renderInline(data.summary)}</div>
      )}
      {errors.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {errors.map((err, i) => (
            <div key={i} className="rounded-[10px] border border-[#F2D0CB] bg-[#FBECEA] p-2.5">
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded-full bg-[#FBECEA] px-2 py-0.5 font-semibold text-[#C4463E]">
                  {err.error_type ? (ERROR_TYPE_LABEL[err.error_type] ?? err.error_type) : "错因"}
                </span>
                {err.step_index != null && <span className="text-[#5B7496]">第 {err.step_index} 步</span>}
                {err.location && <span className="text-[#5B7496]">{err.location}</span>}
              </div>
              {err.reason && (
                <div className="text-xs leading-[1.8] text-[#2B527F]">{renderMath(err.reason, `dr${i}`)}</div>
              )}
            </div>
          ))}
        </div>
      )}
      {(data.weak_points || []).length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[#5B7496]">
          <span>薄弱点：</span>
          {(data.weak_points || []).map((w, i) => (
            <span key={i} className="rounded-full bg-[#3E72BE14] px-2 py-0.5 text-[#2B527F]">{w}</span>
          ))}
        </div>
      )}
      {undiagnosed && (
        <div className="rounded-md bg-[#F7FAFE] px-2.5 py-1.5 text-xs leading-[1.7] text-[#5B7496]">
          请上传清晰的解题过程图片，或按步骤输入你的解题过程后再诊断。
        </div>
      )}
    </div>
  );
}

// ============ 通用弹窗外壳 ============

function ModalShell({ title, onClose, children, width = 560 }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[86vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-20px_rgba(43,82,127,0.45)]"
        style={{ maxWidth: width }}
      >
        <div className="flex items-center justify-between border-b border-[#EAF1FB] px-5 py-3">
          <span id={titleId} className="text-sm font-bold text-[#2B527F]">{title}</span>
          <button type="button" onClick={onClose} aria-label="关闭弹窗" className="rounded-lg p-1 text-[#6B7E96] transition-colors hover:bg-[#EAF1FB] hover:text-[#2B527F]"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

// ============ 页面主体 ============

export default function SmartTutoringPage() {
  // 角色区分：教师端为「AI 教研助手」，学生端为「智能辅导」（同一页面，两套模式/技能/文案）
  const user = useAuthStore((s) => s.user);
  const isTeacher = user?.role === "teacher";
  const audience: Audience = isTeacher ? "teacher" : "student";
  const studentId = user?.id || "demo_student";
  // 会话存储键：角色 + 用户 ID；身份未就绪时用匿名键，身份确定后切换到对应账号的会话库
  const sessionsKey = sessionsStorageKey(audience, studentId);
  const sessionsKeyRef = useRef(sessionsKey);
  sessionsKeyRef.current = sessionsKey;
  const [messages, setMessages] = useState<Msg[]>([]);
  const messagesRef = useRef<Msg[]>([]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [answerMode, setAnswerMode] = useState<AnswerMode>("direct");
  // 记住上次选择的模式（按角色隔离）：刷新/重新进入页面时不再悄悄回到默认模式
  useEffect(() => {
    try {
      const saved = localStorage.getItem(modeStorageKey(audience));
      const allowed = isTeacher ? ["direct", "variant", "video"] : ["direct", "guide", "video"];
      if (saved && allowed.includes(saved)) setAnswerMode(saved as AnswerMode);
      else setAnswerMode("direct");
    } catch { /* ignore */ }
  }, [audience, isTeacher]);
  // 当前激活的技能标签（同一时间只激活一个，切换自动替换，× 关闭回到普通对话）
  const [activeSkill, setActiveSkill] = useState<SkillKey | null>(null);
  // 角色切换/初始化后：教师端只允许示意图与知识图谱技能，清除学生向技能（错题诊断/图片答疑）
  useEffect(() => {
    if (isTeacher && activeSkill && activeSkill !== "diagram" && activeSkill !== "kg") setActiveSkill(null);
  }, [isTeacher, activeSkill]);
  const [stageIdx, setStageIdx] = useState(0);
  const [sessions, setSessions] = useState<Session[]>(() => readSessions(sessionsKey));
  // 会话历史侧边栏（左侧可折叠）
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sessionSearch, setSessionSearch] = useState("");
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const currentSessionIdRef = useRef<string | null>(null);
  const setCurrentSession = (id: string | null) => { currentSessionIdRef.current = id; setCurrentSessionId(id); };
  // 账号/角色切换（登录、退出、切换身份）：重新加载对应账号的会话列表，并清空当前对话与搜索，避免上一身份的内容残留
  const identityRef = useRef(sessionsKey);
  useEffect(() => {
    const prev = identityRef.current;
    identityRef.current = sessionsKey;
    setSessions(readSessions(sessionsKey));
    if (prev !== sessionsKey) {
      currentSessionIdRef.current = null;
      setCurrentSessionId(null);
      setMessages([]);
      setInput("");
      setActiveSkill(null);
      setStageIdx(0);
      setSessionSearch("");
      setImportOpen(false);
      setSidebarOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsKey]);
  // AI 点赞/点踩（按消息 id 记录投票态，本地状态）
  const [feedbackMap, setFeedbackMap] = useState<Record<string, "like" | "dislike">>({});
  // 引导模式（苏格拉底式分步弹窗，走 /query answer_mode=guide）
  const [guideModal, setGuideModal] = useState<{ open: boolean; question: string; steps: Array<{ step_id: number; question: string }>; answers: string[]; sessionId: string; current: number; wrong: number; loading: boolean; totalSteps: number; feedback: string; feedbackOk: boolean }>({ open: false, question: "", steps: [], answers: [], sessionId: "", current: 0, wrong: 0, loading: false, totalSteps: 5, feedback: "", feedbackOk: true });
  const [guideInput, setGuideInput] = useState("");
  const [guideAwaitingTopic, setGuideAwaitingTopic] = useState(false);
  // 错题本（仅用于「收录错题本」按钮的已收录高亮）
  const [errors, setErrors] = useState<ErrorBookItem[]>([]);
  // 从错题本导入错题到智能辅导
  const [importOpen, setImportOpen] = useState(false);
  // 本地掌握度（来自 tutorSync：completedKps/weakKps）
  const [masteryMap, setMasteryMap] = useState<Record<string, GraphMastery>>({});
  // 上传面板 / 图片答疑
  const [uploadPanelOpen, setUploadPanelOpen] = useState(false);
  // 错题诊断技能：诊断表单状态
  const [diagFile, setDiagFile] = useState<File | null>(null);
  const [diagSteps, setDiagSteps] = useState("");
  const [diagQuestion, setDiagQuestion] = useState("");
  const [diagPointCode, setDiagPointCode] = useState("");
  const [diagRunning, setDiagRunning] = useState(false);
  const diagFileRef = useRef<HTMLInputElement>(null);
  const diagStepsRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const topicRef = useRef("");
  const sessionStartRef = useRef(Date.now());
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

  /** 本地掌握度刷新（完成知识点=mastered / 薄弱点=learning）；按当前用户隔离 */
  const refreshMastery = useCallback(() => {
    const t = getTutorSync(studentId);
    const map: Record<string, GraphMastery> = {};
    t.completedKps.forEach((k) => { map[k] = "mastered"; });
    t.weakKps.forEach((w) => { if (!map[w.name]) map[w.name] = "learning"; });
    setMasteryMap(map);
  }, [studentId]);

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
      try { localStorage.setItem(sessionsKeyRef.current, JSON.stringify(capped)); } catch { /* 存储满时忽略 */ }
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

  /** 清空错题诊断表单 */
  const resetDiagnoseForm = () => {
    setDiagFile(null);
    setDiagSteps("");
    setDiagQuestion("");
    setDiagPointCode("");
    if (diagFileRef.current) diagFileRef.current.value = "";
  };

  /** 新建会话：当前会话已持久化，清空进入空白对话 */
  const newSession = () => {
    setCurrentSession(null);
    setMessages([]);
    setInput("");
    setActiveSkill(null);
    setStageIdx(0);
    setGuideAwaitingTopic(false);
    resetDiagnoseForm();
    sessionStartRef.current = Date.now();
  };

  const deleteSession = (id: string) => {
    if (!window.confirm("删除后无法恢复，确定要删除这条历史会话吗？")) return;
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      try { localStorage.setItem(sessionsKeyRef.current, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
    if (currentSessionIdRef.current === id) { setCurrentSession(null); setMessages([]); }
    toast("会话已删除");
  };

  const clearAllSessions = () => {
    if (sessions.length === 0) { toast("暂无会话可清空"); return; }
    if (!window.confirm(`将删除全部 ${sessions.length} 条历史会话，且无法恢复。确定继续吗？`)) return;
    setSessions([]);
    try { localStorage.setItem(sessionsKeyRef.current, "[]"); } catch { /* ignore */ }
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
    setActiveSkill(null);
    setStageIdx(0);
    sessionStartRef.current = Date.now();
  };

  // ============ 核心请求链路 ============

  /** 流式/非流式完成后的阶段联动（本地记录版） */
  const afterAgentResponse = (stage: StageKey | undefined, topic: string) => {
    if (stage) setStageIdx(STAGES.indexOf(stage));
    // 学习记录 / 掌握度联动仅用于学生端；教师端不记录个人学习进度
    if (isTeacher) return;
    if (stage === "总结") {
      addCompletedKp(topic, studentId);
      refreshMastery();
      recordTutorSession({
        id: currentSessionIdRef.current || `s-${Date.now()}`,
        title: messagesRef.current.find((m) => m.role === "user")?.content?.slice(0, 20) || "新会话",
        date: Date.now(),
        durationMin: Math.max(1, Math.round((Date.now() - sessionStartRef.current) / 60000)),
        kps: Array.from(new Set(messagesRef.current.filter((m) => m.role === "assistant" && m.topic).map((m) => m.topic!))),
        errorCount: errors.length,
      }, studentId);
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
      const d = await agentTutorApi.agentQuery({ question: raw, answer_mode: "direct", skill_type: skillType || null, student_id: studentId, audience, has_image: skillType === "image" || undefined });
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
  const askAgentStream = async (raw: string, aMsgId: string, task?: "variant") => {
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
        { question: raw, answer_mode: "direct", student_id: studentId, audience, teacher_task: task },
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
          ? { ...m, content: "AI 暂时无法回答，请稍后再试", streaming: false, actions: true, error: true, retry: { type: "agent", question: raw, task } }
          : m)));
      } else {
        flushContent(true);
        setMessages((prev) => prev.map((m) => (m.id === aMsgId ? { ...m, content, stage, topic, streaming: false, actions: true } : m)));
        afterAgentResponse(stage, topic);
      }
    } catch {
      if (!pushed) {
        push({ id: aMsgId, role: "assistant", content: "网络异常，AI 暂时无法回答，请稍后再试", created_at: Date.now(), actions: true, error: true, retry: { type: "agent", question: raw, task } });
      } else {
        setMessages((prev) => prev.map((m) => (m.id === aMsgId ? { ...m, streaming: false, actions: true, error: true, retry: { type: "agent", question: raw, task } } : m)));
      }
    } finally {
      setLoading(false);
    }
  };

  const askAgent = async (raw: string, skillType?: string, task?: "variant") => {
    const aMsgId = `a-${Date.now()}`;
    setLoading(true);
    // 技能链路保持非流式（需要 mermaid_code/steps 等结构化字段）；普通问答走 SSE 流式渲染
    if (skillType) await askAgentBlocking(raw, skillType, aMsgId);
    else await askAgentStream(raw, aMsgId, task);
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

  const send = async (
    question?: string,
    mode?: AnswerMode,
    opts?: { plain?: boolean },
  ) => {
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
    if (qm === "variant") { await askAgent(raw, undefined, "variant"); return; }
    // 技能模式：携带 skill_type 强制后端走对应能力链路（导入题/错题诊断走普通对话链路）
    const skillType = opts?.plain || activeSkill === "diagnose" ? undefined : activeSkill ? SKILL_META[activeSkill].skillType : undefined;
    await askAgent(raw, skillType);
  };

  /** 从错题本导入：错题诊断模式下直接发起诊断（沿用原始提交记录或已记录的作答），
   *  否则直接把该题作为用户消息发给智能辅导讲解 */
  const importFromNotebook = (item: StudyNotebookItem) => {
    const question = item.question.trim();
    if (!question) { toast("该错题未记录题目内容，暂不能导入"); return; }
    setImportOpen(false);
    if (activeSkill === "diagnose") {
      setDiagQuestion(question);
      setDiagPointCode(item.point_code || "");
      const submissionId = item.submission_id || undefined;
      const recorded = (item.student_answer || "").trim();
      setDiagSteps(submissionId ? "" : recorded);
      if (submissionId || recorded) {
        toast("已从错题本导入，正在诊断这道错题");
        void handleDiagnose({
          submissionId,
          stepsText: submissionId ? undefined : recorded,
          question,
          pointCode: item.point_code || "",
        });
        return;
      }
      // 错题本里没有记录当时的作答过程：留在表单里，补齐步骤或上传图片后即可诊断
      toast("已填入题目与考点；这道错题没有记录解题过程，补充步骤或上传图片后即可诊断");
      requestAnimationFrame(() => diagStepsRef.current?.focus());
      return;
    }
    setActiveSkill(null);
    const topicText = item.topic && item.topic !== "未标注考点" ? `\n（考点：${item.topic}）` : "";
    const prompt = `请讲解这道错题：\n${question}${topicText}`;
    void send(prompt, answerMode, { plain: true });
    toast(answerMode === "video" ? "已从错题本导入，正在生成微讲解视频" : answerMode === "guide" ? "已从错题本导入，开始引导式学习" : "已从错题本导入，正在为你讲解");
  };

  /** 错题诊断：上传解题过程图片或输入步骤 → /correction/diagnose → 结构化诊断卡片 + 自动收录错题本
   *  override：从错题本导入时直接发起诊断（沿用原始提交记录或已记录的作答），不必等用户补步骤 */
  const handleDiagnose = async (override?: {
    submissionId?: string;
    stepsText?: string;
    question?: string;
    pointCode?: string;
  }) => {
    if (diagRunning || loading) return;
    const stepsText = (override?.stepsText ?? diagSteps).trim();
    const file = override ? null : diagFile;
    const hasSubmission = Boolean(override?.submissionId);
    if (!hasSubmission && !file && !stepsText) { toast("请上传解题过程图片或输入解题步骤"); return; }
    const qText = (override?.question ?? diagQuestion).trim();
    const pCode = (override?.pointCode ?? diagPointCode).trim();
    const summaryLines: string[] = [];
    if (qText) summaryLines.push(`题目：${qText}`);
    if (pCode) summaryLines.push(`考点：${pCode}`);
    if (hasSubmission) summaryLines.push("解题过程：沿用这道错题已上传的作答记录");
    if (file) summaryLines.push(`解题过程图片：${file.name}`);
    if (stepsText) summaryLines.push(`解题步骤：\n${stepsText}`);
    push({ id: `ud-${Date.now()}`, role: "user", content: `错题诊断\n${summaryLines.join("\n")}`, created_at: Date.now() });
    setDiagRunning(true);
    setLoading(true);
    try {
      let submissionId: string | undefined = override?.submissionId;
      if (file) {
        const rec = await correctionApi.recognizeMathImage(file, { textHint: stepsText || undefined });
        submissionId = rec.submission_id;
      }
      const diag = await correctionApi.diagnose({
        submission_id: submissionId,
        steps_text: submissionId ? undefined : stepsText || undefined,
        question_text: qText || undefined,
        point_code: pCode || undefined,
      });
      const errorCount = diag.errors?.length ?? diag.error_count ?? 0;
      const undiagnosed = diag.diagnosed === false;
      push({
        id: `diag-${Date.now()}`,
        role: "assistant",
        content: undiagnosed ? "未能完成诊断：未提供可诊断的解题步骤。" : `已完成解题过程诊断，共发现 ${errorCount} 处问题。`,
        created_at: Date.now(),
        diagnosis: { ...diag, question: qText || undefined },
      });
      push({
        id: `ds-${Date.now()}`,
        role: "system",
        content: diag.notebook_id ? "诊断结果已自动收录到错题本，可在下方继续提问追问。" : "诊断完成，可在下方继续提问追问。",
        created_at: Date.now(),
        errorBook: Boolean(diag.notebook_id),
      });
      setActiveSkill(null);
      resetDiagnoseForm();
      toast(undiagnosed ? "未提供可诊断步骤" : errorCount > 0 ? `诊断完成，发现 ${errorCount} 处问题` : "诊断完成，未发现明显错误");
    } catch (err) {
      push({
        id: `de-${Date.now()}`,
        role: "assistant",
        content: err instanceof Error ? `诊断失败：${err.message}` : "诊断失败，请稍后重试",
        created_at: Date.now(),
        error: true,
      });
      toast("诊断失败，请稍后重试");
    } finally {
      setDiagRunning(false);
      setLoading(false);
    }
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
    // 教师端：面向教研的操作（课堂实例 / 变式题），不提供「收录错题本」
    if (isTeacher) {
      if (action === "课堂实例") void send(`请为「${t}」设计 2-3 个课堂引入或生活实例，并说明各自的教学落点与适用教学环节`, "direct");
      else if (action === "变式题") void send(`请围绕「${t}」设计分层变式题`, "variant");
      // 「重新生成」沿用当前模式：变式命题模式仍然重出变式题组，不悄悄切回教学讲解
      else if (answerMode === "variant") void send(`请围绕「${t}」重新设计一组分层变式题`, "variant");
      else void send(`请重新完整讲解「${t}」的教学要点（重难点、易错点与教学建议）`, "direct");
      return;
    }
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
        addWeakKp(topic, studentId);
        refreshMastery();
        await fetchErrors();
        toast(`「${topic}」已收录错题本`);
      } else {
        toast("收录错题本失败");
      }
    } catch { toast("收录错题本失败，请检查后端服务"); }
  }, [fetchErrors, refreshMastery, toast, studentId]);

  const handleVote = (id: string, type: "like" | "dislike") => {
    const cur = feedbackMap[id];
    const next = cur === type ? null : type;
    setFeedbackMap((p) => { const n = { ...p }; if (next) n[id] = next; else delete n[id]; return n; });
    if (next === "like") toast("感谢你的认可");
    else if (next === "dislike") toast("已收到反馈，我们会持续优化");
    else toast("已取消反馈");
  };

  /** 失败重试：移除失败气泡后同参重发 */
  const handleRetry = (m: Msg) => {
    const r = m.retry;
    if (!r) return;
    setMessages((prev) => prev.filter((x) => x.id !== m.id));
    if (r.type === "agent") void askAgent(r.question, r.skillType, r.task);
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
        addWeakKp(question.slice(0, 30), studentId);
        refreshMastery();
        const nextWrong = wrong + 1;
        const wrongText = feedbackText || String(r.content || "思路还差一点，换个角度再想想。");
        setGuideModal((g) => ({ ...g, wrong: nextWrong, loading: false, feedback: wrongText, feedbackOk: false }));
        push({ id: `ga-${Date.now()}`, role: "assistant", content: wrongText, created_at: Date.now() });
        if (nextWrong >= 3) {
          // 苏格拉底降级过渡：提示 → 关闭引导 → 切换直接讲解 → 1.5s 后自动重发原题
          setGuideModal((g) => ({ ...g, open: false }));
          setAnswerMode("direct");
          try { localStorage.setItem(modeStorageKey(audience), "direct"); } catch { /* ignore */ }
          toast("连续 3 次未答对，已切换为直接讲解模式");
          setTimeout(() => void send(question, "direct"), 1500);
        }
      } else {
        const finished = r.finished === true || r.completed === true || r.done === true;
        const nextStep = r.next_step as Record<string, unknown> | undefined;
        // 下一步引导问题只取后端 next_step.prompt，避免把评估反馈等文本混入问题框
        const nextPrompt = String(nextStep?.prompt ?? "");
        if (!finished && nextPrompt && nextPrompt !== steps[current]?.question) {
          setGuideModal((g) => ({ ...g, steps: [...g.steps, { step_id: Number(nextStep?.step_id ?? g.steps.length + 1), question: nextPrompt }], current: g.current + 1, wrong: 0, loading: false, feedback: `${feedbackText || "回答正确！"}`, feedbackOk: true }));
          push({ id: `ga-${Date.now()}`, role: "assistant", content: `${feedbackText || "回答正确！"}\n\n${nextPrompt}`, created_at: Date.now() });
        } else {
          setGuideModal((g) => ({ ...g, open: false }));
          push({ id: `ga-${Date.now()}`, role: "assistant", content: `${feedbackText || "回答正确！引导完成，思路已经很清晰了。"}`, created_at: Date.now() });
          addCompletedKp(question.slice(0, 30), studentId);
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
    try { localStorage.setItem(modeStorageKey(audience), m); } catch { /* ignore */ }
    if (m === "guide") {
      setGuideAwaitingTopic(true);
      push({ id: `gm-${Date.now()}`, role: "system", content: "引导模式已开启：请输入想学习的知识点，我将开始苏格拉底式阶梯提问（答对才推进，连错 3 次自动转为直接讲解）。", created_at: Date.now(), guideEntry: true });
    } else if (m === "video") {
      setGuideAwaitingTopic(false);
      push({ id: `vm-${Date.now()}`, role: "system", content: isTeacher
        ? "微课视频已开启：请输入知识点或题目，我将生成微讲解视频（脚本 → 画面 → 逐帧渲染 MP4，约 2-4 分钟），可直接用于课堂播放或学生预习。"
        : "视频教学已开启：请输入知识点或题目，我将生成微讲解视频（脚本 → 画面 → 逐帧渲染 MP4，约 2-4 分钟）。", created_at: Date.now() });
    } else if (m === "variant") {
      setGuideAwaitingTopic(false);
      push({ id: `tm-${Date.now()}`, role: "system", content: "变式命题已开启：请输入知识点或原题，我将生成由浅入深的分层变式题（附答案、解析与变式意图）。", created_at: Date.now() });
    } else {
      setGuideAwaitingTopic(false);
    }
  };

  // ============ 图片答疑（复用 sx OCR 接口 /ocr/math-recognize） ============

  const handleImgUpload = async (file: File) => {
    push({ id: `uimg-${Date.now()}`, role: "user", content: `上传图片：${file.name}（${(file.size / 1024).toFixed(1)} KB）`, created_at: Date.now() });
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

  const filteredSessions = sessionSearch.trim()
    ? sessions.filter((s) => s.title.toLowerCase().includes(sessionSearch.trim().toLowerCase()))
    : sessions;
  // 实时学情派生数据：已覆盖知识点（去重）+ 预估掌握度（阶段进度 45% 权重 + 覆盖知识点掌握度 55% 权重）
  const coveredKps = Array.from(new Set(messages.filter((m) => m.role === "assistant" && m.topic).map((m) => m.topic!)));
  const estMastery = Math.min(95, Math.round(
    (stageIdx / (STAGES.length - 1)) * 45 +
    (coveredKps.length ? coveredKps.reduce((s, k) => s + (masteryMap[k] === "mastered" ? 100 : masteryMap[k] === "learning" ? 60 : 35), 0) / coveredKps.length * 0.55 : 0),
  ));
  // 按角色区分的界面配置：教师端为「AI 教研助手」，学生端保持「智能辅导」
  const roleModes = isTeacher ? teacherAnswerModes : answerModes;
  const roleFooterSkills: Array<{ label: string; icon: React.ReactNode; action: SkillKey | "import" }> = isTeacher ? teacherFooterSkills : footerSkills;
  const rolePresets: Array<{ label: string; query: string; mode?: AnswerMode }> = isTeacher ? teacherPresetQuestions : presetQuestions;
  const roleActions = isTeacher ? teacherActions : ["复制内容", "重新生成", "举个例子", "再出一题", "收录错题本"];
  const roleWelcomeTitle = isTeacher ? "你好，我是你的 AI 教研助手" : "你好，我是你的 AI 辅导助手";
  const roleWelcomeDesc = isTeacher
    ? "备课讲解、变式命题、微课视频，以及教学示意图与知识结构梳理"
    : "我可以陪你讲解高中数学知识点、练习题目、生成示意图和梳理知识路径";

  // 点击5节点进度条 → 滚动定位到对应阶段消息并高亮
  const scrollToStage = (stage: StageKey) => {
    const idx = STAGES.indexOf(stage);
    if (idx < 0) return;
    setStageIdx(idx);
    const target = messages.find((m) => m.role === "assistant" && m.stage === stage);
    if (target) {
      const el = document.getElementById(`msg-${target.id}`);
      if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.style.transition = "background 0.3s"; el.style.background = "var(--color-primary-light)"; setTimeout(() => { el.style.background = ""; }, 1500); }
    }
  };

  const autoResize = () => { const t = textareaRef.current; if (!t) return; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 164) + "px"; };
  useEffect(() => { autoResize(); }, [input]);
  const onKeyDown = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } };

  // 全局快捷键：Ctrl+N 新建会话 / Ctrl+1/2/3 切换辅导模式
  const shortcutRef = useRef<{ newSession: () => void; onModeChange: (m: AnswerMode) => void }>({ newSession: () => { }, onModeChange: () => { } });
  useEffect(() => {
    shortcutRef.current = { newSession, onModeChange };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "n") { e.preventDefault(); shortcutRef.current.newSession(); }
      else if (k === "1") { e.preventDefault(); shortcutRef.current.onModeChange("direct"); }
      else if (k === "2") { e.preventDefault(); shortcutRef.current.onModeChange(isTeacher ? "variant" : "guide"); }
      else if (k === "3") { e.preventDefault(); shortcutRef.current.onModeChange("video"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isTeacher]);

  const btnBase = "inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E1EAF6] bg-white px-2.5 py-1 text-xs text-[#5B7496] transition-colors hover:border-[#A9C8E8] hover:bg-[#F7FAFE] hover:text-[#2B527F]";
  const voteStyle = (active: boolean) => `inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors ${active ? "border-[#3E72BE] bg-[#EAF1FB] text-[#335FA3]" : "border-[#E1EAF6] bg-white text-[#6B7E96] hover:border-[#A9C8E8] hover:text-[#2B527F]"}`;
  const loadingLabel = diagRunning ? "解题过程诊断中…" : activeSkill === "diagram" ? "示意图生成中…" : activeSkill === "kg" ? "知识图谱生成中…" : activeSkill === "image" ? "题目解答生成中…" : isTeacher ? (answerMode === "variant" ? "变式题组生成中…" : "AI 正在生成教研内容…") : "AI 正在生成中…";

  return (
    <div className="relative flex h-[calc(100vh-120px)] overflow-hidden rounded-xl bg-[#F7FAFE]">

      {/* 左侧可折叠会话历史侧边栏（新建会话 + 搜索 + 列表 + 删除 + 清空） */}
      <aside aria-label="历史会话" aria-hidden={!sidebarOpen} inert={!sidebarOpen} className={`absolute inset-y-0 left-0 z-30 shrink-0 overflow-hidden bg-white transition-[width] duration-200 lg:relative ${sidebarOpen ? "w-[240px] border-r border-[#E1EAF6] shadow-[8px_0_24px_-16px_rgba(43,82,127,0.35)] lg:shadow-none" : "w-0"}`}>
        <div className="flex h-full w-[240px] flex-col">
          <div className="border-b border-[#E1EAF6] p-3">
            <div className="mb-2.5 flex items-center gap-1.5 px-0.5 text-sm font-bold text-[#2B527F]"><History size={14} className="text-[#335FA3]" /> 历史会话</div>
            <button type="button" onClick={newSession} className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border-none bg-[#3E72BE] py-2 text-sm font-semibold text-white transition-colors hover:bg-[#335FA3]"><Plus size={14} /> 新建会话</button>
            <div className="relative mt-2">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B7E96]" />
              <input aria-label="搜索会话标题" value={sessionSearch} onChange={(e) => setSessionSearch(e.target.value)} placeholder="搜索会话标题…" className="w-full box-border rounded-[10px] border border-[#E1EAF6] bg-[#F7FAFE] py-1.5 pl-7 pr-2.5 text-xs text-[#2B527F] outline-none focus:border-[#3E72BE]" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {sessions.length === 0 && <div className="py-5 text-center text-xs text-[#6B7E96]">暂无历史会话</div>}
            {sessions.length > 0 && filteredSessions.length === 0 && <div className="py-5 text-center text-xs text-[#6B7E96]">未找到匹配「{sessionSearch}」的会话</div>}
            {filteredSessions.map((s) => {
              const active = s.id === currentSessionId;
              return (
                <div
                  key={s.id}
                  role="button"
                  tabIndex={0}
                  aria-current={active ? "true" : undefined}
                  onClick={() => loadSession(s)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); loadSession(s); } }}
                  className={`group relative mb-1.5 cursor-pointer rounded-[10px] border p-2.5 transition-colors ${active ? "border-[#3E72BE66] bg-[#EAF1FB]" : "border-[#E1EAF6] bg-[#F7FAFE] hover:border-[#A9C8E8] hover:bg-white"}`}
                  style={{ borderLeftWidth: 3, borderLeftColor: active ? "#3E72BE" : "transparent" }}
                >
                  <div className="truncate pr-5 text-xs text-[#2B527F]" style={{ fontWeight: active ? 600 : 400 }}>{s.title}</div>
                  <div className="mt-0.5 text-xs text-[#6B7E96]">{relTime(s.created)} · {s.messages.length} 条</div>
                  <button
                    type="button"
                    aria-label={`删除会话：${s.title}`}
                    title="删除会话"
                    onClick={(e) => { e.stopPropagation(); deleteSession(s.id); }}
                    className="absolute right-1.5 top-1.5 rounded-md p-0.5 text-[#6B7E96] opacity-0 transition-opacity hover:bg-[#FBECEA] hover:text-[#C4463E] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="border-t border-[#E1EAF6] p-2">
            <button type="button" onClick={clearAllSessions} className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-[#F2D0CB] bg-[#FBECEA] py-1.5 text-xs text-[#C4463E] transition-colors hover:bg-[#F7DCD9]"><Trash2 size={12} /> 清空所有会话</button>
          </div>
        </div>
      </aside>

      {/* 右侧主区域（header + main + footer 纵向排列） */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[#E1EAF6] bg-white/95 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => setSidebarOpen((v) => !v)} aria-label={sidebarOpen ? "收起会话列表" : "展开会话列表"} aria-expanded={sidebarOpen} title={sidebarOpen ? "收起会话列表" : "展开会话列表"} className="rounded-lg p-1.5 text-[#2B527F] transition-colors hover:bg-[#EAF1FB]"><Menu size={18} /></button>
            <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#3E72BE]"><Bot size={20} className="text-white" /></div>
            <h1 className="text-lg font-bold leading-tight text-[#2B527F]">{isTeacher ? "AI 教研助手" : "智能辅导"}</h1>
            {isTeacher && <span className="rounded-full bg-[#3E72BE14] px-2 py-0.5 text-xs font-semibold text-[#335FA3]">教师端</span>}
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-[#EDF3FA] p-1" role="group" aria-label="辅导模式">
            {roleModes.map((m) => (
              <button
                key={m.key}
                type="button"
                aria-pressed={answerMode === m.key}
                onClick={() => onModeChange(m.key)}
                className={`cursor-pointer rounded-lg border-none px-3 py-1.5 text-sm transition-colors ${answerMode === m.key ? "bg-white font-semibold text-[#2B527F] shadow-[0_1px_2px_rgba(43,82,127,0.08)]" : "bg-transparent text-[#5B7496] hover:text-[#2B527F]"}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </header>

        <main ref={scrollRef} aria-busy={loading} className="flex-1 overflow-y-auto bg-white px-4 py-5">
          <div className="mx-auto max-w-[1000px]">
            {/* 阶段进度条（学生学习流程）：识别 → 讲解 → 举例 → 练习 → 总结；教师端不展示 */}
            {!isTeacher && (
              <ol className="mb-4 flex items-center rounded-xl bg-[#F7FAFE] px-3.5 py-2.5" aria-label="学习阶段进度">
              {STAGES.map((s, i) => (
                <React.Fragment key={s}>
                  <li className="flex flex-1">
                    <button
                      type="button"
                      onClick={() => scrollToStage(s)}
                      aria-current={i === stageIdx ? "step" : undefined}
                      className={`flex cursor-pointer items-center gap-1.5 rounded-lg text-left transition-opacity hover:opacity-100 ${i <= stageIdx ? "opacity-100" : "opacity-60"}`}
                    >
                      <span
                        className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-xs font-semibold ${i < stageIdx ? "bg-[#3E72BE] text-white" : ""}`}
                        style={{ background: i < stageIdx ? undefined : "#fff", border: `2px solid ${i === stageIdx ? "#3E72BE" : "#E1EAF6"}`, color: i <= stageIdx ? "#fff" : "#6B7E96" }}
                      >
                        {i < stageIdx ? <CheckCircle2 size={12} strokeWidth={2.5} aria-hidden="true" /> : i + 1}
                      </span>
                      <span className={`text-xs ${i === stageIdx ? "font-semibold text-[#335FA3]" : "text-[#5B7496]"}`}>{s}</span>
                    </button>
                  </li>
                  {i < STAGES.length - 1 && <li aria-hidden="true" className={`mx-1 h-0.5 flex-1 self-center rounded ${i < stageIdx ? "bg-[#3E72BE]" : "bg-[#E1EAF6]"}`} />}
                </React.Fragment>
              ))}
              </ol>
            )}
            {messages.length === 0 && !loading ? (
              <div className="flex min-h-[42vh] flex-col items-center justify-center gap-6">
                <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-[#3E72BE]"><Bot size={30} className="text-white" /></div>
                <div className="text-center">
                  <h2 className="text-2xl font-bold text-[#2B527F]">{roleWelcomeTitle}</h2>
                  <p className="mt-1 max-w-[420px] text-sm text-[#5B7496]">{roleWelcomeDesc}</p>
                </div>
                <div className="grid w-full max-w-[480px] grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {rolePresets.map((q) => (
                    <button key={q.label} onClick={() => void send(q.query, q.mode ?? answerMode)} type="button" className="cursor-pointer rounded-3xl border border-[#3E72BE26] bg-white px-4 py-2.5 text-left text-sm text-[#2B527F] shadow-[0_2px_8px_rgba(62,114,190,0.08)] transition-colors hover:border-[#3E72BE66] hover:bg-[#F7FAFE]">{q.label}</button>
                  ))}
                </div>
                <div className="flex max-w-[480px] flex-wrap justify-center gap-2">
                  {roleFooterSkills.filter((s) => s.action !== "import").map((s) => (
                    <span key={s.label} className="rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] px-3 py-1 text-xs text-[#5B7496]">{s.label}</span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4 pb-4">
                {messages.map((m) => m.role === "system" ? (
                  <div key={m.id} className="animate-msg-in flex flex-wrap items-center justify-center gap-2 self-center rounded-[10px] bg-[#3E72BE14] px-3 py-1.5 text-center text-xs text-[#5B7496]">
                    {m.errorBook ? <BookOpen size={13} className="text-[#335FA3]" /> : <Lightbulb size={13} className="text-[#335FA3]" />}{m.content}
                  </div>
                ) : (
                  <div key={m.id} id={`msg-${m.id}`} className="animate-msg-in flex items-start gap-2.5" style={{ flexDirection: m.role === "user" ? "row-reverse" : "row" }}>
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${m.role === "user" ? "bg-[#3E72BE] text-white" : "border border-[#E1EAF6] bg-white text-[#2B527F]"}`}>{m.role === "user" ? "我" : "AI"}</div>
                    <div className={`group relative flex flex-col ${m.kg ? "max-w-full" : "max-w-[78%]"}`}>
                      {/* 路由徽标：已路由到 XX Agent */}
                      {m.agent && (
                        <span className="mb-1 inline-flex items-center gap-1 self-start rounded-lg bg-[#3E72BE1a] px-2 py-0.5 text-xs text-[#335FA3]"><Zap size={11} aria-hidden="true" /> 已路由到 {AGENT_LABELS[m.agent] || m.agent}</span>
                      )}
                      {m.wbSolution && <WbSolutionCard solution={m.wbSolution} />}
                      {m.diagnosis && <DiagnosisCard data={m.diagnosis} />}
                      {m.kg && (
                        <KnowledgeGraphCard primary={m.kg.primary} primaryDescription={m.kg.primaryDescription} prerequisites={m.kg.prerequisites} related={m.kg.related} mastery={masteryMap} onExplain={(name) => void send(name)} />
                      )}
                      {m.videoRender && <VideoRenderCard info={m.videoRender} />}
                      {m.videoScript && (() => {
                        const vs = m.videoScript;
                        return (
                          <div className="mb-1.5 rounded-xl border border-[#DCE7F5] bg-[#F7FAFE] p-3">
                            <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-[#2B527F]">
                              <Video size={14} className="text-[#335FA3]" />
                              <span>{vs.title || `${m.topic || ""} 微讲解视频脚本`}</span>
                              <span className="text-xs font-normal text-[#6B7E96]">· 约 {vs.duration_seconds}s</span>
                            </div>
                            <div className="flex flex-col gap-2">
                              {vs.scenes.map((s) => (
                                <div key={s.index} className="rounded-[10px] border border-[#E1EAF6] bg-white p-2.5">
                                  <div className="mb-1 flex justify-between">
                                    <span className="text-xs font-semibold text-[#335FA3]">场景 {s.index}</span>
                                    <span className="text-xs text-[#6B7E96]">{s.duration}s</span>
                                  </div>
                                  <div className="mb-1 flex items-start gap-1 text-xs leading-[1.6] text-[#5B7496]"><Video size={12} className="mt-0.5 shrink-0" aria-hidden="true" /><span><b>画面：</b>{renderMath(s.visual, `vs${s.index}`)}</span></div>
                                  <div className="flex items-start gap-1 rounded-md bg-[#3E72BE10] px-2 py-1 text-xs leading-[1.7] text-[#2B527F]"><Volume2 size={12} className="mt-1 shrink-0" aria-hidden="true" /><span>{renderMath(s.narration, `vn${s.index}`)}</span></div>
                                  {s.key_points?.length > 0 && <div className="mt-1 flex items-start gap-1 text-xs text-[#5B7496]"><KeyRound size={12} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{s.key_points.map((k, ki) => <span key={ki}>{renderMath(k, `vk${s.index}-${ki}`)}{ki < (s.key_points?.length || 0) - 1 ? " / " : ""}</span>)}</span></div>}
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                      <div className={`rounded-2xl px-4 py-3 text-sm leading-[2] ${m.kg ? "max-w-[78%]" : ""} ${m.role === "user" ? "whitespace-pre-wrap break-words rounded-tr-sm bg-[#3E72BE] text-white" : m.error ? "rounded-tl-sm border border-[var(--color-error-border)] bg-[var(--color-error-light)] text-[var(--color-error)]" : "rounded-tl-sm border border-[#E1EAF6] bg-white text-[#2B527F] shadow-[0_2px_8px_rgba(0,0,0,0.04)]"}`}>
                        {renderContent(m.content, m.role, m.stage, m.topic)}
                        {m.streaming && <span className="tutor-cursor ml-0.5 inline-block h-3.5 w-[7px] rounded-[2px] bg-[#3E72BE] align-text-bottom" />}
                      </div>
                      <span className={`mt-1 text-xs text-[#6B7E96] ${m.role === "user" ? "text-right" : "text-left"}`}>{new Date(m.created_at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}</span>
                      {m.role === "assistant" && m.stage && <span className="mt-1 self-start rounded-lg bg-[#3E72BE1a] px-2 py-0.5 text-xs text-[#335FA3]">{m.stage}</span>}
                      {m.role === "assistant" && m.actions && (
                        <>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {roleActions.map((label) => (
                              <button key={label} type="button" onClick={() => followUp(label)} className={`${btnBase} ${label === "收录错题本" && errors.some((e) => e.topic === m.topic) ? "border-[#3E72BE] bg-[#EAF1FB] text-[#335FA3]" : ""}`}>
                                {label === "复制内容" ? <Copy size={12} /> : label === "重新生成" ? <RefreshCw size={12} /> : label === "举个例子" || label === "课堂实例" ? <Lightbulb size={12} /> : label === "再出一题" || label === "变式题" ? <Target size={12} /> : <BookOpen size={12} />} {label}
                              </button>
                            ))}
                            {answerMode === "guide" && (
                              <button type="button" onClick={() => startGuide(m.topic || m.content.slice(0, 40))} className={`${btnBase} border-[#3E72BE] font-semibold text-[#335FA3]`}><Zap size={12} />开始苏格拉底引导</button>
                            )}
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <button type="button" aria-pressed={feedbackMap[m.id] === "like"} onClick={() => handleVote(m.id, "like")} className={voteStyle(feedbackMap[m.id] === "like")}><ThumbsUp size={12} /> {feedbackMap[m.id] === "like" ? "已赞" : "赞"}</button>
                            <button type="button" aria-pressed={feedbackMap[m.id] === "dislike"} onClick={() => handleVote(m.id, "dislike")} className={voteStyle(feedbackMap[m.id] === "dislike")}><ThumbsDown size={12} /> {feedbackMap[m.id] === "dislike" ? "已踩" : "踩"}</button>
                          </div>
                        </>
                      )}
                      {m.retry && (
                        <button type="button" onClick={() => handleRetry(m)} className="mt-2 inline-flex cursor-pointer items-center gap-1 self-start rounded-lg border border-[#3E72BE66] bg-[#F7FAFE] px-3 py-1 text-xs text-[#335FA3] transition-colors hover:bg-[#EAF1FB]"><RefreshCw size={12} /> 重试</button>
                      )}
                      {m.role === "user" && (
                        <div className="mt-1.5 flex justify-end">
                          <button type="button" onClick={() => copyMsg(m)} className={voteStyle(false)}><Copy size={12} /> 复制</button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {loading && (
                  <div role="status" aria-live="polite" className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E1EAF6] bg-white text-sm font-semibold text-[#2B527F]">AI</div>
                    <div className="flex min-h-[46px] items-center rounded-2xl rounded-tl-sm border border-[#E1EAF6] bg-white px-4 py-3">
                      <DerivationLoader compact stages={[loadingLabel]} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </main>

        <footer className="sticky bottom-0 border-t border-[#E1EAF6] bg-white/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto max-w-[1000px]">
            <div className="mb-2.5 flex flex-wrap justify-center gap-2">
              {roleFooterSkills.map((s) => {
                const active = activeSkill === s.action;
                return (
                  <button
                    key={s.label}
                    type="button"
                    aria-pressed={s.action === "import" ? undefined : active}
                    onClick={() => { if (s.action === "import") { setImportOpen(true); } else setActiveSkill((prev) => (prev === s.action ? null : (s.action as SkillKey))); }}
                    className={`flex cursor-pointer items-center gap-1 rounded-[20px] border px-3 py-1 text-xs transition-colors ${active ? "border-[#3E72BE] bg-[#EAF1FB] font-semibold text-[#335FA3]" : "border-transparent bg-[#F7FAFE] text-[#5B7496] hover:bg-[#EAF1FB] hover:text-[#335FA3]"}`}
                  >
                    {s.icon} {s.label}
                  </button>
                );
              })}
            </div>
            {activeSkill === "diagnose" ? (
              <div className="rounded-2xl border border-[#3E72BE40] bg-white p-3 shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2B527F]"><Target size={14} className="text-[#335FA3]" /> 错题诊断</span>
                  <span className="text-xs text-[#6B7E96]">上传或输入你的解题过程，AI 逐步指出错在哪一步，结果自动收录错题本</span>
                  <div className="ml-auto flex items-center gap-1.5">
                    <button type="button" onClick={() => setImportOpen(true)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#3E72BE66] bg-white px-2.5 py-1 text-xs text-[#335FA3] transition-colors hover:bg-[#EAF1FB]"><BookOpen size={12} /> 从错题本导入</button>
                    <button type="button" onClick={() => setActiveSkill(null)} aria-label="关闭错题诊断" title="关闭错题诊断" className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-none bg-[#F7FAFE] text-[#6B7E96] transition-colors hover:bg-[#EAF1FB] hover:text-[#2B527F]"><X size={13} /></button>
                  </div>
                </div>
                <div className="grid gap-2.5 md:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <div className="flex min-h-[42px] items-center gap-2 rounded-xl border border-dashed border-[#A9C8E8] bg-[#F7FAFE] px-3 py-2">
                      <ImagePlus size={15} className="shrink-0 text-[#335FA3]" />
                      {diagFile ? (
                        <>
                          <span className="min-w-0 flex-1 truncate text-xs text-[#2B527F]">{diagFile.name}</span>
                          <button type="button" onClick={() => { setDiagFile(null); if (diagFileRef.current) diagFileRef.current.value = ""; }} aria-label="移除已选图片" title="移除图片" className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-[#EAF1FB] text-[#5B7496] transition-colors hover:text-[#2B527F]"><X size={11} /></button>
                        </>
                      ) : (
                        <button type="button" onClick={() => diagFileRef.current?.click()} className="flex-1 cursor-pointer border-none bg-transparent text-left text-xs text-[#5B7496] transition-colors hover:text-[#335FA3]">选择解题过程图片（可选，自动 OCR 识别）</button>
                      )}
                      <input ref={diagFileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0] ?? null; setDiagFile(f); }} />
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[#335FA3]">题目（选填）</span>
                      <input value={diagQuestion} onChange={(e) => setDiagQuestion(e.target.value)} placeholder="如：求函数 f(x)=x^2-2x 的单调区间" className="w-full box-border field px-3 py-2 text-xs" />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[#335FA3]">考点编码（选填）</span>
                      <input value={diagPointCode} onChange={(e) => setDiagPointCode(e.target.value)} placeholder="如 H-T0-001-00" className="w-full box-border field px-3 py-2 text-xs" />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-[#335FA3]">解题步骤（与图片至少填一项）</span>
                    <textarea ref={diagStepsRef} value={diagSteps} onChange={(e) => setDiagSteps(e.target.value)} rows={4} placeholder={"按行分步，例如：\n第一步：求导 f'(x)=2x-2\n第二步：令导数为 0 得 x=1\n第三步：所以单调递增区间为 (1, +∞)"} className="w-full resize-none field px-3 py-2 text-xs leading-[1.8]" />
                  </label>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void handleDiagnose()} disabled={diagRunning || loading} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border-none bg-[#3E72BE] px-4 text-sm font-medium text-white transition-colors hover:bg-[#335FA3] disabled:opacity-60">
                    {diagRunning ? <Loader2 size={14} className="animate-spin" /> : <Target size={14} />} {diagRunning ? "诊断中…" : "开始诊断"}
                  </button>
                  <span className="text-xs text-[#6B7E96]">图片与文本步骤至少填一项；诊断完成后可在下方继续追问</span>
                </div>
              </div>
            ) : (
              <>
                {/* 技能胶囊标签（激活后输入框上方出现，× 关闭回到普通对话） */}
                {activeSkill && (
                  <div className="mb-2 flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-2xl border border-[#3E72BE66] bg-[#3E72BE14] py-0.5 pl-3 pr-1.5 text-xs font-semibold text-[#2B527F]">
                      {SKILL_META[activeSkill].icon}
                      {SKILL_META[activeSkill].label}
                      <button type="button" onClick={() => setActiveSkill(null)} aria-label="关闭当前技能" title="关闭技能" className="flex h-[18px] w-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-[#3E72BE22] text-xs text-[#335FA3] transition-colors hover:bg-[#3E72BE33]"><X size={11} aria-hidden="true" /></button>
                    </span>
                    <span className="text-xs text-[#6B7E96]">技能模式已开启 · 结果将直接在对话中呈现</span>
                  </div>
                )}
                <div className="relative">
                  <div className="rounded-2xl border border-[#E1EAF6] bg-white px-2 pb-1 pt-1.5 shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                    <div className="flex items-end gap-2">
                      <button type="button" onClick={() => setUploadPanelOpen((v) => !v)} aria-label="上传图片" aria-expanded={uploadPanelOpen} title="上传图片（拍照/截图答疑）" className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-lg transition-colors ${uploadPanelOpen ? "border border-[#3E72BE] bg-[#EAF1FB] text-[#335FA3]" : "border-none bg-[#F7FAFE] text-[#5B7496] hover:bg-[#EAF1FB] hover:text-[#335FA3]"}`}>
                        <Plus size={18} />
                      </button>
                      <textarea ref={textareaRef} aria-label={isTeacher ? "输入教研需求" : "输入学习问题"} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown} onPaste={handlePaste} placeholder={activeSkill ? SKILL_META[activeSkill].placeholder : isTeacher ? "输入知识点、题目或教学需求…（支持 Ctrl+V 粘贴题目图片）" : "输入你的问题…（支持 Ctrl+V 粘贴图片）"} rows={1} className="max-h-[164px] flex-1 resize-none overflow-y-auto border-none bg-transparent px-1 py-2.5 leading-[1.6] text-[#2C3E50] outline-none" />
                      <button type="button" onClick={() => void send()} disabled={loading || !input.trim()} className="flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border-none bg-[#3E72BE] px-4 text-sm font-medium text-white transition-colors hover:bg-[#335FA3] disabled:opacity-60">
                        <Send size={14} /> 发送
                      </button>
                    </div>
                    <div className="mt-1 flex justify-end gap-1.5 pr-1.5 text-xs tracking-wide text-[#6B7E96]">
                      <span>Enter 发送</span><span className="text-[#C7D5E8]">·</span><span>Ctrl+N 新建会话</span><span className="text-[#C7D5E8]">·</span><span>Ctrl+1/2/3 切换模式</span>
                    </div>
                  </div>
                  {/* 上传面板（+ 号按钮弹出的下拉面板） */}
                  {uploadPanelOpen && (
                    <>
                      <div aria-hidden="true" onClick={() => setUploadPanelOpen(false)} className="fixed inset-0 z-[5]" />
                      <div className="absolute bottom-12 left-0 z-10 flex w-[240px] flex-col gap-1 rounded-xl border border-[#E1EAF6] bg-white p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
                        <button type="button" onClick={() => imgInputRef.current?.click()} className="flex cursor-pointer items-center gap-2.5 rounded-lg border-none bg-[#F7FAFE] px-2.5 py-2 text-left text-sm text-[#2B527F] transition-colors hover:bg-[#EAF1FB]">
                          <ImagePlus size={16} className="text-[#335FA3]" /> {isTeacher ? "上传题目图片（OCR 识别题干）" : "上传题目图片（OCR 识别后答疑）"}
                        </button>
                        <div className="px-1.5 py-1 text-xs text-[#6B7E96]">{isTeacher ? "支持 Ctrl+V 粘贴题目截图到输入框" : "也可直接 Ctrl+V 粘贴图片到输入框"}</div>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          <input ref={imgInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImgUpload(f); e.target.value = ""; }} />
        </footer>
      </div>

      {/* 实时学情悬浮卡（学生端学习状态，教师端不展示） */}
      {!isTeacher && <LearningStatusCard open={statusOpen} onToggle={setStatusOpen} durationMs={now - sessionStartRef.current} coveredKps={coveredKps} estMastery={estMastery} stage={STAGES[stageIdx]} />}

      {/* 从错题本导入错题（学生端） */}
      {!isTeacher && (
        <NotebookImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onSelect={importFromNotebook}
          accent="green"
          title={activeSkill === "diagnose" ? "从错题本导入并诊断" : "从错题本导入到智能辅导"}
          selectLabel={activeSkill === "diagnose" ? "导入并诊断" : "导入并讲解"}
        />
      )}

      {/* 苏格拉底引导弹窗（学生端） */}
      {!isTeacher && guideModal.open && (
        <ModalShell title="苏格拉底引导" onClose={() => setGuideModal((g) => ({ ...g, open: false }))}>
          <div className="mb-3 rounded-[10px] bg-[#F7FAFE] p-2">
            <div className="mb-1.5 flex justify-between text-xs text-[#5B7496]">
              <span>第 {guideModal.current + 1} / {guideModal.totalSteps} 步 · 主题「{guideModal.question.slice(0, 20)}」</span>
              <span style={{ color: guideModal.wrong >= 2 ? "#C4463E" : "#3E72BE" }}>答错 {guideModal.wrong}/3</span>
            </div>
            <div className="flex gap-1">{Array.from({ length: guideModal.totalSteps }).map((_, i) => <div key={i} className="h-[5px] flex-1 rounded" style={{ background: i < guideModal.current ? "#3E72BE" : i === guideModal.current ? "#3E72BE66" : "#E1EAF6" }} />)}</div>
          </div>
          {guideModal.feedback && (
            <div className={`mb-3 rounded-xl border px-3.5 py-2.5 text-sm leading-[1.7] ${guideModal.feedbackOk ? "border-[#BFE3D0] bg-[#E4F5EC] text-[#2E7D5B]" : "border-[#F2D0CB] bg-[#FBECEA] text-[#C4463E]"}`}>
              {renderMath(guideModal.feedback, "gf")}
            </div>
          )}
          <div className="mb-3 rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] px-3.5 py-3 text-sm leading-[1.7] text-[#2B527F]">{renderMath(guideModal.steps[guideModal.current]?.question || "请先思考一下…", "gq")}</div>
          <textarea value={guideInput} onChange={(e) => setGuideInput(e.target.value)} aria-label="写下你的思考" placeholder="写下你的思考…" className="mb-2.5 h-20 w-full resize-none field px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setGuideModal((g) => ({ ...g, open: false }))} className="cursor-pointer rounded-xl border border-[#E1EAF6] bg-white px-3.5 py-1.5 text-sm text-[#5B7496] transition-colors hover:bg-[#F7FAFE]">放弃引导</button>
            <button type="button" onClick={() => void submitGuide()} disabled={!guideInput.trim() || guideModal.loading} className="flex cursor-pointer items-center gap-1.5 rounded-xl border-none bg-[#3E72BE] px-3.5 py-1.5 text-sm text-white transition-colors hover:bg-[#335FA3] disabled:opacity-60">
              {guideModal.loading && <Loader2 size={13} className="animate-spin" />} 提交回答
            </button>
          </div>
        </ModalShell>
      )}

      {/* 轻量 toast */}
      {toastMsg && (
        <div role="status" aria-live="polite" className="fixed bottom-8 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-[#2B527F] px-4 py-2 text-xs text-white shadow-lg">{toastMsg}</div>
      )}
    </div>
  );
}
