import type { ReactNode } from 'react';
import { clsx } from 'clsx';

interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: string;
  className?: string;
}

/** 统一指标卡：标签在上、数值在下，数字等宽避免刷新跳动 */
export default function StatCard({ label, value, hint, className }: StatCardProps) {
  return (
    <div className={clsx('rounded-xl border border-[#EAF1FB] bg-[#F7FAFE] px-3.5 py-3', className)}>
      <p className="text-xs text-[#5B7496]">{label}</p>
      <p className="mt-1 text-xl font-bold leading-tight tabular-nums text-[#2B527F]">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-[#6B7E96]">{hint}</p>}
    </div>
  );
}
