'use client';

import { clsx } from 'clsx';
import { Check, Loader2, Clock, AlertCircle, ArrowRight, BookOpen, Search, Shield } from 'lucide-react';
import type { AgentTask } from '@/types/agent';

interface DeveloperViewProps {
  tasks: AgentTask[];
}

const agentIcons: Record<string, React.ReactNode> = {
  diagnosis: <Search size={16} />,
  'job-analysis': <BookOpen size={16} />,
  'path-planning': <ArrowRight size={16} />,
  review: <Shield size={16} />,
};

const statusIcons = {
  pending: <Clock size={14} className="text-[var(--color-text-tertiary)]" />,
  running: <Loader2 size={14} className="animate-spin text-[var(--color-primary)]" />,
  completed: <Check size={14} className="text-[var(--color-primary-dark)]" />,
  failed: <AlertCircle size={14} className="text-[#C4463E]" />,
  cancelled: <Clock size={14} className="text-[var(--color-text-tertiary)]" />,
};

export default function DeveloperView({ tasks }: DeveloperViewProps) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-[var(--color-text-tertiary)]">开发者视图 - 显示 Agent 工作流内部细节</p>

      {tasks.map((task, idx) => (
        <div key={idx} className="border border-[var(--color-border)] rounded-xl overflow-hidden">
          {/* Agent Header */}
          <div className={clsx(
            'flex items-center gap-2 px-3 py-2 border-b border-[var(--color-border)]',
            task.status === 'running' && 'bg-[var(--color-primary-light)]',
            task.status === 'completed' && 'bg-[var(--color-card-secondary)]',
          )}>
            <span className="text-[var(--color-primary)]">{agentIcons[task.agentName]}</span>
            <span className="text-sm font-medium text-[var(--color-text)]">{task.agentLabel}</span>
            {statusIcons[task.status]}
            <span className="text-xs text-[var(--color-text-tertiary)] ml-auto">
              {task.startedAt && `开始: ${task.startedAt}`}
            </span>
          </div>

          {/* Details */}
          {task.details && task.details.length > 0 && (
            <div className="px-3 py-2 space-y-2 bg-[#FBFDFF]">
              {task.details.map((detail, i) => (
                <div key={i} className="text-xs space-y-1">
                  {detail.input && (
                    <div className="flex gap-2">
                      <span className="text-[var(--color-text-tertiary)] shrink-0">输入:</span>
                      <span className="text-[var(--color-text-secondary)]">{detail.input}</span>
                    </div>
                  )}
                  {detail.toolCall && (
                    <div className="flex gap-2">
                      <span className="text-[var(--color-text-tertiary)] shrink-0">工具:</span>
                      <span className="text-[#7B5EA7]">{detail.toolCall}</span>
                    </div>
                  )}
                  {detail.knowledgeRetrieval && (
                    <div className="flex gap-2">
                      <span className="text-[var(--color-text-tertiary)] shrink-0">知识库管理:</span>
                      <span className="text-[#4E85B8]">{detail.knowledgeRetrieval}</span>
                    </div>
                  )}
                  {detail.output && (
                    <div className="flex gap-2">
                      <span className="text-[var(--color-text-tertiary)] shrink-0">输出:</span>
                      <span className="text-[var(--color-text-secondary)]">{detail.output}</span>
                    </div>
                  )}
                  {detail.duration && (
                    <div className="flex gap-2">
                      <span className="text-[var(--color-text-tertiary)] shrink-0">耗时:</span>
                      <span className="text-[var(--color-text-secondary)]">{detail.duration}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Result */}
          {task.result && (
            <div className="px-3 py-2 border-t border-[var(--color-border)]">
              <p className="text-xs text-[var(--color-text-tertiary)] mb-1">结果摘要</p>
              <p className="text-xs text-[var(--color-text-secondary)]">{task.result}</p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
