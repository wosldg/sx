'use client';

import { ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';

interface PageHeaderProps {
  title: string;
  description?: string;
  showBack?: boolean;
  backTo?: string;
  rightContent?: React.ReactNode;
}

export default function PageHeader({ title, description, showBack, backTo, rightContent }: PageHeaderProps) {
  const router = useRouter();

  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-3">
        {showBack && (
          <button
            aria-label="返回上一页"
            onClick={() => (backTo ? router.push(backTo) : router.back())}
            className="mt-1 rounded-lg p-1.5 text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-card-secondary)]"
          >
            <ArrowLeft size={18} />
          </button>
        )}
        <div>
          <h1 className="type-title text-[#2B527F]">{title}</h1>
          {description && (
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#5B7496]">{description}</p>
          )}
        </div>
      </div>
      {rightContent && (
        <div className="flex items-center gap-3">{rightContent}</div>
      )}
    </div>
  );
}
