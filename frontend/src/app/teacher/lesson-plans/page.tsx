"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, FileText } from "lucide-react";

import * as lessonPlanApi from "@/lib/api/lessonPlan";
import type { LessonPlan, LessonPlanTemplate } from "@/lib/api/lessonPlan";
import * as classroomApi from "@/lib/api/classroom";
import type { SchoolClass } from "@/lib/api/classroom";

const LESSON_TYPES = ["新授课", "习题课", "试卷讲评课", "高三复习课"] as const;

const STEPS = ["hours", "knowledge", "class", "template"] as const;
type StepKey = (typeof STEPS)[number];

interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  step?: StepKey;
  text: string;
}

interface Answers {
  class_hours: number | null;
  knowledge_points: string[];
  class_level_description: string;
  class_id: string;
  template_id: string;
  template_name: string;
}

const EMPTY_ANSWERS: Answers = {
  class_hours: null,
  knowledge_points: [],
  class_level_description: "",
  class_id: "",
  template_id: "",
  template_name: "",
};

const CLASS_LEVEL_PRESETS = ["基础班", "平行班", "提高班", "尖子班"];

let _msgId = 0;
const uid = () => `m${++_msgId}`;

function stepLabel(key: StepKey): string {
  switch (key) {
    case "hours":
      return "课时数";
    case "knowledge":
      return "知识点";
    case "class":
      return "班级层次";
    case "template":
      return "模板";
  }
}

function stepQuestion(idx: number): string {
  switch (STEPS[idx]) {
    case "hours":
      return "这节课计划用几课时讲完？可以点下面的数字，也可以自己输入（1-40）。";
    case "knowledge":
      return "本节课重点讲哪些知识点？下面已围绕授课课题推荐相关选项，也可自己添加（回车添加），不指定可直接下一步。";
    case "class":
      return "授课班级是什么层次？简单描述一下班级情况，我会据此调整难度与例题。也可以关联一个真实班级注入学情。";
    case "template":
      return "选择一个教案模板作为生成依据（不同模板会按其章节结构生成不同教案），或上传学校模板，也可以跳过使用默认结构。";
    default:
      return "";
  }
}

/* ----------------------------- 纯展示小组件 ----------------------------- */

