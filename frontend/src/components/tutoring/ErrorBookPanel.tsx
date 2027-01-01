"use client";

import { useEffect, useId } from "react";
import { CheckCircle2, Download, Trash2, X } from "lucide-react";

interface ErrorItem {
  id?: string | number;
  topic: string;
  question?: string;
  created_at?: string;
  mastered?: boolean;
}

interface ErrorBookPanelProps {
  /** 面板开关 */
  open: boolean;
  /** 关闭面板 */
  onClose: () => void;
  /** 全部错题（用于空态判断） */
  errors: ErrorItem[];
  /** 当前筛选后的错题列表 */
  filteredErrors: ErrorItem[];
  /** 知识点筛选值 */
  errorFilter: string;
  /** 切换知识点筛选 */
  onFilterChange: (v: string) => void;
  /** 筛选下拉选项（去重知识点） */
  errorTopics: string[];
  /** 导出错题 Markdown */
  onExport: () => void;
  /** 重讲该知识点 */
  onExplain: (e: ErrorItem) => void;
  /** 重做本题（答对自动移除） */
  onRedo: (e: ErrorItem) => void;
  /** 删除该错题 */
  onDelete: (e: ErrorItem) => void;
}

/**
 * 我的错题本面板（智能辅导页弹窗）
 * 按知识点筛选 / 导出错题 / 重讲 / 重做本题 / 删除（错题闭环入口）
 */
export default function ErrorBookPanel({
  open, onClose, errors, filteredErrors, errorFilter, onFilterChange, errorTopics, onExport, onExplain, onRedo, onDelete,
}: ErrorBookPanelProps) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[80vh] w-full max-w-[620px] flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-20px_rgba(43,82,127,0.45)]"
      >
        <div className="flex items-center justify-between border-b border-[#E1EAF6] px-5 py-3">
          <span id={titleId} className="text-sm font-bold text-[#2B527F]">我的错题本（{filteredErrors.length} 题）</span>
          <button type="button" onClick={onClose} aria-label="关闭错题本" className="rounded-lg p-1 text-[#6B7E96] transition-colors hover:bg-[#EAF1FB] hover:text-[#2B527F]"><X size={16} /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-5 pb-2 pt-3">
          <label htmlFor="errorbook-topic-filter" className="text-xs text-[#5B7496]">按知识点筛选</label>
          <select
            id="errorbook-topic-filter"
            value={errorFilter}
            onChange={(e) => onFilterChange(e.target.value)}
            className="w-[200px] field px-2 py-1 text-xs"
          >
            <option value="">全部知识点</option>
            {errorTopics.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button
            type="button"
            onClick={onExport}
            className="flex cursor-pointer items-center gap-1 rounded-lg border border-[#3E72BE] bg-white px-2.5 py-1 text-xs text-[#335FA3] transition-colors hover:bg-[#EAF1FB]"
          >
            <Download size={12} /> 导出错题
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-5 pb-5 pt-1">
          {filteredErrors.length === 0 && (
            <div className="py-6 text-center text-sm text-[#6B7E96]">
              {errors.length === 0 ? "错题本还是空的，继续加油！" : "当前筛选下没有错题"}
            </div>
          )}
          {filteredErrors.map((e) => (
            <div key={String(e.id ?? e.topic)} className="rounded-[10px] border border-[#E1EAF6] bg-[#F7FAFE] p-3">
              <div className="mb-1 flex items-center gap-2">
                <span className="text-sm font-semibold text-[#335FA3]">{e.topic}</span>
                {e.mastered && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#E4F5EC] px-1.5 py-0.5 text-xs font-medium text-[#2E7D5B]">
                    <CheckCircle2 size={11} aria-hidden="true" /> 已掌握
                  </span>
                )}
                <span className="ml-auto text-xs text-[#6B7E96]">{String(e.created_at || "").slice(0, 10) || "—"}</span>
              </div>
              <div className="mb-2 whitespace-pre-wrap rounded-lg bg-white px-2 py-1.5 text-xs text-[#5B7496]">{e.question || "（未记录原题）"}</div>
              <div className="flex gap-2">
                <button type="button" onClick={() => onExplain(e)} className="cursor-pointer rounded-xl border border-[#3E72BE] bg-white px-2.5 py-1 text-xs text-[#335FA3] transition-colors hover:bg-[#EAF1FB]">重讲</button>
                <button type="button" onClick={() => onRedo(e)} className="cursor-pointer rounded-xl border border-[#2E7D5B] bg-white px-2.5 py-1 text-xs text-[#2E7D5B] transition-colors hover:bg-[#E4F5EC]">重做本题</button>
                <button type="button" onClick={() => onDelete(e)} className="ml-auto flex cursor-pointer items-center gap-1 rounded-xl border border-[#F2D0CB] bg-white px-2.5 py-1 text-xs text-[#C4463E] transition-colors hover:bg-[#FBECEA]">
                  <Trash2 size={12} /> 删除
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
