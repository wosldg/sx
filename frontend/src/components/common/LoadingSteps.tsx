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
            step.status === 'completed' && 'bg-[--color-primary-light] text-[--color-primary-dark]',
            step.status === 'running' && 'bg-[--color-primary-light] text-[--color-primary] animate-pulse-glow',
            step.status === 'pending' && 'bg-[--color-card-secondary] text-[--color-text-tertiary]',
            step.status === 'failed' && 'bg-[#FDE8E0] text-[#C0563E]',
          )}>
            {step.status === 'completed' && <Check size={14} />}
            {step.status === 'running' && <Loader2 size={14} className="animate-spin" />}
            {step.status === 'pending' && <span className="w-2 h-2 rounded-full bg-current" />}
            {step.status === 'failed' && <span className="text-xs">!</span>}
          </div>
          <span className={clsx(
            'text-sm',
            step.status === 'pending' && 'text-[--color-text-tertiary]',
            step.status === 'running' && 'text-[--color-text] font-medium',
            step.status === 'completed' && 'text-[--color-text-secondary]',
            step.status === 'failed' && 'text-[#C0563E]',
          )}>
            {step.label}
          </span>
        </div>
      ))}
    </div>
  );
}
