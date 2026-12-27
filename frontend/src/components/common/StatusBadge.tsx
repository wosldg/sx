'use client';

import { clsx } from 'clsx';

interface StatusBadgeProps {
  status: 'achieved' | 'near' | 'improve' | 'priority' | 'completed' | 'learning' | 'locked' | 'skippable' | 'advanced' | 'suggested' | 'mastered' | 'basic' | 'improving' | 'pending' | 'critical' | 'recommended';
  size?: 'sm' | 'md';
}

const statusConfig: Record<string, { className: string; label: string }> = {
  achieved: { className: 'badge-green', label: '已达到' },
  near: { className: 'badge-yellow', label: '接近要求' },
  improve: { className: 'badge-yellow', label: '建议提升' },
  priority: { className: 'badge-orange', label: '优先补齐' },
  completed: { className: 'badge-green', label: '已完成' },
  learning: { className: 'badge-blue animate-breathe', label: '学习中' },
  locked: { className: 'badge-gray', label: '待解锁' },
  skippable: { className: 'badge-purple', label: '可跳过' },
  advanced: { className: 'badge-purple', label: '进阶挑战' },
  suggested: { className: 'badge-blue', label: '系统推荐' },
  mastered: { className: 'badge-green', label: '已掌握' },
  basic: { className: 'badge-yellow', label: '基本掌握' },
  improving: { className: 'badge-yellow', label: '提升中' },
  pending: { className: 'badge-gray', label: '待学习' },
  critical: { className: 'badge-orange', label: '关键短板' },
  recommended: { className: 'badge-blue', label: '系统推荐' },
};

export default function StatusBadge({ status, size = 'sm' }: StatusBadgeProps) {
  const config = statusConfig[status] || { className: 'badge-gray', label: status };

  return (
    <span className={clsx(config.className, size === 'md' && 'text-xs px-3 py-1')}>
      {config.label}
    </span>
  );
}
