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
      <div>
        <div className="mb-2 flex items-center gap-3">
          <span className="h-1.5 w-8 rounded-full bg-gradient-to-r from-[#3E72BE] to-[#86AEDB]" />
          {showBack && (
            <button
              aria-label="返回上一页"
              onClick={() => (backTo ? router.push(backTo) : router.back())}
              className="rounded-lg p-1.5 text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-card-secondary)]"
            >
              <ArrowLeft size={20} />
            </button>
          )}
        </div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[#2B527F]">{title}</h1>
        {description && (
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#5B7496]">{description}</p>
        )}
      </div>
      {rightContent && (
        <div className="flex items-center gap-3">{rightContent}</div>
      )}
    </div>
  );
}
