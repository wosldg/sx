"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, CheckCircle2, Download, Loader2, Search, X } from "lucide-react";

import MathText from "@/components/common/MathText";
import {
  listStudyNotebookItems,
  type StudyNotebookItem,
} from "@/lib/api/study-notebook";

type StatusFilter = "all" | "pending" | "mastered";

interface NotebookImportModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (item: StudyNotebookItem) => void;
  /** 视觉主色：统一使用柔雾蓝主题（保留 accent 入参兼容旧调用） */
  accent?: "blue" | "green";
  title?: string;
  selectLabel?: string;
}

const ACCENTS = {
  blue: {
    primary: "#3E72BE",
    primaryHover: "#335FA3",
    title: "#2B527F",
    text: "#335FA3",
    muted: "#5B7496",
    border: "#E1EAF6",
    soft: "#F7FAFE",
    chip: "#EAF1FB",
    overlay: "bg-black/35",
  },
  green: {
    primary: "#3E72BE",
    primaryHover: "#335FA3",
    title: "#2B527F",
    text: "#3E72BE",
    muted: "#5B7496",
    border: "#E1EAF6",
    soft: "#F7FAFE",
    chip: "#EAF1FB",
    overlay: "bg-black/35",
  },
} as const;

/**
 * 从错题本导入错题弹窗：汇总展示「学习错题本 + 智能辅导错题本」，
 * 支持搜索与按掌握状态筛选，选中后由调用方决定填入表单或直接发起辅导。
 */
export default function NotebookImportModal(props: NotebookImportModalProps) {
  if (!props.open) return null;
  return <NotebookImportModalContent {...props} />;
}

