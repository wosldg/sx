'use client';

import { clsx } from 'clsx';
import type { ReactNode } from 'react';

interface DataCardProps {
  icon?: ReactNode;
  label: string;
  value: string | number;
  subLabel?: string;
  trend?: 'up' | 'down' | 'neutral';
  className?: string;
  onClick?: () => void;
}

export default function DataCard({ icon, label, value, subLabel, trend, className, onClick }: DataCardProps) {
  return (
    <div
      className={clsx('card p-4 flex items-start gap-3', onClick && 'cursor-pointer card-hover', className)}
      onClick={onClick}
    >
      {icon && (
        <div className="shrink-0 w-10 h-10 rounded-xl bg-[--color-primary-light] flex items-center justify-center text-[--color-primary]">
          {icon}
        </div>
      )}
      <div className="min-w-0">
        <p className="text-sm text-[--color-text-secondary]">{label}</p>
        <p className="text-xl font-bold text-[--color-text] mt-0.5">{value}</p>
        {subLabel && (
          <p className="text-xs text-[--color-text-tertiary] mt-0.5">{subLabel}</p>
        )}
      </div>
      {trend && (
        <div className={clsx(
          'ml-auto text-xs font-medium px-2 py-0.5 rounded-full',
          trend === 'up' && 'bg-[--color-primary-light] text-[--color-primary-dark]',
          trend === 'down' && 'bg-[#FDE8E0] text-[#C0563E]',
          trend === 'neutral' && 'bg-[--color-card-secondary] text-[--color-text-secondary]',
        )}>
          {trend === 'up' && '↑'} {trend === 'down' && '↓'}
        </div>
      )}
    </div>
  );
}
