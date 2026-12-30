'use client';

import { Inbox } from 'lucide-react';
import { clsx } from 'clsx';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  className?: string;
}

export default function EmptyState({ title, description, action, className }: EmptyStateProps) {
  return (
    <div className={clsx('flex flex-col items-center justify-center py-16 text-center', className)}>
      <div className="w-16 h-16 rounded-2xl bg-[var(--color-card-secondary)] flex items-center justify-center mb-4">
        <Inbox size={32} className="text-[var(--color-text-tertiary)]" />
      </div>
      <h3 className="text-lg font-medium text-[var(--color-text)]">{title}</h3>
      {description && (
        <p className="mt-1 text-sm text-[var(--color-text-secondary)] max-w-sm">{description}</p>
      )}
      {action && (
        <button type="button" onClick={action.onClick} className="mt-4 button-primary text-sm">
          {action.label}
        </button>
      )}
    </div>
  );
}
