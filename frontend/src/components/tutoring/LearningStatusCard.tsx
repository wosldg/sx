"use client";

import { BookOpen, Clock, Crosshair, Target, X } from "lucide-react";

/** 学习时长格式化：X分XX秒 / XX秒（学情悬浮卡实时展示） */
const fmtDuration = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m} 分 ${String(s % 60).padStart(2, "0")} 秒` : `${s} 秒`;
};

interface LearningStatusCardProps {
  /** 展开/收起状态 */
  open: boolean;
  /** 切换展开状态 */
  onToggle: (open: boolean) => void;
  /** 本次学习时长（毫秒，随 1s tick 实时刷新） */
  durationMs: number;
  /** 已覆盖知识点（去重） */
  coveredKps: string[];
  /** 当前预估掌握度（0-95） */
  estMastery: number;
  /** 当前教学阶段（识别/讲解/举例/练习/总结） */
  stage: string;
}

/**
 * 实时学情悬浮卡（对话区右侧，可收起）
 * 实时展示本次学习时长、已覆盖知识点数、当前预估掌握度，数据随对话进度动态更新
 */
export default function LearningStatusCard({ open, onToggle, durationMs, coveredKps, estMastery, stage }: LearningStatusCardProps) {
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => onToggle(true)}
        aria-label="展开实时学情卡"
        aria-expanded={false}
        title="展开实时学情卡"
        className="absolute right-4 top-[76px] z-[15] flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#E1EAF6] bg-white text-[#335FA3] transition-colors hover:bg-[#EAF1FB]"
        style={{ boxShadow: "0 4px 12px rgba(43,82,127,0.14)" }}
      >
        <Crosshair size={16} />
      </button>
    );
  }
  return (
    <div
      role="region"
      aria-label="实时学情"
      className="absolute right-4 top-[76px] z-[15] w-[200px] overflow-hidden rounded-2xl border border-[#E1EAF6] bg-white"
      style={{ boxShadow: "0 8px 24px rgba(43,82,127,0.12)" }}
    >
      <div className="flex items-center justify-between border-b border-[#E1EAF6] bg-[#3E72BE10] px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-bold text-[#2B527F]"><Crosshair size={13} className="text-[#335FA3]" /> 实时学情</span>
        <button type="button" onClick={() => onToggle(false)} aria-label="收起学情卡" aria-expanded title="收起学情卡" className="rounded-md p-0.5 text-[#6B7E96] transition-colors hover:bg-white hover:text-[#2B527F]"><X size={13} /></button>
      </div>
      <div className="flex flex-col gap-2.5 p-3">
        <div className="flex items-baseline justify-between text-xs text-[#6B7E96]">
          <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden="true" /> 本次学习时长</span>
          <span className="font-semibold tabular-nums text-[#2B527F]">{fmtDuration(durationMs)}</span>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-xs text-[#6B7E96]">
            <span className="inline-flex items-center gap-1"><BookOpen size={12} aria-hidden="true" /> 已覆盖知识点</span>
            <span className="font-semibold text-[#2B527F]">{coveredKps.length} 个</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {coveredKps.length === 0 && <span className="text-xs text-[#6B7E96]">开始对话后自动累计</span>}
            {coveredKps.slice(0, 4).map((k) => <span key={k} className="rounded-md bg-[#3E72BE14] px-1.5 py-px text-xs text-[#335FA3]">{k.length > 8 ? k.slice(0, 8) + "…" : k}</span>)}
            {coveredKps.length > 4 && <span className="text-xs text-[#6B7E96]">+{coveredKps.length - 4}</span>}
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-xs text-[#6B7E96]">
            <span className="inline-flex items-center gap-1"><Target size={12} aria-hidden="true" /> 当前预估掌握度</span>
            <span className="font-semibold tabular-nums text-[#335FA3]">{estMastery}%</span>
          </div>
          <div role="progressbar" aria-label="预估掌握度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={estMastery} className="h-1.5 overflow-hidden rounded-full bg-[#EAF1FB]">
            <div className="h-full rounded-full bg-[#3E72BE] transition-[width] duration-200" style={{ width: `${estMastery}%` }} />
          </div>
          <div className="mt-1 text-xs text-[#6B7E96]">当前阶段：{stage}</div>
        </div>
      </div>
    </div>
  );
}