function NotebookImportModalContent({
  onClose,
  onSelect,
  accent = "blue",
  title = "从错题本导入",
  selectLabel = "导入",
}: Omit<NotebookImportModalProps, "open">) {
  const t = ACCENTS[accent];
  const [items, setItems] = useState<StudyNotebookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");

  useEffect(() => {
    let active = true;
    listStudyNotebookItems()
      .then((list) => {
        if (active) setItems(list);
      })
      .catch((e) => {
        if (active) {
          setError(e instanceof Error ? e.message : "加载错题本失败");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const counts = useMemo(
    () => ({
      all: items.length,
      pending: items.filter((i) => !i.mastered).length,
      mastered: items.filter((i) => i.mastered).length,
    }),
    [items],
  );

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items.filter((item) => {
      if (status === "pending" && item.mastered) return false;
      if (status === "mastered" && !item.mastered) return false;
      if (!kw) return true;
      return (
        item.question.toLowerCase().includes(kw) ||
        item.topic.toLowerCase().includes(kw) ||
        (item.error_type || "").toLowerCase().includes(kw)
      );
    });
  }, [items, keyword, status]);

  const tabs: Array<{ key: StatusFilter; label: string }> = [
    { key: "all", label: `全部 ${counts.all}` },
    { key: "pending", label: `待巩固 ${counts.pending}` },
    { key: "mastered", label: `已掌握 ${counts.mastered}` },
  ];

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center ${t.overlay} p-4`}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[86vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-20px_rgba(43,82,127,0.45)]"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: t.border }}
        >
          <div className="flex items-center gap-2">
            <BookOpen size={16} style={{ color: t.primary }} />
            <span className="text-sm font-bold" style={{ color: t.title }}>
              {title}
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-xs"
              style={{ background: t.chip, color: t.text }}
            >
              共 {items.length} 题
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="cursor-pointer border-none bg-transparent p-1"
            style={{ color: t.muted }}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 pb-3 pt-3">
          <div className="relative min-w-[200px] flex-1">
            <Search
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: t.muted }}
            />
            <input
              aria-label="搜索错题题目或考点"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索题目或考点…"
              className="w-full rounded-xl border py-2 pl-8 pr-3 text-xs outline-none"
              style={{ borderColor: t.border, color: t.title, background: t.soft }}
            />
          </div>
          <div
            className="flex gap-1 rounded-xl bg-[#EDF3FA] p-1"
            role="group"
            aria-label="掌握状态筛选"
          >
            {tabs.map((tab) => {
              const active = status === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatus(tab.key)}
                  className={`cursor-pointer rounded-lg border-none px-3 py-1.5 text-xs transition-colors ${
                    active
                      ? "bg-white font-semibold text-[#2B527F] shadow-[0_1px_2px_rgba(43,82,127,0.08)]"
                      : "bg-transparent text-[#5B7496] hover:text-[#2B527F]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto px-5 pb-5 pt-1">
          {loading && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-center gap-2 py-10 text-sm"
              style={{ color: t.muted }}
            >
              <Loader2 size={15} className="animate-spin" /> 正在加载错题本…
            </div>
          )}
          {!loading && error && (
            <div role="alert" className="rounded-xl bg-[#FBECEA] px-4 py-3 text-sm text-[#C4463E]">
              {error}
            </div>
          )}
          {!loading && !error && filtered.length === 0 && (
            <div
              className="rounded-xl px-4 py-10 text-center text-sm"
              style={{ background: t.soft, color: t.muted }}
            >
              {items.length === 0
                ? "错题本还是空的，先去批改或诊断收录错题吧。"
                : "当前筛选下没有匹配的错题。"}
            </div>
          )}
          {!loading &&
            !error &&
            filtered.map((item) => {
              const disabled = !item.question.trim();
              return (
                <div
                  key={`${item.source}-${item.id}`}
                  className="rounded-xl border p-3.5"
                  style={{ borderColor: t.border, background: t.soft }}
                >
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className="rounded-full px-2 py-0.5 font-medium"
                      style={{ background: t.chip, color: t.text }}
                    >
                      {item.topic}
                    </span>
                    <span style={{ color: t.muted }}>{item.source_label}</span>
                    {item.question_type && (
                      <span className="rounded-full bg-white px-2 py-0.5" style={{ color: t.text }}>
                        {item.question_type}
                      </span>
                    )}
                    {item.error_type && (
                      <span
                        className="rounded-full bg-[#FBECEA] px-2 py-0.5 text-[#C4463E]"
                      >
                        {item.error_type}
                      </span>
                    )}
                    {item.mastered && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E4F5EC] px-2 py-0.5 font-medium text-[#2E7D5B]">
                        <CheckCircle2 size={11} /> 已掌握
                      </span>
                    )}
                    {item.created_at && (
                      <span className="ml-auto" style={{ color: t.muted }}>
                        {new Date(item.created_at).toLocaleDateString("zh-CN")}
                      </span>
                    )}
                  </div>
                  <div
                    className="line-clamp-3 whitespace-pre-wrap text-sm leading-6"
                    style={{ color: t.title }}
                  >
                    <MathText text={item.question || "（该错题未记录题目内容）"} />
                  </div>
                  {item.options && item.options.length > 0 && (
                    <div className="mt-1 space-y-0.5 text-xs leading-5" style={{ color: t.muted }}>
                      {item.options.slice(0, 4).map((opt, idx) => (
                        <p key={idx}>
                          <MathText text={String(opt)} />
                        </p>
                      ))}
                    </div>
                  )}
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      disabled={disabled}
                      title={disabled ? "该错题未记录题目内容，无法导入" : undefined}
                      onClick={() => onSelect(item)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-none px-3.5 py-1.5 text-xs font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                      style={{ background: t.primary }}
                      onMouseEnter={(e) => {
                        if (!disabled) e.currentTarget.style.background = t.primaryHover;
                      }}
                      onMouseLeave={(e) => {
                        if (!disabled) e.currentTarget.style.background = t.primary;
                      }}
                    >
                      <Download size={12} /> {selectLabel}
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