function AssistantAvatar({ size = 30 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full bg-[#3E72BE] text-white"
      aria-hidden
    >
      <svg
        width={size * 0.55}
        height={size * 0.55}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    </div>
  );
}

function CheckIcon() {
  return (
    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#3E72BE] text-white">
      <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    </span>
  );
}

function PencilIcon() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

const RING_LABELS: Record<StepKey, string> = {
  hours: "课时",
  knowledge: "知识点",
  class: "班级层次",
  template: "教案模板",
};

/** 信息采集进度圆环：中心显示 x/4 与百分比，完成时转绿并显示「已完成」对勾，悬停列出四项状态 */
function ProgressRing({ current, total, done }: { current: number; total: number; done: boolean }) {
  const stroke = 3.5;
  const r = 19;
  const c = 2 * Math.PI * r;
  const percent = Math.min(100, Math.max(0, Math.round((current / total) * 100)));
  const offset = c * (1 - percent / 100);
  const color = done ? "#2E7D5B" : "#3E72BE";
  return (
    <div className="group relative flex shrink-0 flex-col items-center">
      <div className="relative h-12 w-12 sm:h-14 sm:w-14">
        <svg width="100%" height="100%" viewBox="0 0 44 44" className="-rotate-90">
          <circle cx="22" cy="22" r={r} fill="none" stroke="#E1EAF6" strokeWidth={stroke} />
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            style={{ transition: "stroke-dashoffset 0.5s ease, stroke 0.3s ease" }}
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-xs font-semibold tabular-nums text-[#2B527F] sm:text-xs">
            {current}/{total}
          </span>
          <span className={`mt-0.5 text-xs font-semibold tabular-nums ${done ? "text-[#2E7D5B]" : "text-[#3E72BE]"}`}>
            {percent}%
          </span>
        </div>
      </div>
      {done ? (
        <span className="mt-1 inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-[#2E7D5B]">
          <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          已完成
        </span>
      ) : (
        <span className="mt-1 whitespace-nowrap text-xs text-[#5B7496]">
          信息采集完成度
        </span>
      )}
      {/* 悬停浮层：四项状态 */}
      <div className="pointer-events-none absolute right-0 top-full z-30 mt-2 w-44 rounded-xl bg-white/95 p-2.5 opacity-0 shadow-[0_8px_24px_rgba(43,82,127,0.14)] backdrop-blur transition-opacity duration-150 group-hover:opacity-100">
        <ul className="space-y-1.5">
          {STEPS.map((k, i) => {
            const ok = done || i < current;
            return (
              <li key={k} className="flex items-center gap-1.5 text-xs">
                {ok ? (
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#2E7D5B] text-white">
                    <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                ) : (
                  <span className="ml-[4px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#D7E5F7]" />
                )}
                <span className={ok ? "text-[#2B527F]" : "text-[#6B7E96]"}>{RING_LABELS[k]}</span>
                <span className={`ml-auto ${ok ? "font-medium text-[#2E7D5B]" : "text-[#8AA0BC]"}`}>
                  {ok ? "已完成" : "待确认"}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** 已回答步骤的紧凑确认条：标签 + 值 + 铅笔修改 */
function AnswerCard({
  idx,
  answers,
  selectedClass,
  onEdit,
}: {
  idx: number;
  answers: Answers;
  selectedClass: SchoolClass | null;
  onEdit: () => void;
}) {
  const step = STEPS[idx];
  let valueText = "";
  if (step === "hours") {
    valueText = answers.class_hours ? `${answers.class_hours} 课时` : "未设置";
  } else if (step === "knowledge") {
    valueText = answers.knowledge_points.length > 0 ? answers.knowledge_points.join("、") : "未指定知识点";
  } else if (step === "class") {
    const parts = [
      answers.class_level_description,
      selectedClass ? `关联班级：${selectedClass.name}` : "",
    ].filter(Boolean);
    valueText = parts.length > 0 ? parts.join("；") : "未指定";
  } else if (step === "template") {
    valueText = answers.template_name || "默认结构（未选模板）";
  }
  return (
    <div className="ml-[36px] flex w-fit max-w-[calc(100%-36px)] flex-wrap items-center gap-1.5 rounded-full bg-[#EAF1FB] px-2.5 py-1 text-xs shadow-[0_1px_6px_rgba(43,82,127,0.06)]">
      <CheckIcon />
      <span className="shrink-0 font-medium text-[#335FA3]">{stepLabel(step)}</span>
      <span className="min-w-0 max-w-full truncate text-[#2B527F]" title={valueText}>
        {valueText}
      </span>
      <button
        type="button"
        onClick={onEdit}
        title={`修改${stepLabel(step)}`}
        aria-label={`修改${stepLabel(step)}`}
        className="ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#3E72BE] transition hover:bg-white/80 hover:text-[#2B527F]"
      >
        <PencilIcon />
      </button>
    </div>
  );
}

/** 汇总摘要卡的一行 */
function SummaryRow({
  label,
  value,
  onEdit,
  editLabel = "修改",
}: {
  label: string;
  value: React.ReactNode;
  onEdit?: () => void;
  editLabel?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#EDF3FA] py-2 last:border-b-0">
      <dt className="shrink-0 text-xs text-[#5B7496]">{label}</dt>
      <dd className="flex min-w-0 items-center justify-end gap-2 text-right">
        <span className="truncate text-sm text-[#2B527F]">{value}</span>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium text-[#3E72BE] transition hover:bg-[#EAF1FB]"
          >
            {editLabel}
          </button>
        )}
      </dd>
    </div>
  );
}

/* -------------------------------- 页面 -------------------------------- */

export default function TeacherLessonPlansPage() {
  // 基础信息（始终可编辑）
  const [topic, setTopic] = useState("函数单调性");
  const [lessonType, setLessonType] = useState<(typeof LESSON_TYPES)[number]>("新授课");
  // 围绕授课课题动态推荐知识点
  const [knowledgeOptions, setKnowledgeOptions] = useState<string[]>([]);

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [templates, setTemplates] = useState<LessonPlanTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);

  // 对话状态
  const [stepIndex, setStepIndex] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [answers, setAnswers] = useState<Answers>(EMPTY_ANSWERS);

  // 各步骤的草稿输入
  const [hoursDraft, setHoursDraft] = useState("");
  const [kpSelected, setKpSelected] = useState<string[]>([]);
  const [kpDraft, setKpDraft] = useState("");
  const [classLevelDraft, setClassLevelDraft] = useState("");
  const [classIdDraft, setClassIdDraft] = useState("");

  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // 结果
  const [plans, setPlans] = useState<LessonPlan[]>([]);
  const [selected, setSelected] = useState<LessonPlan | null>(null);
  const [exporting, setExporting] = useState(false);
  const [view, setView] = useState<"doc" | "md">("doc");
  const [planSearch, setPlanSearch] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const chatRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const loadPlans = useCallback(async () => {
    try {
      const res = await lessonPlanApi.listLessonPlans(20);
      setPlans(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载教案失败");
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    setTemplatesLoading(true);
    try {
      const items = await lessonPlanApi.listLessonPlanTemplates();
      setTemplates(items);
    } catch {
      setTemplates([]);
    } finally {
      setTemplatesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
    classroomApi
      .listClasses()
      .then((rows) => setClasses(rows))
      .catch(() => setClasses([]));
    void loadTemplates();
    // 初始对话
    setMessages([
      {
        id: uid(),
        role: "assistant",
        text: "你好，我来帮你生成教案。我会依次确认几个关键信息，每步都可以返回修改，全部确认后再点「确认生成」。",
      },
      { id: uid(), role: "assistant", step: "hours", text: stepQuestion(0) },
    ]);
  }, [loadPlans, loadTemplates]);

  // 授课课题变化时，按课题重新获取相关知识点可选项
  useEffect(() => {
    const q = topic.trim();
    if (!q) {
      setKnowledgeOptions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void lessonPlanApi
        .listKnowledgeOptions(q)
        .then((res) => {
          if (active) setKnowledgeOptions(res.options.map((o) => o.name));
        })
        .catch(() => {
          if (active) setKnowledgeOptions([]);
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [topic]);

  // 新消息时滚动到底部
  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, stepIndex]);

  const pushMsg = useCallback(
    (role: ChatMessage["role"], text: string, step?: StepKey) => {
      setMessages((m) => [...m, { id: uid(), role, step, text }]);
    },
    [],
  );

  const askStep = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= STEPS.length) return;
      pushMsg("assistant", stepQuestion(idx), STEPS[idx]);
    },
    [pushMsg],
  );

  const resetDraftsFrom = useCallback((idx: number) => {
    for (let i = idx; i < STEPS.length; i++) {
      if (STEPS[i] === "hours") setHoursDraft("");
      if (STEPS[i] === "knowledge") {
        setKpSelected([]);
        setKpDraft("");
      }
      if (STEPS[i] === "class") {
        setClassLevelDraft("");
        setClassIdDraft("");
      }
    }
  }, []);

  // 提交某一步的答案：回显用户消息 + 助手确认，写入 answers，进入下一步
  const commitStep = useCallback(
    (idx: number, userText: string, confirmText: string, patch: Partial<Answers>) => {
      const step = STEPS[idx];
      pushMsg("user", userText, step);
      pushMsg("assistant", confirmText, step);
      setAnswers((a) => ({ ...a, ...patch }));
      const next = idx + 1;
      setStepIndex(next);
      if (next < STEPS.length) askStep(next);
    },
    [pushMsg, askStep],
  );

  // 返回修改某一步：截断该步及之后的消息与答案，重新提问
  const editStep = useCallback(
    (idx: number) => {
      const step = STEPS[idx];
      setMessages((m) => {
        const cut = m.findIndex((msg) => msg.step === step);
        return cut >= 0 ? m.slice(0, cut) : m;
      });
      setAnswers((a) => {
        const cleared: Answers = { ...a };
        for (let i = idx; i < STEPS.length; i++) {
          switch (STEPS[i]) {
            case "hours":
              cleared.class_hours = null;
              break;
            case "knowledge":
              cleared.knowledge_points = [];
              break;
            case "class":
              cleared.class_level_description = "";
              cleared.class_id = "";
              break;
            case "template":
              cleared.template_id = "";
              cleared.template_name = "";
              break;
          }
        }
        return cleared;
      });
      resetDraftsFrom(idx);
      setStepIndex(idx);
      askStep(idx);
    },
    [askStep, resetDraftsFrom],
  );

  // —— 步骤 ① 课时 ——
  function pickHours(n: number) {
    if (stepIndex !== 0) return;
    commitStep(0, `${n} 课时`, `好的，按 ${n} 课时来设计教学环节。`, { class_hours: n });
  }
  function confirmHours() {
    const n = Number(hoursDraft);
    if (!Number.isFinite(n) || n < 1 || n > 40) {
      setError("课时数需为 1-40 之间的整数");
      return;
    }
    setError("");
    pickHours(Math.floor(n));
  }

  // —— 步骤 ② 知识点 ——
  function toggleKp(name: string) {
    setKpSelected((cur) =>
      cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name],
    );
  }
  function addKp() {
    const v = kpDraft.trim();
    if (!v) return;
    setKpSelected((cur) => (cur.includes(v) ? cur : [...cur, v]));
    setKpDraft("");
  }
  function confirmKnowledge() {
    if (stepIndex !== 1) return;
    const list = [...kpSelected];
    const userText = list.length ? list.join("、") : "暂不指定知识点";
    commitStep(
      1,
      userText,
      list.length
        ? `已记录知识点：${list.join("、")}。`
        : "好的，不指定具体知识点，将围绕课题展开。",
      { knowledge_points: list },
    );
  }

  // —— 步骤 ③ 班级层次 ——
  function pickClassLevel(label: string) {
    setClassLevelDraft(label);
  }
  function confirmClass() {
    if (stepIndex !== 2) return;
    const desc = classLevelDraft.trim();
    const cls = classes.find((c) => c.id === classIdDraft);
    const parts: string[] = [];
    if (desc) parts.push(desc);
    if (cls) parts.push(`关联班级：${cls.name}（注入学情）`);
    const userText = parts.length ? parts.join("；") : "跳过班级层次描述";
    commitStep(
      2,
      userText,
      desc
        ? `已记录班级情况：${desc}${cls ? `，并关联 ${cls.name} 学情。` : "。"}`
        : cls
          ? `好的，已关联 ${cls.name} 学情，不额外描述层次。`
          : "好的，不指定班级层次。",
      { class_level_description: desc, class_id: classIdDraft },
    );
  }

  // —— 步骤 ④ 模板 ——
  function pickTemplate(t: LessonPlanTemplate) {
    if (stepIndex !== 3) return;
    commitStep(
      3,
      `选用模板：${t.name}`,
      `已选用「${t.name}」作为教案结构模板。`,
      { template_id: t.id, template_name: t.name },
    );
  }
  function skipTemplate() {
    if (stepIndex !== 3) return;
    commitStep(3, "跳过，使用默认结构", "好的，使用默认教案结构。", {
      template_id: "",
      template_name: "",
    });
  }
  async function handleUploadTemplate(file: File) {
    setError("");
    setUploading(true);
    try {
      const created = await lessonPlanApi.uploadLessonPlanTemplate(file);
      await loadTemplates();
      // 刷新后定位并自动选中刚上传的模板
      setTemplates((cur) => {
        const found = cur.find((t) => t.id === created.id) ?? created;
        if (stepIndex === 3) {
          commitStep(
            3,
            `上传并选用模板：${found.name}`,
            `已上传并选用「${found.name}」，解析到 ${found.chapters.length} 个章节。`,
            { template_id: found.id, template_name: found.name },
          );
        }
        return cur;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "模板上传失败");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // —— 汇总确认生成 ——
  const done = stepIndex >= STEPS.length;

  async function handleGenerate() {
    if (!topic.trim()) {
      setError("请先填写授课课题");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const plan = await lessonPlanApi.generateLessonPlan({
        topic: topic.trim(),
        lesson_type: lessonType,
        class_id: answers.class_id || undefined,
        class_hours: answers.class_hours ?? undefined,
        knowledge_points:
          answers.knowledge_points.length > 0 ? answers.knowledge_points : undefined,
        class_level_description: answers.class_level_description || undefined,
        template_id: answers.template_id || undefined,
      });
      setSelected(plan);
      await loadPlans();
    } catch (e) {
      setError(e instanceof Error ? e.message : "教案生成失败");
    } finally {
      setLoading(false);
    }
  }

  function restartConversation() {
    setAnswers(EMPTY_ANSWERS);
    resetDraftsFrom(0);
    setStepIndex(0);
    setMessages([
      {
        id: uid(),
        role: "assistant",
        text: "我们重新来一遍。请依次确认以下信息。",
      },
      { id: uid(), role: "assistant", step: "hours", text: stepQuestion(0) },
    ]);
  }

  async function handleExport() {
    if (!selected) return;
    setExporting(true);
    setError("");
    try {
      await lessonPlanApi.exportLessonPlan(selected);
    } catch (e) {
      setError(e instanceof Error ? e.message : "教案导出失败");
    } finally {
      setExporting(false);
    }
  }

  function handlePrint() {
    if (!selected) return;
    // 打印始终输出 A4 文档版，先切到文档视图再触发打印
    setView("doc");
    setTimeout(() => window.print(), 60);
  }

  const filteredPlans = useMemo(() => {
    const q = planSearch.trim().toLowerCase();
    if (!q) return plans;
    return plans.filter((p) => {
      const c = (p.content ?? {}) as Record<string, unknown>;
      const tpl = (c.template ?? null) as { name?: string | null } | null;
      const hay = [
        p.topic,
        p.lesson_type,
        p.title,
        asStr(c.class_level_description),
        asStr(tpl?.name),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [plans, planSearch]);

  async function handleDeletePlan(id: string) {
    const plan = plans.find((p) => p.id === id);
    const label = plan ? `${plan.topic}（${plan.lesson_type}）` : "该教案";
    if (!window.confirm(`确定删除「${label}」吗？删除后不可恢复。`)) return;
    setDeletingId(id);
    setError("");
    try {
      await lessonPlanApi.deleteLessonPlan(id);
      setPlans((prev) => prev.filter((p) => p.id !== id));
      if (selected?.id === id) setSelected(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除教案失败");
    } finally {
      setDeletingId(null);
    }
  }

  const classContext = selected
    ? ((selected.content.class_context ?? null) as
        | { class_name?: string | null; has_data?: boolean }
        | null)
    : null;

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === answers.class_id) ?? null,
    [classes, answers.class_id],
  );

  const scrollToTop = () =>
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });

  const chipClass = (active: boolean) =>
    `rounded-full px-3 py-1 text-xs transition ${
      active
        ? "bg-[#DCE8F8] font-medium text-[#2B527F] shadow-[0_1px_5px_rgba(43,82,127,0.08)]"
        : "bg-white/90 text-[#2C3E50] shadow-[0_1px_4px_rgba(43,82,127,0.06)] hover:bg-[#EAF1FB]"
    }`;

  const fieldClass =
    "min-w-0 rounded-xl bg-white/95 px-3 py-2 text-sm outline-none ring-1 ring-[#E1EAF6] transition focus:ring-2 focus:ring-[#3E72BE]/40";
  const primaryBtnClass =
    "rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#335FA3] active:scale-[0.98]";
  const softBtnClass =
    "rounded-xl bg-white/90 px-4 py-2 text-sm text-[#2C3E50] shadow-[0_1px_4px_rgba(43,82,127,0.06)] transition hover:bg-[#EAF1FB]";

  // 当前步的快捷输入区（紧跟在助手提问气泡之后，嵌在聊天流内）
  const renderStepInput = () => {
    if (done) return null;
    const idx = stepIndex;
    const step = STEPS[idx];

    const wrapper = (children: React.ReactNode) => (
      <div className="ml-[36px] w-[calc(100%-36px)] min-w-0 rounded-2xl rounded-tl-sm bg-white/90 p-3.5 shadow-[0_2px_10px_rgba(43,82,127,0.06)]">
        {children}
      </div>
    );

    if (step === "hours") {
      return wrapper(
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => pickHours(n)}
                className={chipClass(answers.class_hours === n)}
              >
                {n} 课时
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={40}
              className={`w-32 ${fieldClass}`}
              placeholder="自定义课时"
              value={hoursDraft}
              onChange={(e) => setHoursDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  confirmHours();
                }
              }}
            />
            <button
              type="button"
              onClick={confirmHours}
              className={primaryBtnClass}
            >
              确认
            </button>
          </div>
        </div>,
      );
    }

    if (step === "knowledge") {
      return wrapper(
        <div className="space-y-3">
          <p className="text-xs text-[#5B7496]">
            {topic.trim()
              ? `以下可选项围绕授课课题「${topic.trim()}」推荐，可在下方自定义补充`
              : "请先在上方填写授课课题，系统将据此推荐相关知识点"}
          </p>
          <div className="flex flex-wrap gap-2">
            {Array.from(new Set([...knowledgeOptions, ...kpSelected])).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => toggleKp(k)}
                className={chipClass(kpSelected.includes(k))}
              >
                {kpSelected.includes(k) && <Check size={12} className="mr-1 inline" aria-hidden="true" />}
                {k}
              </button>
            ))}
          </div>
          {kpSelected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {kpSelected.map((k) => (
                <span
                  key={k}
                  className="inline-flex items-center gap-1 rounded-full bg-[#EAF1FB] px-2.5 py-0.5 text-xs text-[#2B527F]"
                >
                  {k}
                  <button
                    type="button"
                    onClick={() => toggleKp(k)}
                    className="text-[#5B7496] hover:text-[#C4463E]"
                    aria-label={`移除 ${k}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              className={`flex-1 ${fieldClass}`}
              placeholder="输入自定义知识点，回车添加"
              value={kpDraft}
              onChange={(e) => setKpDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addKp();
                }
              }}
            />
            <button
              type="button"
              onClick={addKp}
              className={softBtnClass}
            >
              添加
            </button>
          </div>
          <div className="flex items-center justify-between">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => editStep(stepIndex - 1)}
                className="text-xs text-[#5B7496] underline-offset-2 hover:text-[#2C3E50] hover:underline"
              >
                ← 上一步
              </button>
            )}
            <button
              type="button"
              onClick={confirmKnowledge}
              className={`ml-auto ${primaryBtnClass}`}
            >
              下一步
            </button>
          </div>
        </div>,
      );
    }

    if (step === "class") {
      return wrapper(
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {CLASS_LEVEL_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => pickClassLevel(c)}
                className={chipClass(classLevelDraft === c)}
              >
                {c}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            className={`w-full resize-none ${fieldClass}`}
            placeholder="描述班级情况，如：基础较弱、计算需多练、思维活跃等（可选）"
            value={classLevelDraft}
            onChange={(e) => setClassLevelDraft(e.target.value)}
          />
          <div>
            <span className="mb-1 block text-xs text-[#5B7496]">
              关联真实班级（可选，注入学情）
            </span>
            <select
              className={`w-full ${fieldClass}`}
              value={classIdDraft}
              onChange={(e) => setClassIdDraft(e.target.value)}
            >
              <option value="">不关联班级</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => editStep(stepIndex - 1)}
                className="text-xs text-[#5B7496] underline-offset-2 hover:text-[#2C3E50] hover:underline"
              >
                ← 上一步
              </button>
            )}
            <button
              type="button"
              onClick={confirmClass}
              className={`ml-auto ${primaryBtnClass}`}
            >
              下一步
            </button>
          </div>
        </div>,
      );
    }

    // template
    return wrapper(
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="rounded-xl bg-[#DCE8F8] px-4 py-2 text-sm font-medium text-[#2B527F] shadow-[0_1px_5px_rgba(43,82,127,0.08)] transition hover:bg-[#CFE0F5] disabled:opacity-60"
          >
            {uploading ? "上传中…" : "上传学校模板"}
          </button>
          <span className="text-xs text-[#5B7496]">支持 .docx / .md / .txt</span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,.md,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUploadTemplate(f);
            }}
          />
          <button
            type="button"
            onClick={skipTemplate}
            className={softBtnClass}
          >
            跳过，使用默认结构
          </button>
        </div>
        {templatesLoading ? (
          <p className="text-sm text-[#5B7496]">加载模板库…</p>
        ) : (
          <div className="grid max-h-64 gap-2 overflow-auto pr-1 sm:grid-cols-2">
            {templates.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => pickTemplate(t)}
                className={`rounded-xl p-3 text-left transition ${
                  answers.template_id === t.id
                    ? "bg-[#EAF1FB] shadow-[0_1px_6px_rgba(43,82,127,0.1)]"
                    : "bg-white/90 shadow-[0_1px_4px_rgba(43,82,127,0.06)] hover:bg-[#F2F7FD]"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium text-[#2B527F]">{t.name}</span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                      t.is_builtin
                        ? "bg-[#EDF3FA] text-[#5B7496]"
                        : "bg-[#FBF3DF] text-[#A66A12]"
                    }`}
                  >
                    {t.is_builtin ? "内置" : "上传"}
                  </span>
                </div>
                {t.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-[#5B7496]">{t.description}</p>
                )}
                <p className="mt-1 text-xs text-[#5B7496]">
                  {t.chapters.length > 0
                    ? `${t.chapters.length} 章：${t.chapters
                        .slice(0, 3)
                        .map((c) => c.title)
                        .join(" / ")}${t.chapters.length > 3 ? "…" : ""}`
                    : "无章节信息"}
                </p>
              </button>
            ))}
          </div>
        )}
        {stepIndex > 0 && (
          <div className="flex justify-start">
            <button
              type="button"
              onClick={() => editStep(stepIndex - 1)}
              className="text-xs text-[#5B7496] underline-offset-2 hover:text-[#2C3E50] hover:underline"
            >
              ← 上一步
            </button>
          </div>
        )}
      </div>,
    );
  };

  // 每条用户回答消息后，插入该步的确认小卡片
  const renderStream = () => {
    const nodes: React.ReactNode[] = [];
    messages.forEach((m, i) => {
      nodes.push(
        <div
          key={m.id}
          className={`flex gap-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}
        >
          {m.role === "assistant" && <AssistantAvatar size={28} />}
          <div
            className={`max-w-[70%] min-w-0 break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-[0_1px_6px_rgba(43,82,127,0.06)] ${
              m.role === "user"
                ? "rounded-tr-sm bg-[#3E72BE] text-white"
                : "rounded-tl-sm bg-white/95 text-[#2B527F]"
            }`}
          >
            {m.text}
          </div>
        </div>,
      );
      // 用户回答后插入确认卡
      if (m.role === "user" && m.step) {
        const idx = STEPS.indexOf(m.step);
        if (idx >= 0) {
          nodes.push(
            <AnswerCard
              key={`card-${m.id}`}
              idx={idx}
              answers={answers}
              selectedClass={selectedClass}
              onEdit={() => editStep(idx)}
            />,
          );
        }
      }
    });
    return nodes;
  };

  return (
    <div className="lesson-plans-page min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <style>{PREVIEW_CSS}</style>
      <style>{MOBILE_SHELL_CSS}</style>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-[#2B527F]">教案生成</h1>
        <p className="mt-1 text-sm text-[#5B7496]">
          通过对话依次确认课时、知识点、班级层次与模板，汇总后一键生成结构化教案。
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FBECEA] px-4 py-3 text-sm text-[#C4463E]">
          {error}
        </p>
      )}

      {/* 基础信息：始终可编辑 */}
      <div
        ref={topRef}
        className="min-w-0 rounded-2xl bg-[#F2F7FD] p-4 shadow-[0_2px_12px_rgba(43,82,127,0.05)] sm:p-5"
      >
        <div className="space-y-2.5">
          <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
            <label className="min-w-0">
              <span className="mb-1 block text-xs font-medium text-[#2C3E50]">授课课题</span>
              <input
                required
                className={`w-full ${fieldClass}`}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
            </label>
            <label className="min-w-0">
              <span className="mb-1 block text-xs font-medium text-[#2C3E50]">课型</span>
              <select
                className={`w-full ${fieldClass}`}
                value={lessonType}
                onChange={(e) =>
                  setLessonType(e.target.value as (typeof LESSON_TYPES)[number])
                }
              >
                {LESSON_TYPES.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>

      {/* 对话式确认面板：居中限宽 860px */}
      <div className="mx-auto flex w-full max-w-[860px] min-w-0 flex-col overflow-hidden rounded-2xl bg-[#F2F7FD] shadow-[0_4px_20px_rgba(43,82,127,0.06)]">
        {/* 顶部：头像 + 标题 + 进度条 */}
        <div className="shrink-0 bg-[#EDF3FA]/80 px-4 py-3 shadow-[0_1px_0_rgba(43,82,127,0.06)] sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <AssistantAvatar size={38} />
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-[#2B527F]">教案生成助手</h2>
                <p className="truncate text-xs text-[#5B7496]">
                  引导式确认 · {done ? "已完成全部信息确认" : `第 ${stepIndex + 1} / ${STEPS.length} 步`}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <ProgressRing current={Math.min(stepIndex, STEPS.length)} total={STEPS.length} done={done} />
              <button
                type="button"
                onClick={restartConversation}
                className="shrink-0 rounded-lg bg-white/85 px-3 py-1.5 text-xs text-[#2C3E50] shadow-[0_1px_4px_rgba(43,82,127,0.06)] transition hover:bg-white hover:text-[#2B527F]"
              >
                重新对话
              </button>
            </div>
          </div>
        </div>

        {/* 聊天流：底部留白，避免固定操作栏遮住汇总卡最后一行 */}
        <div
          ref={chatRef}
          className="flex-1 overflow-y-auto overflow-x-hidden bg-[#F7FAFE] px-4 pb-10 pt-4 sm:px-6"
          style={{ maxHeight: "56vh", minHeight: "320px" }}
        >
          <div className="mx-auto w-full max-w-[780px] space-y-3">
            {renderStream()}
            {!done && renderStepInput()}

            {done && (
              <div className="ml-[36px] w-[calc(100%-36px)] min-w-0 rounded-2xl bg-white/95 p-4 shadow-[0_2px_12px_rgba(43,82,127,0.07)]">
                <div className="mb-1 flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#3E72BE] text-white">
                    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  <h3 className="text-sm font-semibold text-[#2B527F]">信息汇总 · 请确认</h3>
                </div>
                <p className="mb-2 text-xs text-[#5B7496]">
                  核对无误后点底部「确认生成」，任意一项都可单独修改。
                </p>
                <dl>
                  <SummaryRow
                    label="授课课题"
                    value={topic || "（未填）"}
                    onEdit={scrollToTop}

                  />
                  <SummaryRow
                    label="课型"
                    value={lessonType}
                    onEdit={scrollToTop}

                  />
                  <SummaryRow
                    label="课时数"
                    value={answers.class_hours ? `${answers.class_hours} 课时` : "未设置"}
                    onEdit={() => editStep(0)}
                  />
                  <SummaryRow
                    label="知识点"
                    value={
                      answers.knowledge_points.length > 0
                        ? answers.knowledge_points.join("、")
                        : "未指定"
                    }
                    onEdit={() => editStep(1)}
                  />
                  <SummaryRow
                    label="班级层次与描述"
                    value={answers.class_level_description || "未描述"}
                    onEdit={() => editStep(2)}
                  />
                  <SummaryRow
                    label="关联班级"
                    value={selectedClass ? selectedClass.name : "未关联"}
                    onEdit={() => editStep(2)}
                  />
                  <SummaryRow
                    label="教案模板"
                    value={answers.template_name || "默认结构"}
                    onEdit={() => editStep(3)}
                  />
                </dl>
              </div>
            )}
          </div>
        </div>

        {/* 底部固定操作栏：仅四步完成后显示确认生成 */}
        {done && (
          <div className="sticky bottom-0 shrink-0 bg-[#EDF3FA]/95 px-4 py-3 shadow-[0_-2px_10px_rgba(43,82,127,0.06)] backdrop-blur sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#5B7496]">
                共 {STEPS.length} 步已确认 · 点击后才会调用生成接口
              </span>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={loading}
                className="shrink-0 rounded-xl bg-[#3E72BE] px-6 py-2.5 text-sm font-semibold text-white shadow-[0_2px_10px_rgba(62,114,190,0.28)] transition hover:bg-[#335FA3] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? "生成中…" : "确认生成"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 历史 + 预览/导出 */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-3">
        <section className="min-w-0 rounded-2xl bg-[#F2F7FD] p-5 shadow-[0_2px_12px_rgba(43,82,127,0.05)]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="type-section text-[#2B527F]">历史教案</h2>
            <span className="text-xs text-[#5B7496]">{filteredPlans.length} 份</span>
          </div>
          <input
            className={`mb-3 w-full ${fieldClass}`}
            placeholder="搜索课题 / 班级层次 / 模板…"
            value={planSearch}
            onChange={(e) => setPlanSearch(e.target.value)}
          />
          {filteredPlans.length === 0 ? (
            <p className="text-sm text-[#5B7496]">
              {plans.length === 0 ? "暂无教案。" : "未找到匹配的教案。"}
            </p>
          ) : (
            <ul className="space-y-2">
              {filteredPlans.map((plan) => {
                const c = (plan.content ?? {}) as Record<string, unknown>;
                const tpl = (c.template ?? null) as { name?: string | null } | null;
                const hours = asStr(c.class_hours);
                const level = asStr(c.class_level_description);
                const isActive = selected?.id === plan.id;
                const isDeleting = deletingId === plan.id;
                return (
                  <li
                    key={plan.id}
                    className={`rounded-xl px-3 py-2 shadow-[0_1px_4px_rgba(43,82,127,0.05)] transition ${
                      isActive ? "bg-[#EAF1FB]" : "bg-white/85 hover:bg-[#F2F7FD]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelected(plan)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium text-[#2B527F]">
                            {plan.topic}
                          </span>
                          <span className="shrink-0 text-xs text-[#5B7496]">
                            {plan.lesson_type}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5B7496]">
                          <span>{formatDateTime(plan.created_at)}</span>
                          {hours && <span>· {hours} 课时</span>}
                          {level && <span>· {level}</span>}
                          {tpl?.name && <span>· {tpl.name}</span>}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePlan(plan.id)}
                        disabled={isDeleting}
                        title="删除教案"
                        className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-[#C4463E] transition hover:bg-[#FBECEA] disabled:opacity-50"
                      >
                        {isDeleting ? "…" : "删除"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="no-print min-w-0 rounded-2xl bg-[#F2F7FD] p-5 shadow-[0_2px_12px_rgba(43,82,127,0.05)] lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="type-section text-[#2B527F]">教案预览</h2>
              {selected && (
                <div className="flex rounded-xl bg-[#EDF3FA] p-1">
                  {(["doc", "md"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setView(v)}
                      className={`rounded-lg px-3 py-1 text-xs transition-colors ${
                        view === v
                          ? "bg-white font-semibold text-[#2B527F] shadow-[var(--shadow-card)]"
                          : "text-[#5B7496] hover:text-[#2B527F]"
                      }`}
                    >
                      {v === "doc" ? "教案文档版" : "Markdown 版"}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {selected && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="rounded-xl bg-white/90 px-4 py-1.5 text-sm text-[#2C3E50] shadow-[0_1px_4px_rgba(43,82,127,0.06)] transition hover:bg-[#EAF1FB]"
                >
                  打印 / 导出 PDF
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExport()}
                  className="rounded-xl bg-white/90 px-4 py-1.5 text-sm text-[#2C3E50] shadow-[0_1px_4px_rgba(43,82,127,0.06)] transition hover:bg-[#EAF1FB] disabled:opacity-60"
                >
                  {exporting ? "导出中…" : "导出 Markdown"}
                </button>
              </div>
            )}
          </div>
          {selected ? (
            view === "doc" ? (
              <div className="overflow-auto">
                {classContext && (
                  <p className="mb-3">
                    <span className="inline-flex items-center rounded-full bg-[#EAF1FB] px-3 py-1 text-xs font-medium text-[#2B527F]">
                      学情依据：{classContext.class_name || "未知班级"}
                      （{classContext.has_data ? "有数据" : "暂无可用学情数据"}）
                    </span>
                  </p>
                )}
                <LessonPlanDocument plan={selected} />
              </div>
            ) : (
              <div className="md-preview max-h-[640px] overflow-auto rounded-xl bg-white/95 p-6 shadow-[0_1px_6px_rgba(43,82,127,0.06)]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {selected.full_text || ""}
                </ReactMarkdown>
              </div>
            )
          ) : (
            <div className="blueprint-dots rounded-xl px-6 py-6 md:px-8">
              <div className="flex items-start gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#335FA3] shadow-[var(--shadow-card)]" aria-hidden="true">
                  <FileText size={19} />
                </span>
                <div>
                  <h3 className="type-section text-[#2B527F]">生成后，这里是一份可以直接打印的教案</h3>
                  <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#5B7496]">
                    完成上方四步并点击「确认生成」，右侧会按下面的结构输出完整教案；也可以从左侧历史教案里选一份查看。此区域只是产品结构说明，不是示例数据。
                  </p>
                </div>
              </div>
              <ol className="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {["基本信息与课时", "学情分析", "教学目标", "教学重难点", "教学过程", "板书与分层作业"].map((label, i) => (
                  <li key={label} className="flex items-center gap-2.5 rounded-xl bg-white/80 px-4 py-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EAF1FB] text-xs font-semibold tabular-nums text-[#335FA3]" aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className="text-sm text-[#2B527F]">{label}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-[#8AA0BC]">
                <span>输出格式：教案文档版（A4 打印）</span>
                <span aria-hidden="true">·</span>
                <span>Markdown 版</span>
                <span aria-hidden="true">·</span>
                <span>可导出 Markdown / 打印为 PDF</span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// 仅在本页生效：移动端收起外层固定侧栏，避免 390px 视口被撑出横向滚动
const MOBILE_SHELL_CSS = `
@media (max-width: 640px) {
  .forge-app-shell:has(.lesson-plans-page) > aside { display: none; }
  .forge-app-shell:has(.lesson-plans-page) > div.ml-56 { margin-left: 0 !important; }
  .forge-app-shell:has(.lesson-plans-page) > div > main { padding: 12px; }
}
`;

const PREVIEW_CSS = `
.a4-print {
  font-family: "Songti SC", "SimSun", "Microsoft YaHei", serif;
  color: #1E3A5F;
}
.a4-print h1 { font-size: 1.6rem; font-weight: 700; }
.a4-print .info-table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
.a4-print .info-table th, .a4-print .info-table td {
  border: 1px solid #D7E5F7; padding: 7px 10px; white-space: nowrap;
}
.a4-print .info-table td.wrap { white-space: normal; word-break: break-word; }
.a4-print .info-table th {
  background: #F7FAFE; width: 70px; text-align: left;
  font-weight: 600; color: #2C3E50;
}
.a4-print .process-table { border-collapse: collapse; table-layout: fixed; width: 100%; font-size: 0.85rem; }
.a4-print .process-table th, .a4-print .process-table td {
  border: 1px solid #D7E5F7; padding: 7px 8px; vertical-align: top; word-break: break-word;
}
.a4-print .process-table .nowrap { white-space: nowrap; }
.a4-print .process-table th { background: #F7FAFE; color: #2C3E50; font-weight: 600; }
.a4-print .doc-list { list-style: disc; padding-left: 22px; margin: 0; }
.a4-print .doc-list li { margin: 2px 0; }
.a4-print .doc-pre { white-space: pre-wrap; font-family: inherit; margin: 0; }
.md-preview { color: #1E3A5F; line-height: 1.75; }
.md-preview h1 { font-size: 1.5rem; font-weight: 700; margin: 0.6em 0 0.4em; color: #2B527F; }
.md-preview h2 { font-size: 1.2rem; font-weight: 600; margin: 0.9em 0 0.35em; color: #2B527F; border-left: 3px solid #3E72BE; padding-left: 8px; }
.md-preview h3 { font-size: 1.02rem; font-weight: 600; margin: 0.7em 0 0.25em; color: #2C3E50; }
.md-preview p { margin: 0.45em 0; }
.md-preview ul { list-style: disc !important; padding-left: 24px !important; margin: 0.45em 0; }
.md-preview ol { list-style: decimal !important; padding-left: 24px !important; margin: 0.45em 0; }
.md-preview li { display: list-item !important; margin: 2px 0; }
.md-preview table { border-collapse: collapse; width: 100%; margin: 0.6em 0; font-size: 0.88rem; }
.md-preview th, .md-preview td { border: 1px solid #D7E5F7; padding: 6px 8px; vertical-align: top; }
.md-preview th { background: #F7FAFE; color: #2C3E50; }
.md-preview code { background: #EDF3FA; padding: 1px 4px; border-radius: 4px; font-size: 0.85em; }
.md-preview blockquote { border-left: 3px solid #CFE0F5; color: #5B7496; padding-left: 10px; margin: 0.5em 0; }
@media print {
  @page { size: A4; margin: 12mm; }
  body * { visibility: hidden; }
  .a4-print, .a4-print * { visibility: visible; }
  .a4-print {
    position: absolute; left: 0; top: 0; width: 100%;
    max-width: none; margin: 0; padding: 0; box-shadow: none; border: none;
  }
  .a4-print table { width: 100%; }
  .a4-print tr { break-inside: avoid; }
  .no-print { display: none !important; }
  html, body { background: #FFFFFF; }
}
`;

function asList(v: unknown): string[] {
  return Array.isArray(v) ? (v as string[]) : [];
}
function asStr(v: unknown): string {
  return v == null ? "" : String(v);
}

function formatDateTime(v: unknown): string {
  const s = asStr(v);
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function DocSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h2 className="mb-1.5 border-l-4 border-[#3E72BE] pl-2 text-base font-bold text-[#2B527F]">
        {title}
      </h2>
      <div className="text-sm leading-relaxed text-[#1E3A5F]">{children}</div>
    </section>
  );
}

function LessonPlanDocument({ plan }: { plan: LessonPlan }) {
  const c = (plan.content ?? {}) as Record<string, unknown>;
  const process = Array.isArray(c.process)
    ? (c.process as Record<string, unknown>[])
    : [];
  const listOrDash = (items: string[]) =>
    items.length > 0 ? items : ["（待补充）"];

  return (
    <div className="a4-print mx-auto w-full max-w-[820px] bg-white px-10 py-10 shadow-[0_2px_16px_rgba(0,0,0,0.08)] sm:px-14">
      <h1 className="text-center text-2xl font-bold tracking-wide">
        {plan.topic}（{plan.lesson_type}）教案
      </h1>

      <table className="info-table mt-5">
        <tbody>
          <tr>
            <th>课题</th>
            <td>{plan.topic || "—"}</td>
            <th>课型</th>
            <td>{plan.lesson_type || "—"}</td>
          </tr>
          <tr>
            <th>课时</th>
            <td>{asStr(c.class_hours) ? `${asStr(c.class_hours)} 课时` : "—"}</td>
            <th>班级层次</th>
            <td className="wrap">{asStr(c.class_level_description) || "—"}</td>
          </tr>
        </tbody>
      </table>

      <DocSection title="一、教学目标">
        <ul className="doc-list">
          {listOrDash(asList(c.objectives)).map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </DocSection>

      <DocSection title="二、教学重点与难点">
        <p className="mb-1">
          <span className="font-semibold">重点：</span>
          {asList(c.key_points).join("；") || "—"}
        </p>
        <p>
          <span className="font-semibold">难点：</span>
          {asList(c.difficult_points).join("；") || "—"}
        </p>
      </DocSection>

      <DocSection title="三、教学方法">
        <p>{asStr(c.teaching_methods) || "—"}</p>
      </DocSection>

      <DocSection title="四、教学过程">
        <table className="process-table">
          <thead>
            <tr>
              <th className="nowrap" style={{ width: "12%" }}>环节</th>
              <th className="nowrap" style={{ width: "10%" }}>时间</th>
              <th style={{ width: "30%" }}>教师活动</th>
              <th style={{ width: "26%" }}>学生活动</th>
              <th style={{ width: "22%" }}>设计意图</th>
            </tr>
          </thead>
          <tbody>
            {process.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center text-[#5B7496]">
                  （待补充）
                </td>
              </tr>
            ) : (
              process.map((p, i) => (
                <tr key={i}>
                  <td className="nowrap">{asStr(p.stage)}</td>
                  <td className="nowrap">{asStr(p.duration)}</td>
                  <td>{asStr(p.teacher_activity) || asStr(p.content)}</td>
                  <td>{asStr(p.student_activity)}</td>
                  <td>{asStr(p.design_intent)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </DocSection>

      <DocSection title="五、典型例题">
        <ul className="doc-list">
          {listOrDash(asList(c.examples)).map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </DocSection>

      <DocSection title="六、课堂练习">
        <ul className="doc-list">
          {listOrDash(asList(c.exercises)).map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </DocSection>

      <DocSection title="七、板书设计">
        <pre className="doc-pre">{asStr(c.board_design) || "（待补充）"}</pre>
      </DocSection>

      <DocSection title="八、作业布置">
        <p>{asStr(c.homework) || "—"}</p>
      </DocSection>

      <DocSection title="九、教学反思">
        <p>{asStr(c.reflection) || "—"}</p>
      </DocSection>
    </div>
  );
}
