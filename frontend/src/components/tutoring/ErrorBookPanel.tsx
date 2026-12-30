"use client";

import { Download, Trash2, X } from "lucide-react";

interface ErrorItem {
  id?: string | number;
  topic: string;
  question?: string;
  created_at?: string;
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
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4" onClick={onClose}>
      <div
        className="flex max-h-[80vh] w-full max-w-[620px] flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#f0f4ef] px-5 py-3">
          <span className="text-sm font-bold text-[#25584B]">我的错题本（{filteredErrors.length} 题）</span>
          <button onClick={onClose} className="cursor-pointer border-none bg-none text-[#9db8b0] hover:text-[#25584B]"><X size={16} /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-5 pb-2 pt-3">
          <span className="text-xs text-[#5a7a72]">按知识点筛选</span>
          <select
            value={errorFilter}
            onChange={(e) => onFilterChange(e.target.value)}
            className="w-[200px] rounded-lg border border-[#e0ebe6] bg-white px-2 py-1 text-xs text-[#25584B] outline-none"
          >
            <option value="">全部知识点</option>
            {errorTopics.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <button
            onClick={onExport}
            className="flex cursor-pointer items-center gap-1 rounded-lg border border-[#5a9e8e] bg-white px-2.5 py-1 text-xs text-[#5a9e8e]"
          >
            <Download size={12} /> 导出错题
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-5 pb-5 pt-1">
          {filteredErrors.length === 0 && (
            <div className="py-6 text-center text-[13px] text-[#9db8b0]">
              {errors.length === 0 ? "错题本还是空的，继续加油！" : "当前筛选下没有错题"}
            </div>
          )}
          {filteredErrors.map((e) => (
            <div key={String(e.id ?? e.topic)} className="rounded-[10px] border border-[#f0f4ef] bg-[#f5f7f3] p-3">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-[#5a9e8e]">{e.topic}</span>
                <span className="text-[10px] text-[#9db8b0]">{String(e.created_at || "").slice(0, 10) || "—"}</span>
              </div>
              <div className="mb-2 whitespace-pre-wrap rounded-lg bg-white px-2 py-1.5 text-xs text-[#5a7a72]">{e.question || "（未记录原题）"}</div>
              <div className="flex gap-2">
                <button onClick={() => onExplain(e)} className="cursor-pointer rounded-xl border border-[#5a9e8e] bg-white px-2.5 py-1 text-xs text-[#5a9e8e]">重讲</button>
                <button onClick={() => onRedo(e)} className="cursor-pointer rounded-xl border border-[#2e7d32] bg-white px-2.5 py-1 text-xs text-[#2e7d32]">重做本题</button>
                <button onClick={() => onDelete(e)} className="ml-auto flex cursor-pointer items-center gap-1 rounded-xl border border-[#ffd6d6] bg-white px-2.5 py-1 text-xs text-[#d46b5a]">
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
