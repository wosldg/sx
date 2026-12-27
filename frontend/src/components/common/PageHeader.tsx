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
    <div className="mb-6 flex items-start justify-between">
      <div>
        <div className="flex items-center gap-3">
          {showBack && (
            <button
              onClick={() => backTo ? router.push(backTo) : router.back()}
              className="rounded-lg p-2 text-[--color-text-secondary] hover:bg-[--color-card-secondary] transition-colors"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <h1 className="text-2xl font-bold text-[--color-text]">{title}</h1>
        </div>
        {description && (
          <p className="mt-1 text-[--color-text-secondary]">{description}</p>
        )}
      </div>
      {rightContent && (
        <div className="flex items-center gap-3">{rightContent}</div>
      )}
    </div>
  );
}
