'use client';

import { Check, Loader2, AlertCircle, Clock } from 'lucide-react';
import { clsx } from 'clsx';
import type { AgentStatus as AgentStatusType } from '@/types/agent';

interface AgentStatusProps {
  name: string;
  status: AgentStatusType;
  progress: number;
  summary: string;
  compact?: boolean;
}

const statusIcon = {
  pending: <Clock size={14} className="text-[--color-text-tertiary]" />,
  running: <Loader2 size={14} className="animate-spin text-[--color-primary]" />,
  completed: <Check size={14} className="text-[--color-primary-dark]" />,
  failed: <AlertCircle size={14} className="text-[#C0563E]" />,
  cancelled: <Clock size={14} className="text-[--color-text-tertiary]" />,
};

const statusColors = {
  pending: 'border-[--color-border]',
  running: 'border-[--color-primary] bg-[--color-primary-light]',
  completed: 'border-[--color-primary] bg-[--color-primary-light]',
  failed: 'border-[#E9937A] bg-[#FDE8E0]',
  cancelled: 'border-[--color-border]',
};

export default function AgentStatus({ name, status, progress, summary, compact }: AgentStatusProps) {
  if (compact) {
    return (
      <div className={clsx('flex items-center gap-2 px-3 py-2 rounded-lg border', statusColors[status])}>
        {statusIcon[status]}
        <span className="text-sm text-[--color-text] truncate">{name}</span>
        {status === 'running' && (
          <div className="ml-auto w-16 h-1.5 rounded-full bg-[--color-border] overflow-hidden">
            <div className="h-full rounded-full bg-[--color-primary] transition-all" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={clsx('rounded-xl border p-4', statusColors[status])}>
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shrink-0">
          {statusIcon[status]}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium text-sm text-[--color-text]">{name}</span>
            {status === 'running' && (
              <span className="text-xs text-[--color-primary] font-medium">{progress}%</span>
            )}
          </div>
          <p className="text-sm text-[--color-text-secondary] mt-1">{summary}</p>
          {status === 'running' && (
            <div className="mt-2 w-full h-1.5 rounded-full bg-white/50 overflow-hidden">
              <div
                className="h-full rounded-full bg-[--color-primary] transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
