"use client";

import { Crosshair, X } from "lucide-react";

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
        onClick={() => onToggle(true)}
        title="展开实时学情卡"
        className="absolute right-4 top-[76px] z-[15] flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#f0f4ef] bg-white text-[#5a9e8e]"
        style={{ boxShadow: "0 4px 12px rgba(37,88,75,0.12)" }}
      >
        <Crosshair size={16} />
      </button>
    );
  }
  return (
    <div
      className="absolute right-4 top-[76px] z-[15] w-[200px] overflow-hidden rounded-[14px] border border-[#f0f4ef] bg-white"
      style={{ boxShadow: "0 8px 24px rgba(37,88,75,0.10)" }}
    >
      <div className="flex items-center justify-between border-b border-[#f0f4ef] bg-[#5a9e8e10] px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-bold text-[#25584B]"><Crosshair size={13} className="text-[#5a9e8e]" /> 实时学情</span>
        <button onClick={() => onToggle(false)} title="收起学情卡" className="cursor-pointer border-none bg-none text-[#9db8b0]"><X size={13} /></button>
      </div>
      <div className="flex flex-col gap-2.5 p-3">
        <div className="flex items-baseline justify-between text-[11px] text-[#7a8a84]">
          <span>🕐 本次学习时长</span>
          <span className="font-semibold tabular-nums text-[#25584B]">{fmtDuration(durationMs)}</span>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-[#7a8a84]">
            <span>📖 已覆盖知识点</span>
            <span className="font-semibold text-[#25584B]">{coveredKps.length} 个</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {coveredKps.length === 0 && <span className="text-[10px] text-[#bcc8c2]">开始对话后自动累计</span>}
            {coveredKps.slice(0, 4).map((k) => <span key={k} className="rounded-md bg-[#5a9e8e14] px-1.5 py-px text-[10px] text-[#5a9e8e]">{k.length > 8 ? k.slice(0, 8) + "…" : k}</span>)}
            {coveredKps.length > 4 && <span className="text-[10px] text-[#9db8b0]">+{coveredKps.length - 4}</span>}
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[11px] text-[#7a8a84]">
            <span>🎯 当前预估掌握度</span>
            <span className="font-bold text-[#5a9e8e]">{estMastery}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-[3px] bg-[#f5f7f3]">
            <div className="h-full rounded-[3px] transition-[width] duration-[400ms]" style={{ width: `${estMastery}%`, background: "linear-gradient(90deg,#5a9e8e,#7ECFBF)" }} />
          </div>
          <div className="mt-1 text-[10px] text-[#9db8b0]">当前阶段：{stage}</div>
        </div>
      </div>
    </div>
  );
}
