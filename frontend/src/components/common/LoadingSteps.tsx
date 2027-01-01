'use client';

import { Check, Loader2 } from 'lucide-react';
import { clsx } from 'clsx';

interface StepItem {
  label: string;
  status: 'completed' | 'running' | 'pending' | 'failed';
}

interface LoadingStepsProps {
  steps: StepItem[];
  className?: string;
}

export default function LoadingSteps({ steps, className }: LoadingStepsProps) {
  return (
    <div className={clsx('space-y-3', className)}>
      {steps.map((step, index) => (
        <div key={index} className="flex items-center gap-3">
          <div className={clsx(
            'w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all duration-300',
            step.status === 'completed' && 'bg-[var(--color-primary-light)] text-[var(--color-primary-dark)]',
            step.status === 'running' && 'bg-[var(--color-primary-light)] text-[var(--color-primary)] animate-pulse-glow',
            step.status === 'pending' && 'bg-[var(--color-card-secondary)] text-[var(--color-text-tertiary)]',
            step.status === 'failed' && 'bg-[#FBECEA] text-[#C4463E]',
          )}>
            {step.status === 'completed' && <Check size={14} />}
            {step.status === 'running' && <Loader2 size={14} className="animate-spin" />}
            {step.status === 'pending' && <span className="w-2 h-2 rounded-full bg-current" />}
            {step.status === 'failed' && <span className="text-xs">!</span>}
          </div>
          <span className={clsx(
            'text-sm',
            step.status === 'pending' && 'text-[var(--color-text-tertiary)]',
            step.status === 'running' && 'text-[var(--color-text)] font-medium',
            step.status === 'completed' && 'text-[var(--color-text-secondary)]',
            step.status === 'failed' && 'text-[#C4463E]',
          )}>
            {step.label}
          </span>
        </div>
      ))}
    </div>
  );
}
