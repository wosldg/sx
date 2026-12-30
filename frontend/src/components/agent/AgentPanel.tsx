'use client';

import { Bot, X, ChevronUp, Eye, EyeOff } from 'lucide-react';
import { clsx } from 'clsx';
import { useAgentStore } from '@/stores/agent-store';
import AgentStatus from './AgentStatus';
import DeveloperView from './DeveloperView';

export default function AgentPanel() {
  const { tasks, expanded, viewMode, toggleExpanded, setViewMode } = useAgentStore();

  const completedCount = tasks.filter(t => t.status === 'completed').length;
  const runningCount = tasks.filter(t => t.status === 'running').length;
  const pendingCount = tasks.filter(t => t.status === 'pending').length;

  return (
    <>
      {/* Floating button */}
      {!expanded && (
        <button
          aria-label="展开 AI 任务面板"
          onClick={toggleExpanded}
          aria-expanded={false}
          className="fixed bottom-6 right-6 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-primary)] text-white shadow-lg transition-colors hover:bg-[var(--color-primary-dark)]"
        >
          <Bot size={22} />
          {runningCount > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#EFCB78] text-[10px] font-bold text-[var(--color-text)] flex items-center justify-center animate-pulse-glow">
              {runningCount}
            </span>
          )}
        </button>
      )}

      {/* Panel */}
      <div className={clsx(
        'fixed bottom-0 right-0 z-40 w-96 max-w-[100vw] bg-white shadow-drawer rounded-t-2xl border border-[var(--color-border)] transition-transform duration-200',
        expanded ? 'translate-y-0' : 'translate-y-full',
      )}
        style={{ maxHeight: '60vh' }}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2">
            <Bot size={18} className="text-[var(--color-primary)]" />
            <span className="font-medium text-[var(--color-text)]">AI 协作中</span>
            <span className="text-xs text-[var(--color-text-tertiary)]">
              {completedCount}/{tasks.length} 完成
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'developer' ? 'simple' : 'developer')}
              aria-label={viewMode === 'developer' ? '切换到简洁视图' : '切换到开发者视图'}
              className="p-1.5 rounded-lg hover:bg-[var(--color-card-secondary)] transition-colors text-[var(--color-text-secondary)]"
              title={viewMode === 'developer' ? '切换到简洁视图' : '切换到开发者视图'}
            >
              {viewMode === 'developer' ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button
              type="button"
              onClick={toggleExpanded}
              aria-label="收起 AI 任务面板"
              className="p-1.5 rounded-lg hover:bg-[var(--color-card-secondary)] transition-colors text-[var(--color-text-secondary)]"
            >
              <ChevronUp size={18} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="overflow-y-auto p-4 space-y-3" style={{ maxHeight: 'calc(60vh - 60px)' }}>
          {viewMode === 'developer' ? (
            <DeveloperView tasks={tasks} />
          ) : (
            tasks.map((task, index) => (
              <AgentStatus
                key={index}
                name={task.agentLabel}
                status={task.status}
                progress={task.progress}
                summary={task.summary}
              />
            ))
          )}

          {tasks.length === 0 && (
            <div className="text-center py-8 text-sm text-[var(--color-text-tertiary)]">
              暂无 Agent 任务
            </div>
          )}
        </div>
      </div>
    </>
  );
}
