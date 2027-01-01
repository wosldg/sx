"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Loader2,
  NotebookPen,
  Pencil,
  Target,
  UploadCloud,
} from "lucide-react";

import * as correctionApi from "@/lib/api/correction";
import type { NotebookItem } from "@/lib/api/correction";
import type { StudyNotebookItem } from "@/lib/api/study-notebook";
import EmptyState from "@/components/common/EmptyState";
import MathText from "@/components/common/MathText";
import PageHeader from "@/components/common/PageHeader";
import Skeleton from "@/components/common/Skeleton";
import { AlertBar } from "@/components/common/ui-kit";
import { GuidedEmpty } from "@/components/common/workspace";
import { formatTime } from "@/lib/format";
import Reveal from "@/components/motion/Reveal";
import NotebookPracticeModal from "@/components/tutoring/NotebookPracticeModal";

type StatusFilter = "all" | "pending" | "mastered";

export default function StudentNotebookPage() {
  const [items, setItems] = useState<NotebookItem[]>([]);
  const [pointCode, setPointCode] = useState("");
  const [errorType, setErrorType] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [practiceItem, setPracticeItem] = useState<StudyNotebookItem | null>(null);
  const [exporting, setExporting] = useState<"pdf" | "docx" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await correctionApi.listNotebook({
        point_code: pointCode || undefined,
        error_type: errorType || undefined,
        limit: 100,
      });
      setItems(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载错题本失败");
    } finally {
      setLoading(false);
    }
  }, [pointCode, errorType]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(
    () => ({
      all: items.length,
      pending: items.filter((item) => !item.mastered).length,
      mastered: items.filter((item) => item.mastered).length,
    }),
    [items],
  );

  const visibleItems = useMemo(() => {
    if (statusFilter === "pending") return items.filter((item) => !item.mastered);
    if (statusFilter === "mastered") return items.filter((item) => item.mastered);
    return items;
  }, [items, statusFilter]);

  async function handleExport(format: "pdf" | "docx") {
    if (exporting) return;
    setError("");
    setExporting(format);
    try {
      const { filename, blob } = await correctionApi.exportNotebook({
        format,
        point_code: pointCode || undefined,
        error_type: errorType || undefined,
        status: statusFilter,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败，请稍后重试");
    } finally {
      setExporting(null);
    }
  }

  function openPractice(item: NotebookItem) {
    if (!item.question_text?.trim()) return;
    setPracticeItem({
      id: String(item.id),
      source: "notebook",
      source_label:
        (item.diagnosis?.source as string | undefined) === "homework_grading"
          ? "作业批改收录"
          : "错题诊断收录",
      topic: item.point_code || item.error_type || "未标注考点",
      point_code: item.point_code || undefined,
      question: item.question_text,
      question_type: item.question_type || undefined,
      options: item.options && item.options.length > 0 ? item.options : undefined,
      error_type: item.error_type || undefined,
      created_at: item.created_at,
      mastered: Boolean(item.mastered),
    });
  }

  function handleMastered(item: StudyNotebookItem) {
    setItems((prev) =>
      prev.map((it) =>
        String(it.id) === item.id
          ? { ...it, mastered: true, mastered_at: new Date().toISOString() }
          : it,
      ),
    );
    setPracticeItem((prev) =>
      prev && prev.id === item.id ? { ...prev, mastered: true } : prev,
    );
  }

  const filterTabs: Array<{ key: StatusFilter; label: string }> = [
    { key: "all", label: `全部 ${counts.all}` },
    { key: "pending", label: `待巩固 ${counts.pending}` },
    { key: "mastered", label: `已掌握 ${counts.mastered}` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="错题本"
        description="自动收录错题与诊断结果，点击「去做错题」上传或在线作答，答对后自动打勾标记为已掌握。"
        rightContent={
          <>
            <button
              type="button"
              onClick={() => void handleExport("pdf")}
              disabled={exporting !== null || visibleItems.length === 0}
              title={visibleItems.length === 0 ? "当前没有可导出的错题" : "按当前筛选导出 PDF"}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium text-[#335FA3] transition-colors hover:bg-[#EAF1FB] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {exporting === "pdf" ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Download size={14} />
              )}
              {exporting === "pdf" ? "导出中…" : "导出 PDF"}
            </button>
            <button
              type="button"
              onClick={() => void handleExport("docx")}
              disabled={exporting !== null || visibleItems.length === 0}
              title={visibleItems.length === 0 ? "当前没有可导出的错题" : "按当前筛选导出 Word"}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium text-[#335FA3] transition-colors hover:bg-[#EAF1FB] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {exporting === "docx" ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <FileText size={14} />
              )}
              {exporting === "docx" ? "导出中…" : "导出 Word"}
            </button>
          </>
        }
      />

      {error && <AlertBar tone="error">{error}</AlertBar>}

      <div className="panel flex flex-wrap items-center gap-3 p-4">
        <label className="min-w-[160px] flex-1 sm:max-w-[220px]">
          <span className="sr-only">按考点编码筛选</span>
          <input
            className="w-full field px-3 py-2 text-sm"
            placeholder="按考点编码筛选"
            value={pointCode}
            onChange={(e) => setPointCode(e.target.value)}
          />
        </label>
        <label className="min-w-[180px] flex-1 sm:max-w-[240px]">
          <span className="sr-only">按错误类型筛选</span>
          <input
            className="w-full field px-3 py-2 text-sm"
            placeholder="按错误类型筛选，如 计算失误"
            value={errorType}
            onChange={(e) => setErrorType(e.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#335FA3] disabled:opacity-60"
        >
          筛选
        </button>
        <div className="ml-auto inline-flex overflow-hidden rounded-xl bg-[#EDF3FA] p-1" role="group" aria-label="掌握状态筛选">
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(tab.key)}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs transition-colors ${
                  active ? "bg-white font-semibold text-[#2B527F] shadow-[var(--shadow-card)]" : "bg-transparent text-[#5B7496] hover:text-[#2B527F]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div role="status" aria-live="polite" className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <span className="sr-only">加载中</span>
        </div>
      ) : visibleItems.length === 0 ? (
        items.length === 0 ? (
          <GuidedEmpty
            icon={<NotebookPen size={20} />}
            title="错题会自动收进这里"
            description="不用手工抄题：在智能辅导里上传错题照片或在线作答，诊断结果与错题会自动收录，答对后自动标记为「已掌握」。"
            steps={[
              {
                icon: <UploadCloud size={18} />,
                title: "上传或作答",
                description: "在智能辅导上传错题照片，或直接输入题目在线作答。",
              },
              {
                icon: <ClipboardCheck size={18} />,
                title: "逐题诊断",
                description: "AI 给出错因归类与分步解析，确认后自动收录。",
              },
              {
                icon: <Target size={18} />,
                title: "重做巩固",
                description: "在这里点「去做错题」，再次作答直到答对。",
              },
              {
                icon: <CheckCircle2 size={18} />,
                title: "标记掌握",
                description: "答对后自动打勾，可按状态筛选或导出 PDF / Word。",
              },
            ]}
            primary={{ label: "去智能辅导上传错题", href: "/knowledge" }}
            secondary={{ label: "刷新列表", onClick: () => void load() }}
          />
        ) : (
          <EmptyState title="当前筛选下没有错题" description="切换上方状态筛选或调整考点、错误类型条件。" />
        )
      ) : (
        <Reveal key={statusFilter} selector=":scope > ul > li" stagger={0.03} duration={0.16}>
          <ul className="space-y-3">
            {visibleItems.map((item) => {
            const errors = (item.diagnosis?.errors as Array<Record<string, unknown>> | undefined) ?? [];
            const mastered = Boolean(item.mastered);
            const hasQuestion = Boolean(item.question_text?.trim());
            return (
              <li
                key={item.id}
                className={`panel p-5 ${
                  mastered ? "border border-[#BFE3D0] bg-[#F7FCF9]" : ""
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#5B7496]">
                  <span className="rounded-full bg-[#FBECEA] px-2 py-0.5 text-[#C4463E]">
                    {item.error_type ?? "待确认"}
                  </span>
                  {item.question_type && (
                    <span className="rounded-full bg-[#EAF1FB] px-2 py-0.5 text-[#335FA3]">
                      {item.question_type}
                    </span>
                  )}
                  {item.point_code && (
                    <span className="rounded-full bg-[#F7FAFE] px-2 py-0.5">{item.point_code}</span>
                  )}
                  {mastered ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F5EE] px-2 py-0.5 font-medium text-[#2E7D5B]">
                      <CheckCircle2 size={12} /> 已掌握
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#F0F5FC] px-2 py-0.5 text-[#5B7496]">
                      待巩固
                    </span>
                  )}
                  <span className="tabular-nums">{formatTime(item.created_at) || "—"}</span>
                  <button
                    type="button"
                    disabled={!hasQuestion}
                    title={hasQuestion ? undefined : "该错题未记录题目内容，暂不能作答"}
                    onClick={() => openPractice(item)}
                    className={`ml-auto inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      mastered
                        ? "border border-[#3E72BE] bg-white text-[#3E72BE] hover:bg-[#EAF1FB]"
                        : "border-none bg-[#3E72BE] text-white hover:bg-[#335FA3]"
                    }`}
                  >
                    {mastered ? <Pencil size={12} /> : <Target size={12} />}
                    {mastered ? "再练一次" : "去做错题"}
                  </button>
                </div>
                {item.question_text ? (
                  <div className="text-sm leading-7 text-[#2B527F]">
                    <span className="text-[#5B7496]">题目：</span>
                    <MathText className="whitespace-pre-wrap" text={item.question_text} />
                    {item.options && item.options.length > 0 && (
                      <div className="mt-1 space-y-0.5 pl-1 text-[#335FA3]">
                        {item.options.map((opt, idx) => (
                          <p key={idx}>
                            <MathText text={String(opt)} />
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-[#5B7496]">（该错题未记录题目内容）</p>
                )}
                {errors.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm text-[#335FA3]">
                    {errors.map((err, idx) => (
                      <li key={idx}>
                        {String(err.error_type ?? "")}：{String(err.reason ?? "")}
                      </li>
                    ))}
                  </ul>
                )}
                {item.tutoring_summary && (
                  <p className="mt-2 text-xs text-[#5B7496]">辅导总结：{item.tutoring_summary}</p>
                )}
              </li>
            );
            })}
          </ul>
        </Reveal>
      )}

      <NotebookPracticeModal
        item={practiceItem}
        onClose={() => setPracticeItem(null)}
        onMastered={handleMastered}
      />
    </div>
  );
}
